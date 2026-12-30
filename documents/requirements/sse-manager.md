# SSE Manager Module Requirements

## 1. Background and Objectives

### 1.1 Background

Earlier versions used separate MemStore and TaskFlowEngine streams. Studio now shares `GET /api/sse` across robot monitoring, task flows, mapping and navigation. The browser may stop retrying after an HTTP error, or a proxy may keep the browser connection open after a backend restart. Either failure can prevent the frontend from learning the new backend identity.

### 1.2 Objective

Design and implement a single, consolidated **SSE Manager** as the sole backend-to-frontend notification channel. All modules broadcast events through this single manager. Event differentiation is achieved via structured event names (namespaces).

### 1.3 Scope

- The SSE Manager module itself
- Integration with MemStore / RobotService (cache events)
- Integration with TaskFlowEngine (flow lifecycle events)
- Unified HTTP SSE endpoint design
- Message envelope standardization
- Connection lifecycle event handler interface for business modules
- Frontend connection sharing, heartbeat monitoring, recovery and detection of a new backend instance

The [navigation requirements](robot_navigation_requirements.md) define which alerts to retain or clear.

---

## 2. Functional Requirements

### FR-SSE-001: SSE Manager as Sole Notification Channel

- The SSE Manager must be the **only** component responsible for managing HTTP SSE connections to the frontend.
- All backend modules that need to push real-time events to the frontend must do so through the SSE Manager instance.
- No module is permitted to directly manipulate `ReadableStreamDefaultController` or raw HTTP response streams for event push purposes.

### FR-SSE-002: Event Namespace Isolation

- Events must be differentiated by structured event names (namespaces), not by separate endpoints or managers.
- Event names must follow the pattern: `<module>/<event-type>`.
- Examples:
  - `memstore/entry-updated`
  - `memstore/entry-deleted`
  - `memstore/entry-current`
  - `task-flow-engine/flow-created`
  - `task-flow-engine/flow-updated`
  - `task-flow-engine/flow-current`
  - `task-flow-engine/flow-completed`
  - `task-flow-engine/flow-removed`
  - `task-flow-engine/task-updated`
  - `task-flow-engine/task-result`

### FR-SSE-003: Module-Defined Payloads

- The SSE Manager must not impose any payload structure constraints beyond wrapping it in the standard envelope.
- Each module is responsible for defining and constructing its own payload shape.
- Payloads are passed as `unknown` (or `Record<string, unknown>`) to the broadcast method.

### FR-SSE-004: Constructor Injection of SSE Manager Instance

- The SSE Manager instance must be created once at application startup (e.g., in `index.ts`).
- This same instance must be injected into all modules that require event broadcasting capability.
- Modules must receive the instance via their constructors (dependency injection).
- Affected modules: `TaskFlowEngine`, `RobotService` (via `RobotCacheEventHandler`).

### FR-SSE-005: Internal Broadcast Wrappers in Modules

- Each module must encapsulate its broadcast logic internally. Modules must not expose raw `broadcast(event, payload)` calls across their public interfaces.
- `TaskFlowEngine` must provide private methods such as `emitFlowCreated()`, `emitFlowUpdated()`, `emitTaskUpdated()`, etc., which internally call `this.sseManager.broadcast(...)`.
- `RobotCacheEventHandler` must provide private methods such as `emitEntryUpdated()`, `emitEntryDeleted()`, etc., which internally call `this.sseManager.broadcast(...)`.

### FR-SSE-006: Standardized Message Envelope

- All business events use the standard envelope. The route sends `connected` and `ping` as plain JSON.
- Envelope structure:
  ```typescript
  interface ServerEvent<T = unknown> {
    event: string;        // Event namespace, e.g., "task-flow-engine/flow-created"
    payload: T;           // Module-defined payload
    timestamp: string;    // ISO 8601 format, e.g., "2026-06-04T12:00:00.000Z"
  }
  ```
- The SSE Manager is responsible for serializing the envelope to JSON and formatting it into the SSE protocol (`event: <event>\ndata: <json>\n\n`).

### FR-SSE-007: Unified HTTP SSE Endpoint

- The backend must expose a **single** SSE endpoint: `GET /api/sse`.
- This endpoint replaces the existing `/api/sse?key=` (MemStore) and `/api/flows/events` (TaskFlowEngine) endpoints.
- All frontend EventSource connections connect to this unified endpoint.
- The endpoint returns `Content-Type: text/event-stream` with appropriate cache-control headers.

### FR-SSE-008: Connection Lifecycle Management

- The SSE Manager must maintain a registry of active client connections.
- Each client connection must have a unique identifier (UUID).
- When a client disconnects, the SSE Manager must automatically remove the client from the registry to prevent memory leaks.
- The SSE Manager must handle write failures gracefully: if `controller.enqueue()` throws (e.g., client disconnected), the client must be removed from the registry.

### FR-SSE-009: Heartbeat (Ping) Support

- The unified SSE endpoint must support periodic heartbeat (ping) messages to keep connections alive and detect zombie connections.
- The route sends `connected` before any initial business snapshots. It includes a new `clientId` per connection, the backend `instanceId` shared by all connections to that process, and `heartbeatMs`.
- The ping interval is configurable at the route level and defaults to 5 seconds.
- Ping events should use the `ping` event name (SSE protocol level), with payload `{ type: "ping" }`.

### FR-SSE-010: Connection Lifecycle Event Handler Interface

- The SSE Manager must expose an interface `ISseManagerEventHandler` so that business modules can react to client connection lifecycle events.
- Interface definition:
  ```typescript
  interface ISseManagerEventHandler {
    onClientConnected(sseManager: SseManager, clientId: string): void;
    onClientDisconnected(sseManager: SseManager, clientId: string): void;
  }
  ```
- The SSE Manager must internally maintain an ordered list of registered handlers.
- The SSE Manager must provide `registerHandler(handler)` and `unregisterHandler(handler)` methods.
- When a client is added to the registry (via `addClient`), the SSE Manager must invoke `onClientConnected` on every registered handler, in registration order.
- When a client is removed from the registry (via `removeClient`, including write-failure auto-removal), the SSE Manager must invoke `onClientDisconnected` on every registered handler, in registration order.
- Handler invocation must be isolated: if one handler throws, the exception must be caught and logged, and subsequent handlers must still be invoked. The client connect/disconnect operation itself must not fail because of a handler exception.
- Registering the same handler instance twice must be a no-op (idempotent).
- Unregistering a handler that is not registered must be a no-op (idempotent).

### FR-SSE-011: Per-Client Targeted Send

- The SSE Manager must provide a `sendToClient(clientId, event, payload)` method that sends an event to a single client identified by its ID.
- This method must use the same envelope format (`ServerEvent`) and SSE protocol serialization as `broadcast()`.
- If the target client does not exist, the method returns `false` and does not throw.
- If the write fails, the client must be removed from the registry (and `onClientDisconnected` invoked on registered handlers), and the method returns `false`.
- On success, the method returns `true`.
- This method enables business modules to push module-specific initial state to newly connected clients from within their `onClientConnected` handler implementations.

### FR-SSE-012: Initial State Push by Business Modules

- Pushing module-specific initial state to a newly connected client is the responsibility of the business module, not the SSE Manager and not the HTTP route layer.
- Business modules that need to push initial state must implement `ISseManagerEventHandler`, register themselves with the SSE Manager, and use `sseManager.sendToClient(clientId, ...)` from within `onClientConnected`.
- Examples:
  - `RobotCacheEventHandler` iterates over `memStore.listCaches()` and sends one `memstore/entry-current` event per cached entry.
  - `TaskFlowEngine` iterates over its in-memory flow records and sends one `task-flow-engine/flow-current` event per active flow.

### FR-SSE-013: Single Shared Frontend Connection

- The frontend must consume all SSE events through a **single** `EventSource` connected to the unified endpoint `GET /api/sse`.
- Consumers subscribe by event name for task flows, mapping and navigation or by MemStore key for individual robot updates.
- The connection is opened on the first subscription and closed when the last subscription is released (reference counting).
- At most one `EventSource` may be active for the application, independent of the number of robots or tasks displayed.
- While subscribers remain, recover automatically from a missing handshake, three missed heartbeat intervals, and a closed stream including HTTP 500. Preserve browser retries for a recoverable disconnect. Cancel outstanding timers and retries when the last subscriber leaves.
- Each subscription owns one release operation. Repeated cleanup or a failing callback must leave other subscribers active. Task flow consumers receive only `task-flow-engine/*` events. Navigation consumes `navigation.status` only after the handshake.
- Treat a change between two valid backend instance IDs as a restart. A timeout, transport error, browser open event or new client ID alone must preserve unresolved navigation alerts.

---

## 3. Non-Functional Requirements

### NFR-SSE-001: Performance

- The SSE Manager must support at least 100 concurrent client connections without significant performance degradation.
- A broadcast operation must complete in O(n) time relative to the number of connected clients, where n <= 100.
- Handler list iteration on connect/disconnect must complete in O(h) time where h is the number of registered handlers (expected to be small, typically <= 10).

### NFR-SSE-002: Memory Efficiency

- Disconnected clients must be removed from the registry immediately upon write failure.
- No memory leaks must occur under normal connection/disconnection patterns.
- Handler registrations must not accumulate duplicates.

### NFR-SSE-003: Error Resilience

- A single client's disconnection or write failure must not affect event delivery to other clients.
- The SSE Manager must never throw an exception during `broadcast()` due to client write failures; all such errors are caught and handled internally.
- A handler exception during `onClientConnected` or `onClientDisconnected` must not propagate; it must be caught and logged.

### NFR-SSE-004: Type Safety

- All code must be written in TypeScript with strict typing.
- The envelope interface must be generic (`ServerEvent<T>`) to allow modules to specify payload types while maintaining type safety in their internal wrapper methods.
- The `ISseManagerEventHandler` interface must be exported so that business modules can implement it with full type checking.

---

## 4. Module Boundaries

### Within SSE Manager Scope

- Client connection registry (add/remove)
- Handler registry (register/unregister)
- Invocation of registered handlers on connect/disconnect with exception isolation
- Broadcast to all connected clients
- Targeted send to a single client (`sendToClient`)
- Message envelope construction (adding `timestamp`)
- SSE protocol serialization (`event: ...\ndata: ...\n\n`)
- Write failure handling and client cleanup

### Outside SSE Manager Scope

- Payload content definition (module responsibility)
- Event triggering business logic (module responsibility)
- HTTP route handler setup (route layer responsibility)
- Iteration over module-owned state (e.g., `memStore.listCaches()`, `taskFlowEngine.flows`) for initial state push (business module responsibility, implemented inside `onClientConnected`)
- Heartbeat loop implementation (route layer responsibility)

---

## 5. Constraints

- **Technology Stack**: TypeScript + ES6 modules + Hono.
- **No External Dependencies**: The SSE Manager must not introduce new npm dependencies beyond what the project already uses.
- **No Breaking Changes to Module APIs (initially)**: Modules continue to expose the same public methods; only their internal event emission logic changes.
- All logs and comments must be in English.
