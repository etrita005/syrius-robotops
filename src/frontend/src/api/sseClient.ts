export type MemStoreSseEventType = "current" | "update" | "deleted";

export interface MemStoreSseEventData {
  key: string;
  value: unknown;
  type: MemStoreSseEventType;
  properties?: Record<string, unknown>;
}

export type SseEventListener = (eventType: string, data: Record<string, unknown>) => void;

const SSE_URL = "/api/sse";
const CONNECT_TIMEOUT_MS = 15_000;
const LEGACY_HEARTBEAT_MS = 30_000;
const INITIAL_RETRY_MS = 1_000;
const MAX_RETRY_MS = 10_000;

// In-flight actions can outlive the page that subscribed to the stream.
let backendGeneration = 0;

export function getBackendGeneration(): number {
  return backendGeneration;
}

const MEMSTORE_EVENT_TYPES = [
  "memstore/entry-current",
  "memstore/entry-updated",
  "memstore/entry-deleted",
] as const;

const EVENT_TYPES = [
  "navigation.status",
  "mapping.status",
  "task-flow-engine/flow-current",
  "task-flow-engine/flow-created",
  "task-flow-engine/flow-updated",
  "task-flow-engine/flow-completed",
  "task-flow-engine/flow-removed",
  "task-flow-engine/task-updated",
  "task-flow-engine/task-result",
  "task-flow-engine/error-handling-started",
  "task-flow-engine/error-handling-completed",
] as const;

// Each subscription owns its callback even if two consumers pass the same function.
function isolate<T extends unknown[]>(listener: (...args: T) => void) {
  return (...args: T) => {
    try {
      listener(...args);
    } catch (error) {
      window.reportError?.(error);
    }
  };
}

class SharedSseConnection {
  private eventSource: EventSource | null = null;
  private instanceId?: string;
  private heartbeatMs?: number;
  private watchdog?: number;
  private retryTimer?: number;
  private retryDelay = INITIAL_RETRY_MS;
  private refCount = 0;
  private memStoreListeners = new Map<string, Set<(data: MemStoreSseEventData) => void>>();
  private eventListeners = new Set<SseEventListener>();
  private openListeners = new Set<() => void>();
  private errorListeners = new Set<() => void>();
  private restartListeners = new Set<() => void>();

  subscribeNavigation(listener: SseEventListener, open: () => void, error: () => void, restart: () => void) {
    const onOpen = isolate(open);
    const onError = isolate(error);
    const onRestart = isolate(restart);
    this.openListeners.add(onOpen);
    this.errorListeners.add(onError);
    this.restartListeners.add(onRestart);
    const release = this.subscribeEvents((type, data) => {
      if (type === "navigation.status" && this.heartbeatMs !== undefined) listener(type, data);
    });
    if (this.heartbeatMs !== undefined && this.eventSource?.readyState === EventSource.OPEN) onOpen();
    return () => {
      this.openListeners.delete(onOpen);
      this.errorListeners.delete(onError);
      this.restartListeners.delete(onRestart);
      release();
    };
  }

  subscribeMemStoreKey(
    key: string,
    listener: (data: MemStoreSseEventData) => void,
    onOpen?: () => void,
  ): () => void {
    let set = this.memStoreListeners.get(key);
    if (!set) {
      set = new Set();
      this.memStoreListeners.set(key, set);
    }
    const onData = isolate(listener);
    const refresh = onOpen && isolate(onOpen);
    set.add(onData);
    if (refresh) this.openListeners.add(refresh);
    this.acquire();
    return () => {
      if (!set.delete(onData)) return;
      if (set.size === 0) this.memStoreListeners.delete(key);
      if (refresh) this.openListeners.delete(refresh);
      this.release();
    };
  }

  subscribeEvents(listener: SseEventListener): () => void {
    const onEvent = isolate(listener);
    this.eventListeners.add(onEvent);
    this.acquire();
    return () => {
      if (this.eventListeners.delete(onEvent)) this.release();
    };
  }

  private acquire(): void {
    this.refCount++;
    if (this.refCount === 1) this.connect();
  }

  private connect(): void {
    const eventSource = new EventSource(SSE_URL);
    this.eventSource = eventSource;
    this.armWatchdog(CONNECT_TIMEOUT_MS);
    eventSource.addEventListener("error", this.handleError);
    eventSource.addEventListener("connected", this.handleConnected);
    eventSource.addEventListener("ping", this.handlePing);

    for (const eventType of MEMSTORE_EVENT_TYPES) {
      eventSource.addEventListener(eventType, this.handleMemStoreEvent);
    }
    for (const eventType of EVENT_TYPES) {
      eventSource.addEventListener(eventType, this.handleEvent);
    }
  }

  private release(): void {
    this.refCount--;
    if (this.refCount > 0) return;
    window.clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.retryDelay = INITIAL_RETRY_MS;
    this.disconnect();
  }

  private disconnect(): void {
    window.clearTimeout(this.watchdog);
    this.heartbeatMs = undefined;
    const eventSource = this.eventSource;
    if (!eventSource) return;
    this.eventSource = null;
    eventSource.removeEventListener("error", this.handleError);
    eventSource.removeEventListener("connected", this.handleConnected);
    eventSource.removeEventListener("ping", this.handlePing);
    for (const eventType of MEMSTORE_EVENT_TYPES) {
      eventSource.removeEventListener(eventType, this.handleMemStoreEvent);
    }
    for (const eventType of EVENT_TYPES) {
      eventSource.removeEventListener(eventType, this.handleEvent);
    }
    eventSource.close();
  }

  private scheduleRetry(): void {
    if (!this.refCount || this.retryTimer !== undefined) return;
    this.disconnect();
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      this.connect();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, MAX_RETRY_MS);
  }

  private armWatchdog(timeoutMs: number): void {
    window.clearTimeout(this.watchdog);
    // A proxy may leave the browser stream open after losing its upstream.
    this.watchdog = window.setTimeout(() => {
      this.scheduleRetry();
      for (const listener of this.errorListeners) listener();
    }, timeoutMs);
  }

  private handleError = (): void => {
    this.heartbeatMs = undefined;
    // CONNECTING is retried by the browser. CLOSED requires a new EventSource.
    if (this.eventSource?.readyState === EventSource.CLOSED) this.scheduleRetry();
    for (const listener of this.errorListeners) listener();
  };

  private handlePing = (): void => {
    if (this.heartbeatMs) this.armWatchdog(3 * this.heartbeatMs);
  };

  private handleConnected = (event: MessageEvent): void => {
    const { instanceId, heartbeatMs } = this.parsePayload(event.data) ?? {};
    if (typeof instanceId !== "string" || !instanceId || instanceId !== instanceId.trim()) return;
    const wasConnected = this.heartbeatMs !== undefined;
    this.retryDelay = INITIAL_RETRY_MS;
    this.heartbeatMs =
      typeof heartbeatMs === "number" && Number.isSafeInteger(heartbeatMs) && heartbeatMs > 0
        ? heartbeatMs
        : LEGACY_HEARTBEAT_MS;
    this.handlePing();
    if (wasConnected && instanceId === this.instanceId) return;
    const restarted = this.instanceId !== undefined && instanceId !== this.instanceId;
    this.instanceId = instanceId;
    // Invalidate the old state before any subscriber requests a fresh snapshot.
    if (restarted) {
      backendGeneration++;
      for (const listener of this.restartListeners) listener();
    }
    for (const listener of this.openListeners) listener();
  };

  private handleMemStoreEvent = (event: MessageEvent): void => {
    const payload = this.parsePayload(event.data);
    if (!payload || typeof payload.key !== "string") return;

    const type: MemStoreSseEventType =
      event.type === "memstore/entry-current"
        ? "current"
        : event.type === "memstore/entry-updated"
          ? "update"
          : "deleted";

    const listeners = this.memStoreListeners.get(payload.key);
    if (!listeners) return;
    for (const listener of listeners) {
      const properties =
        typeof payload.properties === "object" && payload.properties !== null
          ? (payload.properties as Record<string, unknown>)
          : undefined;
      listener({ key: payload.key, value: payload.value, type, properties });
    }
  };

  private handleEvent = (event: MessageEvent): void => {
    const payload = this.parsePayload(event.data);
    if (!payload) return;
    for (const listener of this.eventListeners) {
      listener(event.type, payload);
    }
  };

  private parsePayload(raw: string): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(raw) as { payload?: Record<string, unknown> };
      return parsed.payload ?? parsed;
    } catch {
      return null;
    }
  }
}

const sharedSseConnection = new SharedSseConnection();

export const subscribeNavigation = sharedSseConnection.subscribeNavigation.bind(sharedSseConnection);

export function subscribeMemStoreKey(
  key: string,
  onData: (data: MemStoreSseEventData) => void,
  onOpen?: () => void,
): () => void {
  return sharedSseConnection.subscribeMemStoreKey(key, onData, onOpen);
}

export function subscribeSseEvents(onEvent: SseEventListener): () => void {
  return sharedSseConnection.subscribeEvents(onEvent);
}
