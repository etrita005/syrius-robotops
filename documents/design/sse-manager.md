# SSE Manager Software Design Document

> This document refines the technical implementation of the SSE Manager based on the requirements defined in `documents/requirements/sse-manager.md`.

---

## 1. Overview

This document describes the internal architecture, core class design, integration patterns with existing modules (MemStore/RobotService and TaskFlowEngine), unified HTTP endpoint design, and key migration strategies for the SSE Manager.

The SSE Manager consolidates the two existing SSE managers (`MemStoreSseManager` and `taskFlowEngine/SseManager`) into a single module. It serves as the sole backend-to-frontend real-time notification channel.

---

## 2. Design Constraints

- All code must be written in TypeScript using ES6 module syntax.
- All logs and comments must be in English.
- No new external npm dependencies beyond the existing project stack (Hono).
- The existing two SSE Manager implementations are replaced, not extended.
- Modules receive the SSE Manager instance via constructor injection.
- The SSE Manager is transport-layer only; it does not understand business semantics.
- Business modules that need to push initial state on client connection do so by implementing `ISseManagerEventHandler` and registering with the SSE Manager.

---

## 3. Architecture Design

### 3.1 Unified Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              Frontend (React App)                            │
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │  Single EventSource Connection: GET /api/sse                         │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                              Backend (Hono)                                  │
│                                                                              │
│  ┌────────────────────────────┐        ┌─────────────────────────────────┐  │
│  │  Unified SSE Endpoint      │        │  SseManager                     │  │
│  │  (routes/sseRoutes.ts)     │───────▶│  (services/sseManager.ts)       │  │
│  │                            │        │                                 │  │
│  │  - Accepts connections     │        │  - Client registry              │  │
│  │  - Heartbeat loop          │        │  - Handler registry             │  │
│  │  - Calls addClient()       │        │  - Envelope wrapping            │  │
│  │  - Calls removeClient()    │        │  - Protocol serialization       │  │
│  │                            │        │  - broadcast / sendToClient     │  │
│  │  (no business knowledge)   │        │  - Invoke handlers on           │  │
│  │                            │        │    connect / disconnect         │  │
│  └────────────────────────────┘        └──────────────┬────────────────────┘  │
│                                                       │ (registers handlers)   │
│                       ┌───────────────────────────────┼───────────────────┐   │
│                       ▼                               ▼                   ▼   │
│  ┌──────────────────────────┐  ┌──────────────────────────┐  ┌──────────────┐│
│  │  TaskFlowEngine          │  │  RobotCacheEventHandler  │  │ FutureModule ││
│  │  (services/)             │  │  (services/robotService) │  │              ││
│  │                          │  │                          │  │              ││
│  │  implements              │  │  implements              │  │ implements   ││
│  │    ISseManagerEventHandler│ │    CacheEventHandler &   │  │   ISseManagerEventHandler ││
│  │                          │  │    ISseManagerEventHandler│ │              ││
│  │  - emitFlowCreated()     │  │  - emitEntryUpdated()    │  │ - emitXxx()  ││
│  │  - emitFlowUpdated()     │  │  - emitEntryDeleted()    │  │              ││
│  │  - emitTaskUpdated()     │  │                          │  │              ││
│  │  - emitTaskResult()      │  │  - onClientConnected:    │  │              ││
│  │  - emitFlowCompleted()   │  │    push entry-current    │  │              ││
│  │  - emitFlowRemoved()     │  │    per cached entry      │  │              ││
│  │                          │  │                          │  │              ││
│  │  - onClientConnected:    │  │                          │  │              ││
│  │    push flow-current     │  │                          │  │              ││
│  │    per active flow       │  │                          │  │              ││
│  └──────────────────────────┘  └──────────────────────────┘  └──────────────┘│
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 File Structure

```
src/backend/src/
├── index.ts                              # Backend entry (modified: single SSE Manager instance, unified endpoint)
├── services/
│   ├── sseManager.ts                     # SSE Manager (NEW)
│   ├── taskFlowEngine/
│   │   ├── taskFlowEngine.ts             # MODIFIED: inject SseManager, implement ISseManagerEventHandler, add internal emit wrappers
│   │   └── index.ts                      # MODIFIED: remove old SseManager export, re-export from ../sseManager.ts
│   ├── robotService.ts                   # MODIFIED: RobotCacheEventHandler implements ISseManagerEventHandler
│   └── ...
├── memStore/
│   ├── sseManager.ts                     # DELETED (functionality merged into SseManager + handler interface)
│   └── index.ts                          # MODIFIED: remove MemStoreSseManager export
├── routes/
│   ├── sseRoutes.ts                      # NEW: unified /api/sse endpoint (no business knowledge)
│   ├── taskFlowRoutes.ts                 # MODIFIED: remove /events route
│   └── ...
└── ...
```

---

## 4. Core Class Design

### 4.1 SseManager

```typescript
export interface SseClient {
  id: string;
  controller: ReadableStreamDefaultController;
}

export interface ServerEvent<T = unknown> {
  event: string;
  payload: T;
  timestamp: string;
}

export interface ISseManagerEventHandler {
  onClientConnected(sseManager: SseManager, clientId: string): void;
  onClientDisconnected(sseManager: SseManager, clientId: string): void;
}

export class SseManager {
  private clients: Map<string, SseClient>;
  private handlers: ISseManagerEventHandler[];

  registerHandler(handler: ISseManagerEventHandler): void;
  unregisterHandler(handler: ISseManagerEventHandler): void;

  addClient(client: SseClient): void;
  removeClient(id: string): void;

  sendToClient<T>(clientId: string, event: string, payload: T): boolean;
  broadcast<T>(event: string, payload: T): void;

  getClientCount(): number;
}
```

**Responsibilities**:
- Maintain a `Map<string, SseClient>` registry of active connections.
- Maintain an ordered list of registered `ISseManagerEventHandler` instances.
- `registerHandler` / `unregisterHandler`: Add or remove a handler. `registerHandler` is idempotent (no-op if already registered).
- `addClient`: Register a new SSE client connection, then invoke `onClientConnected` on every registered handler in registration order. Each handler invocation is wrapped in try/catch; an exception is logged and does not block subsequent handlers.
- `removeClient`: Unregister a client by ID (no-op if not present), then invoke `onClientDisconnected` on every registered handler with the same exception isolation.
- `broadcast`: Iterate all clients, construct `ServerEvent` envelope, serialize to SSE protocol, and enqueue. On write failure, collect the client ID and invoke `removeClient` after the iteration completes (so `onClientDisconnected` fires for auto-removed clients).
- `sendToClient`: Send an envelope to a single client. Returns `true` on success, `false` if the client does not exist or the write failed. Auto-removes the client (triggering `onClientDisconnected`) on write failure.
- `getClientCount`: Expose current connection count for monitoring/health checks.

**Serialization Format**:
```
event: <event-name>
data: {"event":"<event-name>","payload":{...},"timestamp":"2026-06-04T12:00:00.000Z"}

```

### 4.2 ISseManagerEventHandler Interface

```typescript
interface ISseManagerEventHandler {
  onClientConnected(sseManager: SseManager, clientId: string): void;
  onClientDisconnected(sseManager: SseManager, clientId: string): void;
}
```

**Contract**:
- Both methods must be implemented (no optional methods); modules that do not need one of the callbacks implement an empty body.
- The `sseManager` parameter is provided so the handler can call `sendToClient(clientId, ...)` from within `onClientConnected` to push initial state.
- Handlers must not throw; if they do, the SSE Manager catches and logs the exception and continues with the next handler.
- Handlers are invoked synchronously in registration order. If a handler needs to perform asynchronous work, it should fire-and-forget (do not block the connect/disconnect path).

### 4.3 ServerEvent Envelope

```typescript
interface ServerEvent<T = unknown> {
  event: string;
  payload: T;
  timestamp: string;
}
```

The envelope is the **only** structure imposed by the SSE Manager. All modules fill the `payload` field with their own data.

---

## 5. Module Integration Design

### 5.1 TaskFlowEngine Integration

**Changes to `TaskFlowEngine`**:

1. Constructor receives `SseManager`.
2. `TaskFlowEngine` implements `ISseManagerEventHandler`.
3. In the constructor, `this.sseManager.registerHandler(this)` is called.
4. `onClientConnected` iterates the in-memory `flows` map and calls `sseManager.sendToClient(clientId, "task-flow-engine/flow-current", summary)` for each flow.
5. `onClientDisconnected` is implemented as a no-op (no per-client state).
6. Private emit wrappers remain for runtime broadcasting:

```typescript
onClientConnected(sseManager: SseManager, clientId: string): void {
  for (const record of this.flows.values()) {
    sseManager.sendToClient(clientId, "task-flow-engine/flow-current", this.summarize(record));
  }
}

onClientDisconnected(_sseManager: SseManager, _clientId: string): void {
  // No per-client state to clean up.
}

private emitFlowCreated(record: FlowRecord): void {
  this.sseManager.broadcast("task-flow-engine/flow-created", this.summarize(record));
}

private emitFlowUpdated(record: FlowRecord): void {
  this.sseManager.broadcast("task-flow-engine/flow-updated", this.summarize(record));
}

private emitFlowCompleted(record: FlowRecord): void {
  this.sseManager.broadcast("task-flow-engine/flow-completed", {
    flowId: record.id,
    state: record.state,
    results: record.results ?? null,
    finishedAt: record.finishedAt,
  });
}

private emitFlowRemoved(flowId: string): void {
  this.sseManager.broadcast("task-flow-engine/flow-removed", { flowId });
}

private emitTaskUpdated(flowId: string, taskName: string, state: TaskState): void {
  this.sseManager.broadcast("task-flow-engine/task-updated", { flowId, taskName, state });
}

private emitTaskResult(flowId: string, taskName: string, result: ValueMap): void {
  this.sseManager.broadcast("task-flow-engine/task-result", {
    flowId,
    taskName,
    state: "COMPLETED",
    result,
  });
}
```

### 5.2 RobotCacheEventHandler / RobotService Integration

**Changes to `RobotCacheEventHandler`**:

1. Constructor receives `SseManager` and `MemStore` (in addition to the existing `TaskFlowEngine` and `getRobotAddress` callback).
2. `RobotCacheEventHandler` implements both `CacheEventHandler` (from MemStore) and `ISseManagerEventHandler`.
3. `onClientConnected` iterates `memStore.listCaches()` and calls `sseManager.sendToClient(clientId, "memstore/entry-current", { key, value, properties })` for each entry that has a value.
4. `onClientDisconnected` is a no-op.
5. Private emit wrappers for cache-change events remain:

```typescript
onClientConnected(sseManager: SseManager, clientId: string): void {
  for (const entry of this.memStore.listCaches()) {
    if (entry.hasValue) {
      sseManager.sendToClient(clientId, "memstore/entry-current", {
        key: entry.key,
        value: entry.value,
        properties: entry.properties,
      });
    }
  }
}

onClientDisconnected(_sseManager: SseManager, _clientId: string): void {
  // No per-client state to clean up.
}

private emitEntryUpdated(entry: CacheEntry): void {
  this.sseManager.broadcast("memstore/entry-updated", {
    key: entry.key,
    value: entry.value,
    properties: entry.properties,
  });
}

private emitEntryDeleted(entry: CacheEntry): void {
  this.sseManager.broadcast("memstore/entry-deleted", {
    key: entry.key,
  });
}
```

**Changes to `RobotService`**:
- Constructor passes `memStore` to `RobotCacheEventHandler`.
- After constructing the handler, `RobotService` calls both `this.memStore.setHandler(handler)` (for cache events) and `this.sseManager.registerHandler(handler)` (for client lifecycle events).

### 5.3 Future Modules

Any future module requiring real-time frontend notification follows the same pattern:

1. Accept `SseManager` in constructor.
2. If the module needs initial-state push, implement `ISseManagerEventHandler` and call `sseManager.registerHandler(this)`.
3. Define internal `emitXxx()` wrapper methods.
4. Call `this.sseManager.broadcast("<module>/<event-type>", payload)` for runtime events.
5. Use `sseManager.sendToClient(clientId, ...)` from inside `onClientConnected` for initial state.

---

## 6. Unified HTTP Endpoint Design

### 6.1 Endpoint

```
GET /api/sse
```

**Response Headers**:
```
Content-Type: text/event-stream
Cache-Control: no-cache
Connection: keep-alive
```

### 6.2 Route Implementation

[createSseRoutes](../../src/backend/src/routes/sseRoutes.ts) creates one random `instanceId` when the backend mounts the router. Each `GET /api/sse` allocates a new `clientId` and enqueues `connected` with both identifiers and `heartbeatMs` before calling `sseManager.addClient`. This order lets the browser identify a new process before registered handlers send their initial snapshots.

The route sends `ping` at the advertised interval, which defaults to 5 seconds. Cancelling the stream unregisters the client and stops its timer. Connection and heartbeat messages carry plain JSON. Business modules send their own initial state through the manager's event envelope.

### 6.3 Deprecation of Legacy Endpoints

| Legacy Endpoint | Status | Action |
|-----------------|--------|--------|
| `GET /api/sse?key=` | Removed | Frontend migrated to a single shared connection; the query parameter is ignored by the route |
| `GET /api/flows/events` | Removed | Frontend migrated to the unified endpoint |

### 6.4 Frontend Single Shared Connection

[SharedSseConnection](../../src/frontend/src/api/sseClient.ts) manages one `EventSource` for `GET /api/sse`. The first subscription opens the stream. Additional subscribers reuse the active connection or wait for the scheduled retry. Releasing the last subscription closes the stream and cancels both timers.

- `subscribeMemStoreKey` routes robot updates by `payload.key`. `subscribeSseEvents` dispatches named events including task flow and mapping updates. `subscribeNavigation` also registers connection, error and restart callbacks.
- Each registration wraps its callback separately. Callback errors are reported through the browser when supported. Dispatch continues to other consumers. Cleanup decrements the subscriber count only on the first removal, even when multiple subscriptions reuse a callback.
- The task API filters `task-flow-engine/*`. Navigation listeners accept only `navigation.status` on a stream with a valid handshake. Mapping filters `mapping.status` by solution and robot. A shared backend generation counter advances before restart callbacks so pending navigation actions can detect a restart after page exit.
- A new stream has 15 seconds to receive a valid `connected` message. Each handshake or subsequent `ping` sets the deadline to three heartbeat intervals. Older servers that omit `heartbeatMs` use a 30-second interval. This detects a proxy that leaves an idle stream open after the backend exits.
- An error notifies subscribers of the outage. While the browser reports `CONNECTING` it handles reconnection within the existing deadline. On timeout or `CLOSED` the client removes listeners, closes the old stream and schedules a single replacement after 1, 2, 4, 8, then at most 10 seconds. A valid handshake resets the delay.
- The first valid `instanceId` establishes a baseline that survives stream replacement. If the ID changes, restart listeners invalidate old navigation state before connection listeners fetch fresh snapshots. Reconnecting to the same process preserves unresolved alerts. A browser `open` event alone never starts a resync. See [navigation recovery](robot_navigation_design.md).


---

## 7. Event Namespace Registry

| Namespace | Emitter | Trigger Condition | Payload Shape |
|-----------|---------|-------------------|---------------|
| `connected` | Route layer | Client connects | `{ clientId: string, instanceId: string, heartbeatMs: number }` |
| `ping` | Route layer | Heartbeat interval | `{ type: "ping" }` |
| `navigation.status` | NavigationService | Task state changes | Full [navigation status](robot_navigation_design.md) with scope, revision, task ID and `taskRequestId` |
| `mapping.status` | Mapping service | State changes | `{ solutionId, robotId, revision }` |
| `memstore/entry-current` | RobotCacheEventHandler | `onClientConnected` (initial push, per entry) | `{ key, value, properties }` |
| `memstore/entry-updated` | RobotCacheEventHandler | `updateCache()` called | `{ key, value, properties }` |
| `memstore/entry-deleted` | RobotCacheEventHandler | Cache deleted or TTL expired | `{ key }` |
| `task-flow-engine/flow-current` | TaskFlowEngine | `onClientConnected` (initial push, per flow) | `FlowSummary` |
| `task-flow-engine/flow-created` | TaskFlowEngine | Flow created | `FlowSummary` |
| `task-flow-engine/flow-updated` | TaskFlowEngine | Flow state changes | `FlowSummary` |
| `task-flow-engine/flow-completed` | TaskFlowEngine | Flow reaches terminal state | `{ flowId, state, results, finishedAt }` |
| `task-flow-engine/flow-removed` | TaskFlowEngine | Flow deleted or TTL cleaned up | `{ flowId }` |
| `task-flow-engine/task-updated` | TaskFlowEngine | Task starts or finishes | `{ flowId, taskName, state }` |
| `task-flow-engine/task-result` | TaskFlowEngine | Task finishes successfully | `{ flowId, taskName, state, result }` |

---

## 8. Key Flow Sequence Diagrams

### 8.1 Client Connection and Initial State Push

```mermaid
sequenceDiagram
    participant Client as Frontend
    participant Route as /api/sse Route
    participant SSE as SseManager
    participant H1 as RobotCacheEventHandler
    participant H2 as TaskFlowEngine
    participant Store as MemStore / flows

    Client->>Route: GET /api/sse
    Route->>Client: event: connected data: { clientId, instanceId, heartbeatMs }
    Route->>SSE: addClient({ id, controller })

    SSE->>H1: onClientConnected(this, clientId)
    H1->>Store: memStore.listCaches()
    Store-->>H1: CacheEntry[]
    loop For each entry with hasValue
        H1->>SSE: sendToClient(clientId, "memstore/entry-current", payload)
        SSE->>Client: event: memstore/entry-current
    end

    SSE->>H2: onClientConnected(this, clientId)
    H2->>Store: this.flows.values()
    Store-->>H2: FlowRecord[]
    loop For each flow
        H2->>SSE: sendToClient(clientId, "task-flow-engine/flow-current", summary)
        SSE->>Client: event: task-flow-engine/flow-current
    end

    Note over Client,Route: Heartbeat loop (every 5s by default)
    Route->>Client: event: ping data: { type: "ping" }
```

### 8.2 MemStore Cache Update Broadcast

```mermaid
sequenceDiagram
    participant Handler as RobotCacheEventHandler
    participant SSE as SseManager
    participant Client1 as Frontend Client A
    participant Client2 as Frontend Client B

    Handler->>Handler: onValueChanged(entry)
    Handler->>Handler: emitEntryUpdated(entry)
    Handler->>SSE: broadcast("memstore/entry-updated", payload)

    SSE->>Client1: event: memstore/entry-updated data: { event, payload, timestamp }
    SSE->>Client2: event: memstore/entry-updated data: { event, payload, timestamp }
```

### 8.3 TaskFlowEngine Flow Lifecycle Events

```mermaid
sequenceDiagram
    participant Engine as TaskFlowEngine
    participant SSE as SseManager
    participant Client as Frontend

    Engine->>Engine: createFlow()
    Engine->>Engine: emitFlowCreated(record)
    Engine->>SSE: broadcast("task-flow-engine/flow-created", summary)
    SSE->>Client: event: task-flow-engine/flow-created

    Engine->>Engine: finalizeFlow()
    Engine->>Engine: emitFlowUpdated(record)
    Engine->>SSE: broadcast("task-flow-engine/flow-updated", summary)
    SSE->>Client: event: task-flow-engine/flow-updated

    Engine->>Engine: emitFlowCompleted(record)
    Engine->>SSE: broadcast("task-flow-engine/flow-completed", payload)
    SSE->>Client: event: task-flow-engine/flow-completed
```

### 8.4 Client Disconnection Cleanup

```mermaid
sequenceDiagram
    participant Client as Frontend
    participant Route as /api/sse Route
    participant SSE as SseManager
    participant H1 as RobotCacheEventHandler
    participant H2 as TaskFlowEngine

    Client->>Client: Close connection
    Route->>SSE: removeClient(clientId)
    SSE->>SSE: Delete client from Map
    SSE->>H1: onClientDisconnected(this, clientId)
    SSE->>H2: onClientDisconnected(this, clientId)

    alt Or: broadcast detects failure
        SSE->>SSE: controller.enqueue() throws
        SSE->>SSE: Collect failed client IDs
        SSE->>SSE: removeClient(failedId) for each
        SSE->>H1: onClientDisconnected(this, failedId)
        SSE->>H2: onClientDisconnected(this, failedId)
    end
```

### 8.5 Handler Exception Isolation

```mermaid
sequenceDiagram
    participant Route as /api/sse Route
    participant SSE as SseManager
    participant H1 as Handler A (throws)
    participant H2 as Handler B (normal)

    Route->>SSE: addClient(client)
    SSE->>H1: onClientConnected(this, clientId)
    H1-->>SSE: throws Error
    SSE->>SSE: console.error(error)
    SSE->>H2: onClientConnected(this, clientId)
    H2-->>SSE: returns normally
    SSE-->>Route: returns (no exception)
```

---

## 9. Migration Plan

### 9.1 Step 1: Create SseManager

- Create `src/backend/src/services/sseManager.ts` with `SseManager` class and `ISseManagerEventHandler` interface.
- Export `SseClient`, `ServerEvent`, `ISseManagerEventHandler`, and `SseManager`.

### 9.2 Step 2: Update TaskFlowEngine

- Modify `taskFlowEngine.ts` to import `SseManager` and `ISseManagerEventHandler`.
- Change constructor parameter type to `SseManager`.
- Make the class `implements ISseManagerEventHandler`.
- In the constructor, call `this.sseManager.registerHandler(this)`.
- Implement `onClientConnected` (push current flows) and `onClientDisconnected` (no-op).
- Add private `emitXxx` wrapper methods.

### 9.3 Step 3: Update RobotService

- Modify `robotService.ts` to import `SseManager` and `ISseManagerEventHandler`.
- Update `RobotCacheEventHandler` to accept `SseManager` and `MemStore` in its constructor.
- Make `RobotCacheEventHandler` implement both `CacheEventHandler` and `ISseManagerEventHandler`.
- In `RobotService` constructor, call both `memStore.setHandler(handler)` and `sseManager.registerHandler(handler)`.
- Add private `emitEntryUpdated` / `emitEntryDeleted` wrappers.

### 9.4 Step 4: Update Backend Entry

- In `index.ts`:
  - Replace `new SseManager()` (old TaskFlowEngine one) and `new MemStoreSseManager()` with a single `new SseManager()`.
  - Inject the same instance into both `TaskFlowEngine` and `RobotService`.
  - Add unified `/api/sse` route.
  - Remove old `/api/sse?key=` route.
  - Remove any inline `onClientConnect` callback code (now handled by registered handlers).

### 9.5 Step 5: Cleanup

- Delete `src/backend/src/memStore/sseManager.ts`.
- Remove `MemStoreSseManager` export from `src/backend/src/memStore/index.ts`.
- Remove `/events` route from `taskFlowRoutes.ts`.
- Update tests to use `SseManager` instead of the two legacy classes.

---

## 10. Error Handling Strategy

| Exception Scenario | Handling Approach |
|--------------------|-------------------|
| Client write failure during broadcast | Catch error, collect client ID, after iteration call `removeClient` (which triggers `onClientDisconnected` on handlers) |
| Client write failure during `sendToClient` | Same as above, plus return `false` to caller |
| Client disconnection during heartbeat | Route layer catches `enqueue` failure, calls `removeClient` |
| Invalid event name (empty / whitespace) in broadcast or sendToClient | Throws `Error("Event name must not be empty")` |
| Payload serialization failure | `broadcast()` catches `JSON.stringify` error, silently skips the event for all clients; `sendToClient()` returns `false` |
| `sendToClient` to unknown client ID | Returns `false`, no exception |
| Double `removeClient` call | Idempotent: no-op (no handler invocation) on second call |
| Double `addClient` with same ID | Overwrites previous client and re-invokes `onClientConnected` on handlers |
| Handler throws in `onClientConnected` or `onClientDisconnected` | Caught and logged via `console.error`; subsequent handlers still invoked; client connect/disconnect succeeds |
| Double `registerHandler` with same instance | Idempotent: ignored |
| `unregisterHandler` for non-registered handler | Idempotent: no-op |

---

## 11. Differences from Legacy Implementation

| Aspect | Legacy (Two Managers) | Current (SseManager) |
|--------|----------------------|---------------------|
| Number of managers | 2 (`MemStoreSseManager`, `SseManager`) | 1 (`SseManager`) |
| HTTP endpoints | `/api/sse?key=`, `/api/flows/events` | `/api/sse` |
| Frontend connections | 2 EventSources | 1 EventSource |
| Subscription model | Key-based callbacks (MemStore) + global client set (TaskFlow) | Global client map + handler interface |
| Initial state push | `subscribe()` callback (MemStore) | Business modules implement `ISseManagerEventHandler.onClientConnected` |
| Route ↔ business coupling | Route layer iterated `memStore.listCaches()` directly | Route layer has no business imports |
| Event format | Ad-hoc JSON (MemStore) vs SSE protocol with timestamp (TaskFlow) | Standardized `ServerEvent` envelope with timestamp |
| Event naming | No namespace (MemStore uses `type` field) | Structured namespace (`module/event-type`) |
| Module broadcast pattern | Direct `broadcast()` calls scattered in code | Encapsulated `emitXxx()` wrapper methods |
| Extensibility | Requires new endpoint or manager for new modules | New module just implements `ISseManagerEventHandler` and calls `registerHandler` |
