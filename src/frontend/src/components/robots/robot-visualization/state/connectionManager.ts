import { TOPICS_BY_WS } from "../config/topics";
import { decodeByKind } from "../dds/decoders";
import { decodeEnvelope, parseMediaFrame } from "../protocol/envelope";
import { latestDataStore, type LatestDataStore } from "./latestDataStore";
import { statsStore, type StatsStore } from "./statsStore";
import type { TopicDefinition } from "../types/visualization";

export type ConnectionState = "idle" | "connecting" | "connected" | "error";

export interface ConnectionStatus {
  state: ConnectionState;
  error?: string;
  url?: string;
}

export interface SocketPort {
  readyState: number;
  binaryType?: BinaryType;
  send(data: string): void;
  close(): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
}

export type SocketFactory = (url: string) => SocketPort;

interface ConnectionOptions {
  socketFactory?: SocketFactory;
  store?: LatestDataStore;
  stats?: StatsStore;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  autoReconnect?: boolean;
  connectTimeoutMs?: number;
}

const OPEN = 1;

export class ConnectionManager {
  private readonly socketFactory: SocketFactory;
  private readonly store: LatestDataStore;
  private readonly stats: StatsStore;
  private readonly reconnectBaseMs: number;
  private readonly reconnectMaxMs: number;
  private readonly autoReconnect: boolean;
  private readonly connectTimeoutMs: number;
  private readonly desired = new Map<string, TopicDefinition>();
  private readonly listeners = new Set<(status: ConnectionStatus) => void>();

  private socket: SocketPort | null = null;
  private url: string | null = null;
  private verify?: () => Promise<void>;
  private generation = 0;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly lastPathSequence = new Map<string, number>();
  private readonly lastPathAt = new Map<string, number>();
  private status: ConnectionStatus = { state: "idle" };

  constructor(options: ConnectionOptions = {}) {
    this.socketFactory =
      options.socketFactory ??
      ((url) => {
        if (typeof WebSocket === "undefined") {
          throw new Error("WebSocket is unavailable");
        }
        return new WebSocket(url) as unknown as SocketPort;
      });
    this.store = options.store ?? latestDataStore;
    this.stats = options.stats ?? statsStore;
    this.reconnectBaseMs = options.reconnectBaseMs ?? 1000;
    this.reconnectMaxMs = options.reconnectMaxMs ?? 30_000;
    this.autoReconnect = options.autoReconnect ?? true;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
  }

  getStatus(): ConnectionStatus {
    return { ...this.status };
  }

  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  connect(url: string, force = false, verify?: () => Promise<void>): void {
    if (!force && this.url === url && (this.status.state === "connected" || this.status.state === "connecting")) {
      return;
    }
    this.clearReconnectTimer();
    this.closeSocket();
    this.lastPathSequence.clear();
    this.lastPathAt.clear();
    this.url = url;
    this.verify = verify;
    this.reconnectAttempt = 0;
    this.startGeneration();
  }

  disconnect(): void {
    this.clearReconnectTimer();
    this.clearConnectTimer();
    this.generation += 1;
    this.url = null;
    this.verify = undefined;
    this.closeSocket();
    this.setStatus({ state: "idle" });
  }

  setDesiredTopics(definitions: TopicDefinition[]): void {
    const next = new Map(definitions.map((definition) => [definition.wsTopic, definition]));
    let changed = false;

    for (const topic of [...this.desired.keys()]) {
      if (next.has(topic)) continue;
      this.desired.delete(topic);
      this.lastPathSequence.delete(topic);
      this.lastPathAt.delete(topic);
      this.sendUnsubscribe(topic);
      this.store.markWaiting(topic);
      changed = true;
    }

    for (const [topic, definition] of next) {
      const existing = this.desired.get(topic);
      if (existing && sameDefinition(existing, definition)) continue;
      this.desired.set(topic, definition);
      this.store.markWaiting(topic);
      this.sendSubscribe(definition);
      changed = true;
    }

    if (changed && this.status.state === "connected") {
      this.emitStatus();
    }
  }

  dispose(): void {
    this.disconnect();
    this.listeners.clear();
    this.desired.clear();
  }

  private startGeneration(): void {
    const generation = ++this.generation;
    this.lastPathSequence.clear();
    this.lastPathAt.clear();
    this.setStatus({ state: "connecting", url: this.url ?? undefined });
    this.afterVerification(generation, () => this.openSocket(generation));
  }

  private afterVerification(generation: number, onVerified: () => void, socket?: SocketPort): void {
    const verify = this.verify;
    if (!verify) {
      onVerified();
      return;
    }
    const isCurrent = () => generation === this.generation && (!socket || socket === this.socket);
    void verify().then(() => {
      if (isCurrent()) onVerified();
    }, (error: unknown) => {
      if (!isCurrent()) return;
      this.closeSocket();
      this.setStatus({
        state: "error", url: this.url ?? undefined,
        error: error instanceof Error ? error.message : "Unable to verify the robot connection.",
      });
      this.scheduleReconnect();
    });
  }

  private openSocket(generation: number): void {
    let socket: SocketPort;
    try {
      if (!this.url) throw new Error("WebSocket URL is empty");
      socket = this.socketFactory(this.url);
    } catch (error) {
      this.setStatus({
        state: "error",
        url: this.url ?? undefined,
        error: error instanceof Error ? error.message : String(error),
      });
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    socket.binaryType = "arraybuffer";
    this.connectTimer = setTimeout(() => {
      if (generation !== this.generation || socket !== this.socket || this.status.state === "connected") return;
      this.closeSocket();
      this.setStatus({
        state: "error",
        url: this.url ?? undefined,
        error: "WebSocket connection timed out",
      });
      this.scheduleReconnect();
    }, this.connectTimeoutMs);
    socket.onopen = () => {
      if (generation !== this.generation) return;
      // An expired listener's port may have been reassigned during the handshake.
      this.afterVerification(generation, () => {
        if (socket !== this.socket || socket.readyState !== OPEN) return;
        this.clearConnectTimer();
        this.reconnectAttempt = 0;
        this.setStatus({ state: "connected", url: this.url ?? undefined });
        this.store.markWaitingMany(this.desired.keys());
        for (const definition of this.desired.values()) this.sendSubscribe(definition);
      }, socket);
    };
    socket.onmessage = (event) => {
      if (generation !== this.generation || this.status.state !== "connected") return;
      this.handleMessage(event);
    };
    socket.onerror = () => {
      if (generation !== this.generation) return;
      this.setStatus({
        state: "error",
        url: this.url ?? undefined,
        error: "WebSocket connection error",
      });
    };
    socket.onclose = () => {
      if (generation !== this.generation) return;
      this.socket = null;
      this.clearConnectTimer();
      this.store.markStaleAll();
      if (this.status.state !== "idle") {
        this.setStatus({
          state: "error",
          url: this.url ?? undefined,
          error: "WebSocket disconnected",
        });
        this.scheduleReconnect();
      }
    };
  }

  private handleMessage(event: MessageEvent): void {
    if (typeof event.data === "string") {
      this.handleText(event.data);
      return;
    }
    if (event.data instanceof ArrayBuffer) {
      this.handleBinary(event.data);
    }
  }

  private handleText(text: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.stats.recordError("__protocol__");
      return;
    }

    const envelope = decodeEnvelope(parsed);
    if (!envelope || envelope.op !== "publish" || !envelope.topic) return;
    const definition = TOPICS_BY_WS.get(envelope.topic);
    if (!this.desired.has(envelope.topic)) {
      this.stats.recordDropped(envelope.topic);
      return;
    }
    if (!definition || definition.kind !== "json" || !definition.decoder) {
      this.stats.recordDropped(envelope.topic);
      return;
    }

    this.stats.recordReceived(envelope.topic, text.length);
    if (envelope.msg === undefined) {
      this.stats.recordError(envelope.topic);
      return;
    }

    try {
      const value = decodeByKind(definition.decoder, envelope.msg, {
        compressed: definition.gridCompressed,
      });
      if (definition.decoder.startsWith("path") && value && typeof value === "object") {
        const sequence = (value as { sequenceNumber?: unknown }).sequenceNumber;
        if (typeof sequence === "number" && sequence > 0) {
          const previous = this.lastPathSequence.get(envelope.topic);
          const now = Date.now();
          const lastAt = this.lastPathAt.get(envelope.topic) ?? 0;
          if (previous !== undefined && sequence <= previous) {
            const rolledBack = previous - sequence > 60_000 && now - lastAt > 5000;
            if (!rolledBack) {
              this.stats.recordDropped(envelope.topic);
              return;
            }
          }
          this.lastPathSequence.set(envelope.topic, sequence);
          this.lastPathAt.set(envelope.topic, now);
        }
      }
      const sourceTimestamp = extractTimestamp(value);
      this.store.set(envelope.topic, value, sourceTimestamp, text.length);
      this.stats.recordDecoded(envelope.topic, describeValue(value));
    } catch {
      this.stats.recordError(envelope.topic);
    }
  }

  private handleBinary(buffer: ArrayBuffer): void {
    let topic = "__protocol__";
    try {
      const frame = parseMediaFrame(buffer);
      topic = frame.header.topic;
      this.stats.recordReceived(topic, buffer.byteLength, frame.header.timestamp);
      const definition = TOPICS_BY_WS.get(topic);
      if (!this.desired.has(topic)) {
        this.stats.recordDropped(topic);
        return;
      }
      if (!definition || definition.kind !== "media") {
        this.stats.recordDropped(topic);
        return;
      }
      this.store.set(topic, frame, frame.header.timestamp, buffer.byteLength);
      this.stats.recordDecoded(topic, `${frame.header.width}x${frame.header.height} ${frame.header.codec}`);
    } catch {
      this.stats.recordError(topic);
    }
  }

  private sendSubscribe(definition: TopicDefinition): void {
    if (this.status.state !== "connected" || this.socket?.readyState !== OPEN) return;
    const message: Record<string, unknown> = {
      op: "subscribe",
      topic: definition.wsTopic,
      type: definition.ddsType,
    };
    if (definition.media) message.media = definition.media;
    try {
      this.socket.send(JSON.stringify(message));
    } catch {
      this.stats.recordError(definition.wsTopic);
    }
  }

  private sendUnsubscribe(topic: string): void {
    if (this.status.state !== "connected" || this.socket?.readyState !== OPEN) return;
    try {
      this.socket.send(JSON.stringify({ op: "unsubscribe", topic }));
    } catch {
      this.stats.recordError(topic);
    }
  }

  private scheduleReconnect(): void {
    if (!this.autoReconnect || !this.url || this.reconnectTimer) return;
    const delay = Math.min(
      this.reconnectMaxMs,
      this.reconnectBaseMs * 2 ** this.reconnectAttempt,
    );
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.url) this.startGeneration();
    }, delay);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocket(): void {
    this.clearConnectTimer();
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.emitStatus();
  }

  private emitStatus(): void {
    const status = this.getStatus();
    this.listeners.forEach((listener) => listener(status));
  }
}

function extractTimestamp(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const direct = record.timestamp;
  if (typeof direct === "number" && Number.isFinite(direct)) return direct;
  const header = record.header;
  if (header && typeof header === "object") {
    const headerTimestamp = (header as Record<string, unknown>).timestamp;
    if (typeof headerTimestamp === "number" && Number.isFinite(headerTimestamp)) {
      return headerTimestamp;
    }
  }
  const pose = record.pose;
  if (pose && typeof pose === "object") {
    const poseTimestamp = (pose as Record<string, unknown>).timestamp;
    if (typeof poseTimestamp === "number" && Number.isFinite(poseTimestamp)) {
      return poseTimestamp;
    }
  }
  return undefined;
}

export const connectionManager = new ConnectionManager();

function sameDefinition(a: TopicDefinition, b: TopicDefinition): boolean {
  return (
    a.wsTopic === b.wsTopic &&
    a.ddsType === b.ddsType &&
    a.kind === b.kind &&
    a.gridCompressed === b.gridCompressed &&
    JSON.stringify(a.media ?? null) === JSON.stringify(b.media ?? null)
  );
}

function describeValue(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.width === "number" && typeof record.height === "number") {
    return `${record.width}x${record.height}${typeof record.resolution === "number" ? ` @ ${record.resolution} m` : ""}`;
  }
  if (Array.isArray(record.points)) return `${record.points.length} pts`;
  if (Array.isArray(record.laser_points)) return `${record.laser_points.length} pts`;
  if (record.path && typeof record.path === "object") {
    const poses = (record.path as Record<string, unknown>).poses;
    if (Array.isArray(poses)) return `${poses.length} poses`;
  }
  if (Array.isArray(record.poses)) return `${record.poses.length} poses`;
  return undefined;
}
