import { randomUUID } from "node:crypto";
import {
  VisualizationSessionConflictError,
  VisualizationSessionNotFoundError,
} from "../errors/appErrors.js";
import {
  VISUALIZATION_HEARTBEAT_MS,
  VISUALIZATION_LEASE_MS,
  VISUALIZATION_PORT,
  type CreateTunnelInput,
  type TunnelManager,
  type TunnelSessionSnapshot,
} from "./sshTunnelManager.js";

const LOOPBACK = "127.0.0.1";

interface MockSessionRecord {
  snapshot: TunnelSessionSnapshot;
  timer?: ReturnType<typeof setTimeout>;
}

export interface MockTunnelEvent {
  sessionId: string;
  operation: "create" | "heartbeat" | "close";
  reason?: string;
}

export class MockSshTunnelManager implements TunnelManager {
  readonly heartbeatIntervalMs: number;
  readonly leaseTimeoutMs: number;
  private readonly sessions = new Map<string, MockSessionRecord>();
  private readonly pageIndex = new Map<string, string>();
  private readonly portsInUse = new Set<number>();
  private readonly events: MockTunnelEvent[] = [];
  private shuttingDown = false;

  constructor(options: { heartbeatIntervalMs?: number; leaseTimeoutMs?: number } = {}) {
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? VISUALIZATION_HEARTBEAT_MS;
    this.leaseTimeoutMs = options.leaseTimeoutMs ?? VISUALIZATION_LEASE_MS;
  }

  async createSession(input: CreateTunnelInput): Promise<TunnelSessionSnapshot> {
    if (this.shuttingDown) throw new VisualizationSessionNotFoundError();
    const existingId = this.pageIndex.get(input.pageInstanceId);
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing) {
        if (
          existing.snapshot.solutionId !== input.solutionId ||
          existing.snapshot.robotId !== input.robotId ||
          existing.snapshot.address !== input.address || existing.snapshot.sshPort !== input.sshPort
        ) {
          throw new VisualizationSessionConflictError();
        }
        if (existing.snapshot.leaseExpiresAt > Date.now()) return { ...existing.snapshot };
        await this.closeSession(existingId, "lease-expired");
        throw new VisualizationSessionNotFoundError();
      }
      this.pageIndex.delete(input.pageInstanceId);
    }

    const id = randomUUID();
    const localPort = this.allocatePort();
    const snapshot: TunnelSessionSnapshot = {
      id,
      pageInstanceId: input.pageInstanceId,
      solutionId: input.solutionId,
      robotId: input.robotId,
      address: input.address,
      sshPort: input.sshPort,
      state: "READY",
      localHost: LOOPBACK,
      localPort,
      remoteHost: LOOPBACK,
      remotePort: VISUALIZATION_PORT,
      leaseExpiresAt: Date.now() + this.leaseTimeoutMs,
      error: null,
    };
    const session: MockSessionRecord = { snapshot };
    this.renewLease(session);
    this.sessions.set(id, session);
    this.pageIndex.set(input.pageInstanceId, id);
    this.recordEvent({ sessionId: id, operation: "create" });
    return { ...snapshot };
  }

  heartbeat(sessionId: string, solutionId: string, robotId: string, pageInstanceId: string): TunnelSessionSnapshot {
    const session = this.require(sessionId, solutionId, robotId, pageInstanceId);
    this.recordEvent({ sessionId, operation: "heartbeat" });
    this.renewLease(session);
    return { ...session.snapshot };
  }

  async closeSession(sessionId: string, reason: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.recordEvent({ sessionId, operation: "close", reason });
    if (session.timer) clearTimeout(session.timer);
    this.portsInUse.delete(session.snapshot.localPort);
    this.sessions.delete(sessionId);
    if (this.pageIndex.get(session.snapshot.pageInstanceId) === sessionId) {
      this.pageIndex.delete(session.snapshot.pageInstanceId);
    }
  }

  async closePage(solutionId: string, robotId: string, pageInstanceId: string): Promise<void> {
    const id = this.pageIndex.get(pageInstanceId);
    const snapshot = id ? this.getSnapshot(id) : undefined;
    if (snapshot?.solutionId === solutionId && snapshot.robotId === robotId) {
      await this.closeSession(snapshot.id, "page-closed");
    }
  }

  async closeSolution(solutionId: string, reason: string, robotId?: string): Promise<void> {
    const ids = [...this.sessions.values()]
      .filter((entry) => entry.snapshot.solutionId === solutionId && (!robotId || entry.snapshot.robotId === robotId))
      .map((entry) => entry.snapshot.id);
    await Promise.all(ids.map((id) => this.closeSession(id, reason)));
  }

  async closeAll(reason: string): Promise<void> {
    this.shuttingDown = true;
    const ids = [...this.sessions.keys()];
    await Promise.all(ids.map((id) => this.closeSession(id, reason)));
  }

  getSnapshot(sessionId: string): TunnelSessionSnapshot | undefined {
    const session = this.sessions.get(sessionId);
    return session ? { ...session.snapshot } : undefined;
  }

  getEvents(): MockTunnelEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  getSessionCount(): number {
    return this.sessions.size;
  }

  private require(sessionId: string, solutionId: string, robotId: string, pageInstanceId: string): MockSessionRecord {
    const session = this.sessions.get(sessionId);
    if (
      !session ||
      session.snapshot.solutionId !== solutionId ||
      session.snapshot.robotId !== robotId || session.snapshot.pageInstanceId !== pageInstanceId
    ) {
      throw new VisualizationSessionNotFoundError();
    }
    if (session.snapshot.leaseExpiresAt <= Date.now()) {
      void this.closeSession(sessionId, "lease-expired");
      throw new VisualizationSessionNotFoundError();
    }
    return session;
  }

  private renewLease(session: MockSessionRecord): void {
    if (session.timer) clearTimeout(session.timer);
    session.snapshot.leaseExpiresAt = Date.now() + this.leaseTimeoutMs;
    session.timer = setTimeout(() => void this.closeSession(session.snapshot.id, "lease-expired"), this.leaseTimeoutMs);
    session.timer.unref();
  }

  private recordEvent(event: MockTunnelEvent): void {
    if (this.events.length >= 256) this.events.shift();
    this.events.push(event);
  }

  private allocatePort(): number {
    if (!this.portsInUse.has(VISUALIZATION_PORT)) {
      this.portsInUse.add(VISUALIZATION_PORT);
      return VISUALIZATION_PORT;
    }
    let port = 49152;
    while (this.portsInUse.has(port)) port += 1;
    this.portsInUse.add(port);
    return port;
  }
}
