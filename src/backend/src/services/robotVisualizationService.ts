import { isIP } from "node:net";
import { LRUCache } from "lru-cache";
import type { RobotService } from "./robotService.js";
import { VISUALIZATION_PORT, type TunnelManager, type TunnelState } from "./sshTunnelManager.js";
import {
  AppError,
  InvalidRobotAddressError,
  InvalidVisualizationPageInstanceError,
  VisualizationSessionNotFoundError,
  VisualizationSshFailedError,
} from "../errors/appErrors.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOSTNAME_PATTERN = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)*[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.?$/i;

function requirePageInstanceId(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new InvalidVisualizationPageInstanceError();
  }
  return value.toLowerCase();
}

export interface VisualizationRobotSnapshot {
  id: string;
  alias: string;
  address: string;
  sshPort: number;
  thingsId: string | null;
  webSocketPort: 10081;
}

export interface VisualizationTunnelSnapshot {
  state: TunnelState;
  localHost: "127.0.0.1";
  localPort: number;
  remoteHost: "127.0.0.1";
  remotePort: 10081;
  heartbeatIntervalMs: number;
  leaseTimeoutMs: number;
}

export interface VisualizationSessionResponse {
  sessionId: string | null;
  transport: "DIRECT" | "SSH_TUNNEL";
  robot: VisualizationRobotSnapshot;
  webSocketUrl: string;
  tunnel: VisualizationTunnelSnapshot | null;
}

export interface VisualizationHeartbeatResponse {
  state: "READY" | "FAILED" | "CLOSED";
  leaseExpiresAt: string | null;
  error: string | null;
}

export class RobotVisualizationService {
  private readonly closedPages: LRUCache<string, true>;

  constructor(
    private readonly robotService: Pick<RobotService, "get" | "getRobotInfo">,
    private readonly tunnelManager: TunnelManager,
    private readonly onPageClose?: (scope: { solutionId: string; robotId: string }, page: string) => void,
    private readonly onPageOpen?: (scope: { solutionId: string; robotId: string }, page: string, robot: VisualizationRobotSnapshot, webSocketUrl: string) => void,
    private readonly namespace = "",
  ) {
    this.closedPages = new LRUCache({ max: 1024, ttl: tunnelManager.leaseTimeoutMs });
  }

  async createSession(
    solutionId: string,
    robotId: string,
    page: unknown
  ): Promise<VisualizationSessionResponse> {
    const pageInstanceId = this.namespace + requirePageInstanceId(page);
    const info = await this.robotService.getRobotInfo(solutionId, robotId);
    if (this.closedPages.has(this.pageKey(solutionId, robotId, pageInstanceId))) {
      throw new VisualizationSessionNotFoundError();
    }
    const version = isIP(info.address);
    if ((!version && (info.address.length > 253 || !HOSTNAME_PATTERN.test(info.address))) ||
      !Number.isInteger(info.port) || info.port < 1 || info.port > 65535) {
      throw new InvalidRobotAddressError();
    }
    const rawThingId = info.basicInfo?.thingsId?.trim();
    const thingsId = rawThingId && rawThingId !== "..." && rawThingId !== "\u2014" ? rawThingId : null;
    const robot: VisualizationRobotSnapshot = {
      id: info.id,
      alias: info.alias,
      address: info.address,
      sshPort: info.port,
      thingsId,
      webSocketPort: VISUALIZATION_PORT,
    };

    if (info.port === 22) {
      const webSocketUrl = `ws://${version === 6 ? `[${info.address}]` : info.address}:${VISUALIZATION_PORT}`;
      this.onPageOpen?.({ solutionId, robotId }, pageInstanceId, robot, webSocketUrl);
      return {
        sessionId: null,
        transport: "DIRECT",
        robot,
        webSocketUrl,
        tunnel: null,
      };
    }

    const tunnel = await this.tunnelManager.createSession({
      pageInstanceId,
      solutionId,
      robotId,
      address: info.address,
      sshPort: info.port,
    });
    if (tunnel.state !== "READY") {
      throw new VisualizationSshFailedError(tunnel.error ?? "Failed to establish SSH tunnel.");
    }

    try {
      const current = await this.robotService.get(solutionId, robotId);
      if (current.address !== info.address || current.port !== info.port ||
        this.closedPages.has(this.pageKey(solutionId, robotId, pageInstanceId)) ||
        this.tunnelManager.getSnapshot(tunnel.id)?.state !== "READY") {
        throw new VisualizationSessionNotFoundError();
      }
    } catch (error) {
      await this.tunnelManager.closeSession(tunnel.id, "robot-changed");
      throw error;
    }

    const webSocketUrl = `ws://${tunnel.localHost}:${tunnel.localPort}`;
    this.onPageOpen?.({ solutionId, robotId }, pageInstanceId, robot, webSocketUrl);
    return {
      sessionId: tunnel.id,
      transport: "SSH_TUNNEL",
      robot,
      webSocketUrl,
      tunnel: {
        state: tunnel.state,
        localHost: tunnel.localHost,
        localPort: tunnel.localPort,
        remoteHost: tunnel.remoteHost,
        remotePort: tunnel.remotePort,
        heartbeatIntervalMs: this.tunnelManager.heartbeatIntervalMs,
        leaseTimeoutMs: this.tunnelManager.leaseTimeoutMs,
      },
    };
  }

  async heartbeat(
    solutionId: string,
    robotId: string,
    sessionId: string,
    page: unknown,
  ): Promise<VisualizationHeartbeatResponse> {
    const pageInstanceId = this.namespace + requirePageInstanceId(page);
    const original = this.tunnelManager.getSnapshot(sessionId);
    if (!original || original.solutionId !== solutionId || original.robotId !== robotId ||
      original.pageInstanceId !== pageInstanceId) {
      throw new VisualizationSessionNotFoundError();
    }
    const robot = await this.robotService.get(solutionId, robotId).catch((error: unknown) => {
      if (error instanceof AppError && error.statusCode === 404) return null;
      throw error;
    });
    if (robot?.address !== original.address || robot.port !== original.sshPort) {
      await this.tunnelManager.closeSession(sessionId, "robot-changed");
      throw new VisualizationSessionNotFoundError();
    }
    const snapshot = this.tunnelManager.heartbeat(sessionId, solutionId, robotId, pageInstanceId);
    const state =
      snapshot.state === "READY"
        ? "READY"
        : snapshot.state === "FAILED"
          ? "FAILED"
          : "CLOSED";
    return {
      state,
      leaseExpiresAt:
        state === "READY" ? new Date(snapshot.leaseExpiresAt).toISOString() : null,
      error:
        state === "FAILED"
          ? snapshot.error ?? "SSH tunnel failed. Connect to prepare a new tunnel."
          : null,
    };
  }

  async closePage(solutionId: string, robotId: string, page: unknown): Promise<void> {
    const pageInstanceId = this.namespace + requirePageInstanceId(page);
    // Remember a close that arrives before the corresponding create request.
    this.closedPages.set(this.pageKey(solutionId, robotId, pageInstanceId), true);
    this.onPageClose?.({ solutionId, robotId }, pageInstanceId);
    await this.tunnelManager.closePage(solutionId, robotId, pageInstanceId);
  }

  private pageKey(solutionId: string, robotId: string, pageInstanceId: string): string {
    return JSON.stringify([solutionId, robotId, pageInstanceId]);
  }
}
