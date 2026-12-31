import { createServer, type Server, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { Client, type ClientChannel } from "ssh2";
import { createLogger } from "../logger/index.js";
import {
  VisualizationListenFailedError,
  VisualizationSessionConflictError,
  VisualizationSessionNotFoundError,
  VisualizationSshFailedError,
  VisualizationSshTimeoutError,
} from "../errors/appErrors.js";

const log = createLogger("SshTunnelManager");
const LOOPBACK = "127.0.0.1";
export const VISUALIZATION_PORT = 10081;
export const VISUALIZATION_HEARTBEAT_MS = 10_000;
export const VISUALIZATION_LEASE_MS = 90_000;

export type TunnelState = "STARTING" | "READY" | "FAILED" | "CLOSING" | "CLOSED";

export interface CreateTunnelInput {
  pageInstanceId: string;
  solutionId: string;
  robotId: string;
  address: string;
  sshPort: number;
}

export interface TunnelSessionSnapshot {
  id: string;
  pageInstanceId: string;
  solutionId: string;
  robotId: string;
  address: string;
  sshPort: number;
  state: TunnelState;
  localHost: "127.0.0.1";
  localPort: number;
  remoteHost: "127.0.0.1";
  remotePort: 10081;
  leaseExpiresAt: number;
  error: string | null;
}

export interface TunnelManager {
  readonly heartbeatIntervalMs: number;
  readonly leaseTimeoutMs: number;
  createSession(input: CreateTunnelInput): Promise<TunnelSessionSnapshot>;
  heartbeat(sessionId: string, solutionId: string, robotId: string, pageInstanceId: string): TunnelSessionSnapshot;
  closeSession(sessionId: string, reason: string): Promise<void>;
  closePage(solutionId: string, robotId: string, pageInstanceId: string): Promise<void>;
  closeSolution(solutionId: string, reason: string, robotId?: string): Promise<void>;
  closeAll(reason: string): Promise<void>;
  getSnapshot(sessionId: string): TunnelSessionSnapshot | undefined;
}

export interface SshTunnelManagerOptions {
  username: string;
  password: string;
  sshFactory?: () => Client;
  serverFactory?: () => Server;
  now?: () => number;
  heartbeatIntervalMs?: number;
  leaseTimeoutMs?: number;
  sshReadyTimeoutMs?: number;
  leaseTimers?: boolean;
  verifyHost?: (address: string, port: number, key: Buffer) => boolean;
}

interface TunnelSessionRecord {
  id: string;
  pageInstanceId: string;
  solutionId: string;
  robotId: string;
  address: string;
  sshPort: number;
  state: TunnelState;
  localPort: number;
  leaseExpiresAt: number;
  error: string | null;
  sshClient: Client | null;
  server: Server | null;
  sockets: Set<Socket>;
  socketChannels: Map<Socket, ClientChannel>;
  startup: AbortController;
  startTask: Promise<void> | null;
  leaseTimer: ReturnType<typeof setTimeout> | null;
  releasePromise: Promise<void> | null;
  closePromise: Promise<void> | null;
  readyPromise: Promise<TunnelSessionSnapshot>;
  resolveReady: (snapshot: TunnelSessionSnapshot) => void;
  rejectReady: (error: Error) => void;
}

export class SshTunnelManager implements TunnelManager {
  private readonly username: string;
  private readonly password: string;
  private readonly sshFactory: () => Client;
  private readonly serverFactory: () => Server;
  private readonly now: () => number;
  readonly heartbeatIntervalMs: number;
  readonly leaseTimeoutMs: number;
  private readonly sshReadyTimeoutMs: number;
  private readonly leaseTimers: boolean;
  private readonly verifyHost: SshTunnelManagerOptions["verifyHost"];
  private readonly sessions = new Map<string, TunnelSessionRecord>();
  private readonly pageIndex = new Map<string, string>();
  private shuttingDown = false;
  private warnedAboutHostKeys = false;

  constructor(options: SshTunnelManagerOptions) {
    this.username = options.username;
    this.password = options.password;
    this.sshFactory = options.sshFactory ?? (() => new Client());
    this.serverFactory = options.serverFactory ?? (() => createServer());
    this.now = options.now ?? (() => Date.now());
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? VISUALIZATION_HEARTBEAT_MS;
    this.leaseTimeoutMs = options.leaseTimeoutMs ?? VISUALIZATION_LEASE_MS;
    this.sshReadyTimeoutMs = options.sshReadyTimeoutMs ?? 10_000;
    this.leaseTimers = options.leaseTimers ?? true;
    this.verifyHost = options.verifyHost;
  }

  async createSession(input: CreateTunnelInput): Promise<TunnelSessionSnapshot> {
    if (this.shuttingDown) throw new VisualizationSessionNotFoundError();
    const existingId = this.pageIndex.get(input.pageInstanceId);
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing) {
        if (
          existing.solutionId !== input.solutionId ||
          existing.robotId !== input.robotId ||
          existing.address !== input.address ||
          existing.sshPort !== input.sshPort
        ) {
          throw new VisualizationSessionConflictError();
        }
        if (this.expireIfDue(existing)) throw new VisualizationSessionNotFoundError();
        if (existing.state === "STARTING") return existing.readyPromise;
        if (existing.state === "READY") return this.toSnapshot(existing);
        throw new VisualizationSessionNotFoundError();
      }
      this.pageIndex.delete(input.pageInstanceId);
    }

    let resolveReady!: (snapshot: TunnelSessionSnapshot) => void;
    let rejectReady!: (error: Error) => void;
    const readyPromise = new Promise<TunnelSessionSnapshot>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    const id = randomUUID();
    const record: TunnelSessionRecord = {
      id,
      pageInstanceId: input.pageInstanceId,
      solutionId: input.solutionId,
      robotId: input.robotId,
      address: input.address,
      sshPort: input.sshPort,
      state: "STARTING",
      localPort: 0,
      leaseExpiresAt: this.now() + this.leaseTimeoutMs,
      error: null,
      sshClient: null,
      server: null,
      sockets: new Set(),
      socketChannels: new Map(),
      startup: new AbortController(),
      startTask: null,
      leaseTimer: null,
      releasePromise: null,
      closePromise: null,
      readyPromise,
      resolveReady,
      rejectReady,
    };
    this.sessions.set(id, record);
    this.pageIndex.set(input.pageInstanceId, id);
    this.renewLease(record);
    record.startTask = this.startTunnel(record, input);
    return readyPromise;
  }

  heartbeat(sessionId: string, solutionId: string, robotId: string, pageInstanceId: string): TunnelSessionSnapshot {
    const session = this.sessions.get(sessionId);
    if (!session || session.solutionId !== solutionId || session.robotId !== robotId ||
      session.pageInstanceId !== pageInstanceId || session.state === "CLOSING" ||
      session.state === "CLOSED" || this.expireIfDue(session)) {
      throw new VisualizationSessionNotFoundError();
    }
    if (session.state === "READY") this.renewLease(session);
    return this.toSnapshot(session);
  }

  closeSession(sessionId: string, reason: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return Promise.resolve();
    if (session.closePromise) return session.closePromise;

    session.state = "CLOSING";
    this.clearLeaseTimer(session);
    session.startup.abort();
    session.closePromise = Promise.resolve().then(async () => {
      log.info({ solutionId: session.solutionId, robotId: session.robotId, localPort: session.localPort, reason }, "Closing tunnel session");
      await session.startTask;
      await this.releaseResources(session);
      this.unregister(session);
      session.state = "CLOSED";
    });
    return session.closePromise;
  }

  async closePage(solutionId: string, robotId: string, pageInstanceId: string): Promise<void> {
    const id = this.pageIndex.get(pageInstanceId);
    const session = id ? this.sessions.get(id) : undefined;
    if (session?.solutionId === solutionId && session.robotId === robotId) {
      await this.closeSession(session.id, "page-closed");
    }
  }

  async closeSolution(solutionId: string, reason: string, robotId?: string): Promise<void> {
    const ids = [...this.sessions.values()]
      .filter((session) => session.solutionId === solutionId && (!robotId || session.robotId === robotId))
      .map((session) => session.id);
    await Promise.all(ids.map((id) => this.closeSession(id, reason)));
  }

  async closeAll(reason: string): Promise<void> {
    this.shuttingDown = true;
    const ids = [...this.sessions.keys()];
    await Promise.all(ids.map((id) => this.closeSession(id, reason)));
  }

  async sweepExpired(now = this.now()): Promise<void> {
    const expired: string[] = [];
    for (const session of this.sessions.values()) {
      if (session.closePromise) continue;
      if (now >= session.leaseExpiresAt) expired.push(session.id);
    }
    await Promise.all(expired.map((id) => this.closeSession(id, "lease-expired")));
  }

  getSnapshot(sessionId: string): TunnelSessionSnapshot | undefined {
    const session = this.sessions.get(sessionId);
    return session ? this.toSnapshot(session) : undefined;
  }

  getSessionCount(): number {
    return this.sessions.size;
  }

  private toSnapshot(session: TunnelSessionRecord): TunnelSessionSnapshot {
    return {
      id: session.id,
      pageInstanceId: session.pageInstanceId,
      solutionId: session.solutionId,
      robotId: session.robotId,
      address: session.address,
      sshPort: session.sshPort,
      state: session.state,
      localHost: LOOPBACK,
      localPort: session.localPort,
      remoteHost: LOOPBACK,
      remotePort: VISUALIZATION_PORT,
      leaseExpiresAt: session.leaseExpiresAt,
      error: session.error,
    };
  }

  private expireIfDue(session: TunnelSessionRecord): boolean {
    if (this.now() < session.leaseExpiresAt) return false;
    void this.closeSession(session.id, "lease-expired");
    return true;
  }

  private renewLease(session: TunnelSessionRecord): void {
    this.clearLeaseTimer(session);
    session.leaseExpiresAt = this.now() + this.leaseTimeoutMs;
    if (this.leaseTimers) {
      session.leaseTimer = setTimeout(() => {
        void this.closeSession(session.id, "lease-expired");
      }, this.leaseTimeoutMs);
      session.leaseTimer.unref();
    }
  }

  private clearLeaseTimer(session: TunnelSessionRecord): void {
    if (session.leaseTimer) clearTimeout(session.leaseTimer);
    session.leaseTimer = null;
  }

  private async startTunnel(session: TunnelSessionRecord, input: CreateTunnelInput): Promise<void> {
    try {
      if (!this.verifyHost && !this.warnedAboutHostKeys) {
        this.warnedAboutHostKeys = true;
        log.warn("No SSH host fingerprints configured for visualization");
      }
      const client = this.sshFactory();
      session.sshClient = client;
      await this.awaitSshReady(session, client, input);
      if (session.startup.signal.aborted) throw new VisualizationSessionNotFoundError();
      session.server = await this.createLoopbackServer(session);
      if (session.startup.signal.aborted) throw new VisualizationSessionNotFoundError();
      const address = session.server.address();
      if (!address || typeof address === "string") throw new VisualizationListenFailedError();
      session.localPort = address.port;
      session.state = "READY";
      this.renewLease(session);
      log.info(
        {
          solutionId: session.solutionId,
          robotId: session.robotId,
          localPort: session.localPort,
        },
        "Tunnel session ready"
      );
      session.resolveReady(this.toSnapshot(session));
    } catch (cause) {
      const error = session.state === "CLOSING"
        ? new VisualizationSessionNotFoundError()
        : cause instanceof VisualizationSshTimeoutError || cause instanceof VisualizationListenFailedError
          ? cause : new VisualizationSshFailedError(session.error ?? undefined);
      if (session.state !== "CLOSING") {
        session.state = "FAILED";
        await this.releaseResources(session);
        if (!session.closePromise) {
          this.unregister(session);
          session.state = "CLOSED";
        }
      }
      session.rejectReady(error);
    }
  }

  private awaitSshReady(session: TunnelSessionRecord, client: Client, input: CreateTunnelInput): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ready = false;
      const signal = session.startup.signal;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        client.removeListener("ready", onReady);
        signal.removeEventListener("abort", onAbort);
      };
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onReady = () => {
        if (settled) return;
        settled = true;
        ready = true;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (ready) this.markFailed(session, "SSH tunnel connection error.");
        else fail(new VisualizationSshFailedError());
      };
      const onClose = () => {
        if (ready) this.markFailed(session, "SSH tunnel connection closed.");
        else fail(new VisualizationSshFailedError());
      };
      const onAbort = () => fail(new VisualizationSessionNotFoundError());

      client.once("ready", onReady);
      // Keep an error handler installed until the transport is destroyed.
      client.on("error", onError);
      client.once("close", onClose);
      signal.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => fail(new VisualizationSshTimeoutError()), this.sshReadyTimeoutMs);

      try {
        client.connect({
          host: input.address,
          port: input.sshPort,
          username: this.username,
          password: this.password,
          readyTimeout: 0,
          keepaliveInterval: 10_000,
          keepaliveCountMax: 3,
          hostVerifier: this.verifyHost
            ? (key: Buffer) => this.verifyHost!(input.address, input.sshPort, key)
            : undefined,
        });
      } catch {
        fail(new VisualizationSshFailedError("Failed to establish SSH tunnel."));
      }
    });
  }

  private markFailed(session: TunnelSessionRecord, message: string): void {
    if (session.state !== "READY" && session.state !== "STARTING") return;
    const wasReady = session.state === "READY";
    session.state = "FAILED";
    session.error = message;
    session.startup.abort();
    log.warn({ solutionId: session.solutionId, robotId: session.robotId }, "SSH tunnel unavailable");
    if (wasReady) void this.releaseResources(session);
  }

  private async createLoopbackServer(session: TunnelSessionRecord): Promise<Server> {
    const first = this.createServerWithHandler(session);
    try {
      await this.listenServer(first, VISUALIZATION_PORT, session.startup.signal);
      return first;
    } catch (cause) {
      await this.closeServer(first);
      if (session.startup.signal.aborted) throw new VisualizationSessionNotFoundError();
      const code = (cause as NodeJS.ErrnoException).code;
      if (code !== "EADDRINUSE") {
        throw new VisualizationListenFailedError();
      }
    }

    const fallback = this.createServerWithHandler(session);
    try {
      await this.listenServer(fallback, 0, session.startup.signal);
      return fallback;
    } catch {
      await this.closeServer(fallback);
      throw new VisualizationListenFailedError();
    }
  }

  private createServerWithHandler(session: TunnelSessionRecord): Server {
    const server = this.serverFactory();
    server.on("connection", (socket) => this.handleLocalSocket(session, socket));
    server.on("error", () => {
      if (session.state === "READY") this.markFailed(session, "Tunnel listener failed.");
    });
    return server;
  }

  private listenServer(server: Server, port: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const onAbort = () => onError(new VisualizationSessionNotFoundError());
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const onListening = () => {
        cleanup();
        resolve();
      };
      const cleanup = () => {
        server.removeListener("error", onError);
        server.removeListener("listening", onListening);
        signal.removeEventListener("abort", onAbort);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) return onAbort();
      try {
        server.listen(port, LOOPBACK);
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  private handleLocalSocket(session: TunnelSessionRecord, socket: Socket): void {
    if (session.state !== "READY" || !session.sshClient || this.expireIfDue(session)) {
      socket.destroy();
      return;
    }
    session.sockets.add(socket);
    const sourceHost = socket.remoteAddress && !socket.remoteAddress.includes(":")
      ? socket.remoteAddress
      : LOOPBACK;
    const sourcePort = socket.remotePort ?? 0;

    let closed = false;
    const closeSocketAndChannel = () => {
      if (closed) return;
      closed = true;
      session.sockets.delete(socket);
      const channel = session.socketChannels.get(socket);
      if (channel) {
        session.socketChannels.delete(socket);
        this.destroyChannel(channel);
      }
      if (!socket.destroyed) socket.destroy();
    };

    socket.once("close", closeSocketAndChannel);
    socket.on("error", closeSocketAndChannel);

    try {
      session.sshClient.forwardOut(
        sourceHost,
        sourcePort,
        LOOPBACK,
        VISUALIZATION_PORT,
        (error, channel) => {
          if (error || !channel || closed || session.state !== "READY") {
            if (channel) this.destroyChannel(channel);
            if (error) {
              log.warn(
                { solutionId: session.solutionId, robotId: session.robotId },
                "SSH forward channel failed"
              );
            }
            closeSocketAndChannel();
            return;
          }
          session.socketChannels.set(socket, channel);
          channel.once("close", closeSocketAndChannel);
          channel.on("error", closeSocketAndChannel);
          socket.pipe(channel);
          channel.pipe(socket);
        }
      );
    } catch {
      closeSocketAndChannel();
    }
  }

  private destroyChannel(channel: ClientChannel): void {
    try {
      if (channel.listenerCount("error") === 0) channel.on("error", () => {});
      channel.destroy();
    } catch {
      // The channel may already be closed.
    }
  }

  private releaseResources(session: TunnelSessionRecord): Promise<void> {
    if (session.releasePromise) return session.releasePromise;
    session.releasePromise = Promise.resolve().then(async () => {
      const server = session.server;
      session.server = null;
      const serverClosed = server ? this.closeServer(server) : Promise.resolve();
      for (const socket of session.sockets) {
        socket.destroy();
      }
      session.sockets.clear();
      for (const channel of session.socketChannels.values()) {
        this.destroyChannel(channel);
      }
      session.socketChannels.clear();
      const client = session.sshClient;
      session.sshClient = null;
      client?.destroy();
      await serverClosed;
    });
    return session.releasePromise;
  }

  private closeServer(server: Server): Promise<void> {
    return new Promise((resolve) => {
      try {
        server.close(() => resolve());
      } catch {
        resolve();
      }
    });
  }

  private unregister(session: TunnelSessionRecord): void {
    this.clearLeaseTimer(session);
    this.sessions.delete(session.id);
    if (this.pageIndex.get(session.pageInstanceId) === session.id) {
      this.pageIndex.delete(session.pageInstanceId);
    }
  }
}
