export type MemStoreSseEventType = "current" | "update" | "deleted";

export interface MemStoreSseEventData {
  key: string;
  value: unknown;
  type: MemStoreSseEventType;
  properties?: Record<string, unknown>;
}

export type SseEventListener = (eventType: string, data: Record<string, unknown>) => void;

const SSE_URL = "/api/sse";

const MEMSTORE_EVENT_TYPES = [
  "memstore/entry-current",
  "memstore/entry-updated",
  "memstore/entry-deleted",
] as const;

const TASKFLOW_EVENT_TYPES = [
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

class SharedSseConnection {
  private eventSource: EventSource | null = null;
  private instanceId?: string;
  private refCount = 0;
  private memStoreListeners = new Map<string, Set<(data: MemStoreSseEventData) => void>>();
  private eventListeners = new Set<SseEventListener>();
  private openListeners = new Set<() => void>();
  private errorListeners = new Set<() => void>();
  private restartListeners = new Set<() => void>();

  subscribeNavigation(listener: SseEventListener, open: () => void, error: () => void, restart: () => void) {
    this.openListeners.add(open);
    this.errorListeners.add(error);
    this.restartListeners.add(restart);
    const release = this.subscribeEvents(listener);
    if (this.eventSource?.readyState === EventSource.OPEN) open();
    return () => {
      this.openListeners.delete(open);
      this.errorListeners.delete(error);
      this.restartListeners.delete(restart);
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
    set.add(listener);
    if (onOpen) this.openListeners.add(onOpen);
    this.acquire();
    return () => {
      const listeners = this.memStoreListeners.get(key);
      if (listeners) {
        listeners.delete(listener);
        if (listeners.size === 0) {
          this.memStoreListeners.delete(key);
        }
      }
      if (onOpen) this.openListeners.delete(onOpen);
      this.release();
    };
  }

  subscribeEvents(listener: SseEventListener): () => void {
    this.eventListeners.add(listener);
    this.acquire();
    return () => {
      this.eventListeners.delete(listener);
      this.release();
    };
  }

  private acquire(): void {
    this.refCount++;
    if (this.eventSource) return;

    const eventSource = new EventSource(SSE_URL);
    this.eventSource = eventSource;
    eventSource.addEventListener("open", this.handleOpen);
    eventSource.addEventListener("error", this.handleError);
    eventSource.addEventListener("connected", this.handleConnected);
    eventSource.addEventListener("navigation.status", this.handleTaskFlowEvent);

    for (const eventType of MEMSTORE_EVENT_TYPES) {
      eventSource.addEventListener(eventType, this.handleMemStoreEvent);
    }
    for (const eventType of TASKFLOW_EVENT_TYPES) {
      eventSource.addEventListener(eventType, this.handleTaskFlowEvent);
    }
  }

  private release(): void {
    this.refCount--;
    if (this.refCount > 0 || !this.eventSource) return;

    const eventSource = this.eventSource;
    this.eventSource = null;
    eventSource.removeEventListener("open", this.handleOpen);
    eventSource.removeEventListener("error", this.handleError);
    eventSource.removeEventListener("connected", this.handleConnected);
    eventSource.removeEventListener("navigation.status", this.handleTaskFlowEvent);
    for (const eventType of MEMSTORE_EVENT_TYPES) {
      eventSource.removeEventListener(eventType, this.handleMemStoreEvent);
    }
    for (const eventType of TASKFLOW_EVENT_TYPES) {
      eventSource.removeEventListener(eventType, this.handleTaskFlowEvent);
    }
    eventSource.close();
  }

  private handleOpen = (): void => {
    for (const listener of this.openListeners) listener();
  };

  private handleError = (): void => {
    for (const listener of this.errorListeners) listener();
  };

  private handleConnected = (event: MessageEvent): void => {
    const instanceId = this.parsePayload(event.data)?.instanceId;
    if (typeof instanceId !== "string" || instanceId === this.instanceId) return;
    const restarted = this.instanceId !== undefined;
    this.instanceId = instanceId;
    if (restarted) for (const listener of this.restartListeners) listener();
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

  private handleTaskFlowEvent = (event: MessageEvent): void => {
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
