# 解决方案管理模块 — 软件设计文档

> 本文档承接《解决方案管理模块需求规格说明书》，对需求中涉及的技术实现进行设计细化。

---

## 1. 概述

本文档描述解决方案管理模块的内部接口设计、核心服务类结构、与对象存储层的交互方式，以及当前激活解决方案状态管理的设计方案。

---

## 2. 设计约束

- 后端提供专用的解决方案 RESTful API（`/api/solutions/...`）和机器人 RESTful API（`/api/solutions/:solutionId/robots/...`），业务逻辑由后端 `SolutionService` 和 `RobotService` 实现。
- 后端 `SolutionService` 和 `RobotService` 内部调用对象存储服务（`ObjectStore`）进行数据持久化，不通过 Hono 路由转发。
- 后端在内存中维护所有用户打开过的解决方案列表及每个解决方案对应的机器人列表缓存。机器人动态信息（model、SN 等）通过后端 mem_store 缓存层管理，支持 TTL 自动淘汰、定时刷新和 SSE 实时推送。
- 前端通过专用的解决方案和机器人 API 访问数据，不再直接调用通用对象存储 API 操作解决方案和机器人数据。
- 通用对象存储 RESTful API（`/api/objects/...`）和制品管理 API（`/api/artifacts/...`）继续保留，供其他功能模块使用。
- 模块内部使用 TypeScript + ES6 模块语法。
- 所有接口定义仅为设计阶段草案，实现时可根据实际情况调整参数和返回值。

---

## 3. 内部接口设计

### 3.1 解决方案服务接口（SolutionService）

后端提供专用的 `SolutionService`，内部调用 `ObjectStore` 进行数据持久化，并在内存中维护已打开的解决方案列表。

```typescript
interface SolutionMeta {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  version: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

interface CreateSolutionInput {
  id?: string;          // optional; auto-generated when omitted
  name: string;
  description?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

interface SolutionListResult {
  items: SolutionMeta[];
  corruptedIds: string[]; // IDs with missing or unreadable meta
}

interface OpenedSolutionEntry {
  id: string;
  name: string;
  openedAt: string; // ISO 8601 date-time
}

interface SolutionService {
  create(input: CreateSolutionInput): Promise<SolutionMeta>;
  list(): Promise<SolutionListResult>;
  get(id: string): Promise<SolutionMeta>;
  update(id: string, patch: Partial<Omit<SolutionMeta, "id" | "createdAt" | "version">>): Promise<SolutionMeta>;
  remove(id: string): Promise<void>;
  clone(sourceId: string, newName: string): Promise<SolutionMeta>;
  exportSolution(id: string, destinationPath?: string): Promise<{ filePath: string }>;
  importSolution(zipPath: string, targetPath: string): Promise<{ ok: boolean }>;
  open(id: string): Promise<SolutionMeta>;
  closeSolution(id: string): boolean;
  getOpenedSolutions(): OpenedSolutionEntry[];
  isOpened(id: string): boolean;
}
```

### 3.2 解决方案 HTTP API

后端提供专用的解决方案 RESTful API，前端使用此 API 管理解决方案生命周期。

**HTTP Endpoints**:

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/solutions` | Create a solution |
| GET | `/api/solutions` | List all solutions |
| GET | `/api/solutions/opened` | List opened solutions in memory |
| GET | `/api/solutions/:id` | Get solution by ID |
| PUT | `/api/solutions/:id` | Update solution |
| DELETE | `/api/solutions/:id` | Delete solution |
| POST | `/api/solutions/:id/open` | Open solution (track in memory) |
| POST | `/api/solutions/:id/close` | Close solution (release from memory) |
| POST | `/api/solutions/:id/clone` | Clone solution |
| POST | `/api/solutions/:id/export` | Export solution to ZIP |
| POST | `/api/solutions/import` | Import solution from ZIP |

### 3.3 机器人服务接口（RobotService）

后端提供专用的 `RobotService`，内部调用 `ObjectStore` 进行数据持久化，在内存中缓存每个解决方案的机器人列表，并通过 mem_store 管理机器人动态信息的缓存与刷新。

```typescript
interface StoredRobotData {
  id: string;
  address: string;
  addressType: "ip" | "mdns";
  alias: string;
  port: number;
  createdAt: string;
  updatedAt: string;
}

interface CreateRobotInput {
  address: string;
  alias?: string;
}

interface RobotBasicInfo {
  model: string;
  robotSn: string;
  thingsId: string;
  vendorId: string;
  productId: string;
  mainBoardSn: string;
  mainBoardId: string;
  mainSomSn: string;
}

interface RobotWithBasicInfo extends StoredRobotData {
  basicInfo: RobotBasicInfo | null;
  basicInfoFetchedAt: string | null;
}

interface RobotServiceOptions {
  sshUsername?: string;
  sshPassword?: string;
  fetchRobotBasicInfo: (ip: string, port: number, username: string, password: string) => Promise<RobotBasicInfo>;
}

interface RobotService {
  list(solutionId: string): Promise<StoredRobotData[]>;
  get(solutionId: string, robotId: string): Promise<StoredRobotData>;
  create(solutionId: string, input: CreateRobotInput): Promise<StoredRobotData>;
  update(solutionId: string, robotId: string, patch: Partial<Pick<StoredRobotData, "alias" | "address" | "port">>): Promise<StoredRobotData>;
  remove(solutionId: string, robotId: string): Promise<void>;
  removeSolutionCache(solutionId: string): void;
  getRobotInfoList(solutionId: string): Promise<RobotWithBasicInfo[]>;
  getRobotInfo(solutionId: string, robotId: string): Promise<RobotWithBasicInfo>;
}

function buildRobotInfoKey(solutionId: string, robotId: string): string;
```

> **Mem_store key 规则**：机器人动态信息在 mem_store 中的 key 格式为 `robot:{solutionId}/{robotId}`。采用命名空间前缀 `robot:` 避免与其他资源类型的 key 冲突，`/` 分隔 solutionId 和 robotId 表达层次关系。前端订阅 SSE 时必须使用与此一致的 key。

### 3.4 机器人 HTTP API

后端提供专用的机器人 RESTful API，嵌套在解决方案路由下。

**HTTP Endpoints**:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/solutions/:solutionId/robots` | List robots in solution (StoredRobotData) |
| GET | `/api/solutions/:solutionId/robots/info` | List robots with basic info (RobotWithBasicInfo) |
| GET | `/api/solutions/:solutionId/robots/info/:robotId` | Get single robot with basic info |
| GET | `/api/solutions/:solutionId/robots/memstore-key/:robotId` | Get mem_store key for robot |
| GET | `/api/solutions/:solutionId/robots/csv-template` | Download robot CSV import template |
| GET | `/api/solutions/:solutionId/robots/export` | Export all robots and populated dynamic info columns as CSV |
| POST | `/api/solutions/:solutionId/robots/import` | Import robot definitions from multipart CSV file |
| GET | `/api/solutions/:solutionId/robots/:robotId` | Get robot by ID (StoredRobotData) |
| POST | `/api/solutions/:solutionId/robots` | Create robot |
| PUT | `/api/solutions/:solutionId/robots/:robotId` | Update robot |
| DELETE | `/api/solutions/:solutionId/robots/:robotId` | Delete robot |
| POST | `/api/solutions/:solutionId/robots/:robotId/power` | Execute a robot power action (shutdown / reboot); no task record |

`POST .../power` 请求体为 `{ "action": "shutdown" | "reboot" }`（其他取值返回 `400 INVALID_INPUT`）。该接口为**即时动作**，不创建 flow：路由委托 `RobotPowerService` 解析机器人存储地址后直接执行 `RobotPowerTask`，成功返回 `{ ok: true, robotId, action }`。由于 `RobotPowerTask` 对任何失败（机器人不可达、SSH 连接中断、命令返回非 0 退出码）均忽略并返回成功，电源动作本身不会产生错误响应；仅在请求层面出错时（如机器人记录不存在返回 `ROBOT_NOT_FOUND`，或其余异常返回 `502 POWER_ACTION_FAILED`）才返回错误。

`PUT .../robots/:robotId` 的地址更新语义：若 `address` 不含端口且同时提供 `port`，使用显式 `port`；若 `address` 内已包含端口，则以 `address` 中的端口为准。

机器人 CSV 的模板、导入和导出由独立 `RobotCsvService` 复用 `RobotService.list()` / `create()` / `getRobotInfoList()` 实现，不直接操作 ObjectStore，也不创建任务 flow。`csv-template` 与 `export` 静态 GET 路由必须注册在 `GET /:robotId` 之前。导入采用逐行跳过策略，导出动态省略整列为空的可选字段；完整接口、结果 Schema、前端状态机和时序见[机器人列表 CSV 导入导出设计](robot_csv_import_export_design.md)。

### 3.5 MemStore 服务接口（MemStore）

后端内置 mem_store 模块，提供带 TTL 的内存键值缓存、定时刷新、SSE 实时推送能力。机器人动态信息通过 mem_store 进行缓存管理。

```typescript
interface Dag {
  type: string;
  [key: string]: unknown;
}

interface CacheConfig {
  ttlMs: number;
  cron?: string;
  preExpireWarningMs?: number;
}

interface CacheValuePayload {
  value: unknown;
  hasValue: boolean;
  createdAt: number;
  updatedAt: number;
  expireAt: number;
}

interface MemStore {
  createCache(key: string, dag: Dag, config: CacheConfig, initialValue?: unknown): void;
  getCache(key: string): unknown | undefined;
  hasCache(key: string): boolean;
  updateCache(key: string, value: unknown): void;
  deleteCache(key: string): void;
  deleteByPrefix(prefix: string): string[];
  triggerRefresh(key: string): Promise<unknown>;
  subscribe(key: string, onData: (data: string) => void): () => void;
}
```

> **机器人信息缓存配置**：机器人信息的 TTL 为 5 分钟（`ttlMs: 300000`），后台定时刷新间隔为 180 秒（`cron: "*/180"`）。TTL 过期只使信息值失效；`retainOnExpire` 保留注册元数据和周期调度，不发送删除事件。后台在没有浏览器查询时也继续尝试。机器人从解决方案中显式删除时，才按删除路径清理注册与任务。

### 3.6 MemStore HTTP API

后端提供 mem_store 的只读 RESTful API 和 SSE 订阅端点，供前端获取缓存的机器人动态信息及接收实时更新推送。

**HTTP Endpoints**:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/memstore/cache?key={key}` | Read cached value by key |
| POST | `/api/memstore/cache/refresh?key={key}` | Force refresh a cache key |
| GET | `/api/memstore/cache/meta?key={key}` | Read cache metadata |
| GET | `/api/sse` | Unified SSE endpoint for all module events (managed by shared `SseManager`, see `documents/design/sse-manager.md`) |

> **URL 设计说明**：由于 key 格式 `robot:{solutionId}/{robotId}` 包含 `/` 字符，不能作为 URL 路径参数，因此 mem_store REST API 使用 query parameter 传递 key（如 `?key=robot:my-solution/robot-abc123`）。统一 SSE 端点 `GET /api/sse` 不接受 key 参数：前端通过单条共享 SSE 连接接收所有事件，按事件负载中的 `key` 字段过滤自己关心的条目（详见 `documents/design/sse-manager.md` 6.4 节）。

### 3.2 当前激活解决方案管理器（ActiveSolutionManager）

负责维护应用会话中的单一激活上下文，并提供状态变更订阅机制。

```typescript
interface ActiveSolutionManager {
  getActiveId(): string | null;
  setActiveId(id: string): Promise<void>;
  clear(): void;
  onChange(callback: (id: string | null) => void): () => void;
}
```

### 3.3 最近使用解决方案管理器（RecentSolutionsManager）

维护一个持久化的、有序的最近访问解决方案列表（上限 10 条），用于快捷导航。

```typescript
interface RecentSolutionEntry {
  id: string;
  name: string;
  accessedAt: string; // ISO 8601 date-time
}

interface RecentSolutionsManager {
  getList(): RecentSolutionEntry[];
  recordAccess(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  onChange(callback: (entries: RecentSolutionEntry[]) => void): () => void;
}
```

### 3.4 制品服务接口（ArtifactService）

负责全局制品的生命周期管理和引用计数维护。

```typescript
interface ArtifactMeta {
  id: string;
  fileName: string;
  size: number;
  checksum: string;
  contentType: string;
  createdAt: string;
  refCount: number;
  metadata: Record<string, unknown>;
}

interface ArtifactReference {
  artifactId: string;
  purpose: string;
}

interface ArtifactService {
  upload(filePath: string, metadata?: Record<string, unknown>): Promise<ArtifactMeta>;
  list(): Promise<ArtifactMeta[]>;
  get(artifactId: string): Promise<ArtifactMeta | null>;
  remove(artifactId: string): Promise<void>;
  incrementRefCount(artifactId: string): Promise<void>;
  decrementRefCount(artifactId: string): Promise<void>;
}
```

### 3.5 对象存储 HTTP API

后端提供通用对象存储 RESTful API，前端直接使用此 API 读写所有业务数据。

```typescript
interface ObjectStoreResource {
  name: string;
  type: "file" | "directory";
  contentType?: string;
  size?: number;
}

interface ObjectStoreHttpClient {
  // List directory contents
  list(path: string): Promise<ObjectStoreResource[]>;
  // Get object as JSON
  get<T>(path: string): Promise<T | null>;
  // Put object as JSON
  put(path: string, data: unknown): Promise<{ ok: boolean }>;
  // Delete object or directory
  delete(path: string): Promise<{ ok: boolean }>;
  // Clone a directory recursively
  clone(sourcePath: string, targetPath: string): Promise<{ ok: boolean }>;
  // Export directory to ZIP archive
  export(sourcePath: string, destinationPath?: string): Promise<{ filePath: string }>;
  // Import ZIP archive to target path
  import(zipPath: string, targetPath: string): Promise<{ ok: boolean }>;
}
```

**HTTP Endpoints**:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/objects/list/{path}` | List directory contents |
| GET | `/api/objects/{path}` | Get object as JSON |
| PUT | `/api/objects/{path}` | Put object as JSON |
| DELETE | `/api/objects/{path}` | Delete object/directory |
| POST | `/api/objects/clone` | Clone directory (`{ sourcePath, targetPath }`) |
| POST | `/api/objects/export` | Export to ZIP (`{ sourcePath, destinationPath }`) |
| POST | `/api/objects/import` | Import from ZIP (`{ zipPath, targetPath }`) |

### 3.8 机器人 API 客户端（robotApi）

前端通过专用 RESTful API 实现机器人的生命周期管理，并通过 mem_store REST API 和 SSE 获取机器人动态信息。

```typescript
interface StoredRobotData {
  id: string;
  address: string;
  addressType: "ip" | "mdns";
  alias: string;
  port: number;
  createdAt: string;
  updatedAt: string;
}

interface RobotBasicInfoResponse {
  model: string;
  robotSn: string;
  thingsId: string;
  vendorId: string;
  productId: string;
  mainBoardSn: string;
  mainBoardId: string;
  mainSomSn: string;
}

interface RobotWithBasicInfoResponse extends StoredRobotData {
  basicInfo: RobotBasicInfoResponse | null;
  basicInfoFetchedAt: string | null;
}

interface RobotDefinition extends StoredRobotData {
  model: string;
  robotSN: string;
  thingsId: string;
  vendorId: string;
  productId: string;
  mainboardSN: string;
  mainboardId: string;
  mainSOMSN: string;
  megaCosmOSVersion: string;
  movebaseVersion: string;
  ggrVersion: string;
  l4tVersion: string;
  mcuFirmwareVersions: Record<string, string>;
  actuatorFirmwareVersions: Record<string, string>;
  sensorFirmwareVersions: Record<string, string>;
  mainControlHardwareVersion: string;
  mcuHardwareVersions: Record<string, string>;
  actuatorHardwareVersions: Record<string, string>;
  sensorHardwareVersions: Record<string, string>;
  hardwareDeviceTree: HardwareDeviceNode[];
}

interface CreateRobotInput {
  address: string;
  alias?: string;
}

interface ParsedAddress {
  host: string;
  port: number;
  addressType: "ip" | "mdns";
}

interface RobotApiClient {
  listRobots(solutionId: string): Promise<StoredRobotData[]>;
  fetchRobotsInfo(solutionId: string): Promise<RobotWithBasicInfoResponse[]>;
  fetchRobotInfo(solutionId: string, robotId: string): Promise<RobotWithBasicInfoResponse>;
  getRobot(solutionId: string, robotId: string): Promise<StoredRobotData>;
  createRobot(solutionId: string, input: CreateRobotInput): Promise<StoredRobotData>;
  updateRobot(solutionId: string, robotId: string, patch: Partial<Pick<StoredRobotData, "alias" | "address" | "port">>): Promise<StoredRobotData>;
  deleteRobot(solutionId: string, robotId: string): Promise<void>;
  sendRobotPowerAction(solutionId: string, robotId: string, action: RobotPowerAction): Promise<void>;
  getMemStoreValue(key: string): Promise<unknown | null>;
  refreshMemStoreKey(key: string): Promise<unknown | null>;
  subscribeMemStoreKey(key: string, onData: (data: { key: string; value: unknown; type: string }) => void): () => void;
}

function buildRobotMemStoreKey(solutionId: string, robotId: string): string;
function parseAddressInput(input: string): ParsedAddress | null;
function formatAddressDisplay(host: string, port: number): string;
function enrichRobot(stored: StoredRobotData): RobotDefinition;
function enrichRobotFromBackend(robot: RobotWithBasicInfoResponse): RobotDefinition;
function generateMockRobotInfo(address: string, alias: string): Omit<RobotDefinition, keyof StoredRobotData>;
```

> **Design decision**: 机器人动态信息（model、SN 等）由后端通过 SSH 协议从机器人获取，并通过 mem_store 缓存。前端首次通过 `/robots/info` 获取全量数据，之后通过单条共享 SSE 连接（`GET /api/sse`）订阅 mem_store 事件，按 key（`robot:{solutionId}/{robotId}` 及 `${...}/sw`）过滤接收每台机器人的实时更新推送，SSE 连接数恒为 1，不随机器人数量增长。当后端 SSH 获取失败或缓存尚未就绪时，前端仍使用 `generateMockRobotInfo()` 生成兜底数据。`enrichRobotFromBackend` 函数优先使用后端返回的 basicInfo，缺失字段用 mock 数据补充。仅 `alias`、`address` 和 `port` 可编辑/持久化，所有动态字段只读。

### 3.9 机器人电源操作服务（RobotPowerService）

机器人界面上的关机 / 重启按钮是**即时动作**，不经过任务流引擎，因此后端提供独立的轻量服务而非 DAG：

```typescript
export type RobotPowerAction = "shutdown" | "reboot";

export interface RobotPowerResult {
  robotId: string;
  action: RobotPowerAction;
}

export class RobotPowerService {
  constructor(robotService: RobotService, powerTaskClass: TaskResolverClass);
  execute(solutionId: string, robotId: string, action: RobotPowerAction): Promise<RobotPowerResult>;
}
```

- 依赖注入解析器类（而非注册名），由 `src/backend/src/index.ts` 依据 mock 模式注入 `RobotPowerTask` 或 `MockRobotPowerTask`，与 `ResolverRegistry` 的 mock 切换策略保持一致。
- `execute()` 通过 `RobotService.get()` 解析机器人的持久化 `address` / `port`（机器人在存储中的地址是唯一权威来源，不接受前端传入地址），随后直接 `new powerTaskClass().exec({ robotIp, robotPort, powerAction }, { flowId: \`robot-power-${robotId}\` })`。
- 由于不创建 flow，`BaseTask` 使用 `<standalone>` 语义的日志上下文，`flowId` 仅用于结构化日志关联。
- 该服务与批量电源任务（`RobotPowerTask` 的 DAG 调用）共享同一个解析器实现，从而保证列表按钮与批量任务使用完全相同的 SSH 命令。
- `RobotPowerTask` 为"即发即忘"，忽略所有失败并返回成功，因此 `execute()` 在机器人侧执行失败时仍正常返回，仅记录 warning 日志；只有机器人记录解析失败（如 `ROBOT_NOT_FOUND`）等请求层面错误才会抛出。

---

## 4. 对象存储路径映射

### 4.1 路径模板

| 操作 | HTTP 方法 | 对象存储路径 | Content-Type |
|------|----------|-------------|--------------|
| 创建/更新 meta | PUT | `/api/objects/v1/solutions/{id}/meta` | `application/json` |
| 读取 meta | GET | `/api/objects/v1/solutions/{id}/meta` | — |
| 列举全部解决方案 | GET | `/api/objects/list/v1/solutions` | — |
| 删除解决方案 | DELETE | `/api/objects/v1/solutions/{id}` | — |
| 子资源操作 | PUT/GET/DELETE | `/api/objects/v1/solutions/{id}/{namespace}/{resourceId}` | 按资源类型 |
| 克隆解决方案 | POST | `/api/objects/clone` | `application/json` |
| 导出解决方案 | POST | `/api/objects/export` | `application/json` |
| 导入解决方案 | POST | `/api/objects/import` | `application/json` |
| 上传制品文件 | PUT | `/api/artifacts/...` | 按实际文件类型推断 |
| 读取/删除制品 | GET/DELETE | `/api/artifacts/...` | — |

### 4.2 机器人子资源路径模板

| 操作 | HTTP 方法 | 对象存储路径 | Content-Type |
|------|----------|-------------|--------------|
| 创建/更新机器人存储数据 | PUT | `/api/objects/v1/solutions/{solutionId}/robots/{robotId}` | `application/json` |
| 读取机器人存储数据 | GET | `/api/objects/v1/solutions/{solutionId}/robots/{robotId}` | — |
| 列举解决方案下全部机器人 | GET | `/api/objects/list/v1/solutions/{solutionId}/robots` | — |
| 删除机器人 | DELETE | `/api/objects/v1/solutions/{solutionId}/robots/{robotId}` | — |

### 4.3 目录骨架初始化流程

创建解决方案时，系统必须通过写入 `.keep` 占位文件（或使用对象存储的空目录创建 API）预先创建以下子命名空间目录：

1. `PUT /api/objects/v1/solutions/{id}/meta` — write metadata
2. `PUT /api/objects/v1/solutions/{id}/robots/_keep` — placeholder for empty string
3. `PUT /api/objects/v1/solutions/{id}/upgrade-packages/_keep`
4. `PUT /api/objects/v1/solutions/{id}/maps/_keep`
5. `PUT /api/objects/v1/solutions/{id}/configs/_keep`
6. `PUT /api/objects/v1/solutions/{id}/diagnostics/_keep`
7. `PUT /api/objects/v1/solutions/{id}/logs/_keep`

对象存储会自动创建中间目录。预先创建所有命名空间可确保列表 API 始终返回可预测的结构，并消除懒初始化带来的竞态条件。

全局制品目录 `v1/artifacts/` 为独立顶级命名空间，不隶属于任何解决方案，无需在创建解决方案时预创建。

---

## 5. 核心类设计草案

### 5.1 SolutionApiClient (Frontend)

```
class SolutionApiClient {
  - objectStoreApi: ObjectStoreHttpClient
  + create(input: CreateSolutionInput): Promise<SolutionMeta>
  + list(): Promise<SolutionListResult>
  + get(id: string): Promise<SolutionMeta | null>
  + update(id: string, patch): Promise<SolutionMeta>
  + remove(id: string): Promise<void>
  + clone(sourceId: string, newName: string): Promise<SolutionMeta>
  + exportSolution(id: string, destinationPath?: string): Promise<{ filePath: string }>
  + importSolution(zipPath: string, targetPath: string): Promise<{ ok: boolean }>
  - slugify(text: string): string
  - generateId(name: string): string
  - bumpPatchVersion(currentVersion: string): string
  - createDirectorySkeleton(id: string): Promise<void>
}
```

### 5.2 ActiveSolutionManagerImpl

```
class ActiveSolutionManagerImpl implements ActiveSolutionManager {
  - activeId: string | null
  - listeners: Set<(id: string | null) => void>
  - storageKey: string
  + getActiveId(): string | null
  + setActiveId(id: string): Promise<void>
  + clear(): void
  + onChange(callback): () => void
  - persist(): void        // 使用 localStorage 持久化 activeId
  - restore(): void        // 从 localStorage 恢复 activeId
  - notify(): void
}
```

### 5.3 ArtifactServiceImpl

```
class ArtifactServiceImpl implements ArtifactService {
  - objectStoreBaseUrl: string
  + upload(filePath: string, metadata?): Promise<ArtifactMeta>
  + list(): Promise<ArtifactMeta[]>
  + get(artifactId: string): Promise<ArtifactMeta | null>
  + remove(artifactId: string): Promise<void>
  + incrementRefCount(artifactId: string): Promise<void>
  + decrementRefCount(artifactId: string): Promise<void>
  - computeChecksum(filePath: string): Promise<string>
  - findByChecksum(checksum: string): Promise<ArtifactMeta | null>
  - writeMeta(artifactId: string, meta: ArtifactMeta): Promise<void>
  - readMeta(artifactId: string): Promise<ArtifactMeta>
}
```

### 5.4 RecentSolutionsManagerImpl

```
class RecentSolutionsManagerImpl implements RecentSolutionsManager {
  - entries: RecentSolutionEntry[]
  - listeners: Set<(entries: RecentSolutionEntry[]) => void>
  - storageKey: string
  - maxEntries: number = 10
  + getList(): RecentSolutionEntry[]
  + recordAccess(id: string, name: string): Promise<void>
  + remove(id: string): Promise<void>
  + clear(): Promise<void>
  + onChange(callback): () => void
  - persist(): void        // 使用 localStorage 持久化 entries
  - restore(): void        // 从 localStorage 恢复 entries
  - notify(): void
}
```

### 5.5 RobotApiClient (Frontend)

```
class RobotApiClient {
  - objectStoreApi: ObjectStoreHttpClient
  + list(solutionId: string): Promise<StoredRobotData[]>
  + get(solutionId: string, robotId: string): Promise<StoredRobotData | null>
  + create(solutionId: string, input: CreateRobotInput): Promise<StoredRobotData>
  + update(solutionId: string, robotId: string, patch): Promise<StoredRobotData>
  + delete(solutionId: string, robotId: string): Promise<void>
}

// Frontend utilities (in types/robot.ts)
function enrichRobot(stored: StoredRobotData): RobotDefinition
function generateMockRobotInfo(address: string, alias: string): Omit<RobotDefinition, keyof StoredRobotData>
function generateRobotId(): string
function createStoredRobotData(input: CreateRobotInput, id: string): StoredRobotData
function parseAddressInput(input: string): ParsedAddress | null
function formatAddressDisplay(host: string, port: number): string
```

> **Note**: `generateMockRobotInfo` generates deterministic random data based on the robot's address. Only `StoredRobotData` is persisted to the object store. The `enrichRobot` function merges stored data with dynamically generated info to produce a complete `RobotDefinition` for display.

---

## 6. 关键时序设计

### 6.1 创建解决方案

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant ASM as ActiveSolutionManager
    participant RSM as RecentSolutionsManager
    participant OS as ObjectStore

    FAE->>UI: 输入名称、描述、标签
    UI->>SSI: create(input)
    SSI->>SSI: generateId(name)
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/meta
    OS-->>SSI: { ok: true }
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/robots/_keep
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/upgrade-packages/_keep
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/maps/_keep
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/configs/_keep
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/diagnostics/_keep
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/logs/_keep
    OS-->>SSI: 200 OK
    SSI-->>UI: SolutionMeta
    UI->>ASM: setActiveId(id)
    UI->>RSM: recordAccess(id, name)
    ASM-->>UI: 激活完成
```

### 6.2 切换当前激活解决方案

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant ASM as ActiveSolutionManager
    participant SSI as SolutionServiceImpl

    FAE->>UI: 选择另一解决方案并点击“切换”
    UI->>ASM: setActiveId(newId)
    ASM->>SSI: get(newId)
    SSI-->>ASM: SolutionMeta
    ASM->>ASM: 清空旧缓存
    ASM->>ASM: 持久化 newId
    ASM->>ASM: 通知 listeners
    ASM-->>UI: onChange 回调触发
    UI->>UI: 重载全部子功能视图
```

### 6.3 删除当前激活解决方案

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant ASI as ArtifactServiceImpl
    participant ASM as ActiveSolutionManager
    participant RSM as RecentSolutionsManager
    participant OS as ObjectStore

    FAE->>UI: 点击删除，完成两步确认
    UI->>SSI: remove(id)
    SSI->>SSI: collectAllArtifactReferences(id)
    SSI->>OS: GET /api/objects/v1/solutions/{id}/robots
    SSI->>OS: GET /api/objects/v1/solutions/{id}/upgrade-packages
    SSI->>OS: GET /api/objects/v1/solutions/{id}/maps
    SSI->>OS: GET /api/objects/v1/solutions/{id}/configs
    SSI->>OS: GET /api/objects/v1/solutions/{id}/diagnostics
    SSI->>OS: GET /api/objects/v1/solutions/{id}/logs
    OS-->>SSI: 各命名空间资源文件列表
    SSI->>SSI: 解析每个 JSON 并提取制品引用
    loop 对每个唯一的制品引用
        SSI->>ASI: decrementRefCount(artifactId)
        ASI->>OS: PUT /api/objects/v1/artifacts/{artifactId}_meta (更新 refCount)
        OS-->>ASI: 200 OK
    end
    SSI->>OS: DELETE /api/objects/v1/solutions/{id}
    OS-->>SSI: 204 No Content
    SSI-->>UI: 删除成功
    UI->>ASM: clear()
    UI->>RSM: remove(id)
    ASM->>ASM: notify listeners(null)
    UI->>UI: 重定向至解决方案选择器
```

### 6.4 更新解决方案（自动版本递增）

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant RSM as RecentSolutionsManager
    participant OS as ObjectStore

    FAE->>UI: 编辑名称、描述、标签或元数据
    UI->>SSI: update(id, patch)
    SSI->>OS: GET /api/objects/v1/solutions/{id}/meta
    OS-->>SSI: current SolutionMeta
    SSI->>SSI: 合并 patch
    SSI->>SSI: updatedAt = now
    SSI->>SSI: version = bumpPatchVersion(currentVersion)
    SSI->>OS: PUT /api/objects/v1/solutions/{id}/meta
    OS-->>SSI: 200 OK
    SSI-->>UI: Updated SolutionMeta
    UI->>RSM: recordAccess(id, updatedName)
```

### 6.5 克隆解决方案（原子性）

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant ASI as ArtifactServiceImpl
    participant OS as ObjectStore

    FAE->>UI: 选择源解决方案并输入新名称
    UI->>SSI: clone(sourceId, newName)
    SSI->>SSI: generateId(newName) -> newId
    SSI->>OS: GET /api/objects/v1/solutions/{sourceId}/meta
    OS-->>SSI: Source SolutionMeta
    SSI->>OS: 在 v1/solutions/{newId}/ 下创建目录骨架
    SSI->>OS: 逐个子资源复制源数据到目标目录
    alt 任意步骤复制失败
        Note over SSI,OS: 简单原子性策略：不采用临时目录+重命名，失败时直接清理
        SSI->>OS: DELETE /api/objects/v1/solutions/{newId}（清理已创建内容）
        SSI-->>UI: 抛出克隆失败异常
    else 复制成功
        SSI->>SSI: 构建新 meta（重置 createdAt、updatedAt，version = "1.0.0"）
        SSI->>OS: PUT /api/objects/v1/solutions/{newId}/meta
        SSI->>SSI: collectAllArtifactReferences(newId)
        loop 对每个制品引用
            SSI->>ASI: incrementRefCount(artifactId)
        end
        SSI-->>UI: New SolutionMeta
    end
```

### 6.6 导出解决方案

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant OS as ObjectStore
    participant LD as LocalDisk

    FAE->>UI: 选择导出
    UI->>SSI: exportToArchive(id, destinationPath)
    SSI->>OS: GET /api/objects/v1/solutions/{id}/meta
    OS-->>SSI: SolutionMeta
    SSI->>OS: 递归 GET v1/solutions/{id}/ 下所有子资源
    OS-->>SSI: 资源流
    SSI->>SSI: 流式写入 ZIP（如 archiver / yazl）
    SSI->>SSI: 文件名 = "{id}-v{version}-{timestamp}.zip"
    SSI->>LD: 将 ZIP 流写入 destinationPath
    SSI-->>UI: 导出成功并返回文件路径
```

### 6.7 导入解决方案

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant SSI as SolutionServiceImpl
    participant ASI as ArtifactServiceImpl
    participant OS as ObjectStore

    FAE->>UI: 选择 ZIP 文件
    UI->>SSI: importFromArchive(zipPath, conflictResolution)
    SSI->>SSI: 预检查 ZIP 结构
    alt 结构非法（无有效解决方案目录或缺失 meta.json）
        SSI-->>UI: 抛出 IMPORT_INVALID_ARCHIVE
    else 结构合法
        SSI->>SSI: 从归档中提取目标 ID
        alt ID 已存在
            alt conflictResolution == "cancel"
                SSI-->>UI: 抛出 IMPORT_ID_COLLISION
            else conflictResolution == "overwrite"
                SSI->>SSI: remove(existingId)（含 refCount 清理）
            else conflictResolution == "rename"
                SSI->>SSI: 生成新的自动 ID
            end
        end
        SSI->>OS: 解压并将所有资源 PUT 到 v1/solutions/{resolvedId}/
        SSI->>SSI: 校验制品引用有效性
        loop 对每个有效引用
            SSI->>ASI: incrementRefCount(artifactId)
        end
        SSI-->>UI: Imported SolutionMeta
    end
```

### 6.8 设置激活解决方案并更新最近使用列表

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant ASM as ActiveSolutionManager
    participant SSI as SolutionServiceImpl
    participant RSM as RecentSolutionsManager

    FAE->>UI: 选择解决方案并点击“切换/激活”
    UI->>ASM: setActiveId(newId)
    ASM->>SSI: get(newId)
    SSI-->>ASM: SolutionMeta
    ASM->>ASM: 清空旧缓存
    ASM->>ASM: 持久化 newId
    ASM->>ASM: 通知 listeners
    ASM-->>UI: onChange 回调触发
    UI->>RSM: recordAccess(newId, meta.name)
    RSM->>RSM: 去重、移到队首、截断至 10
    RSM->>RSM: 持久化并通知
    UI->>UI: 重载全部子功能视图
```

### 6.9 添加单台机器人

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant RA as RobotApiClient
    participant OS as ObjectStore API

    FAE->>UI: 输入 address (格式 <host>:<port>) 和 alias，点击添加
    UI->>RA: create(solutionId, { address, alias })
    RA->>RA: generateRobotId() -> robotId
    RA->>RA: parseAddressInput(address) -> { host, port, addressType }
    RA->>RA: createStoredRobotData(input, robotId) -> storedData
    RA->>OS: PUT /api/objects/v1/solutions/{solutionId}/robots/{robotId}
    OS-->>RA: { ok: true }
    RA-->>UI: StoredRobotData
    UI->>UI: enrichRobot(storedData) -> RobotDefinition
    UI->>UI: 刷新机器人列表
```

### 6.10 删除/批量删除机器人

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant RA as RobotApiClient
    participant OS as ObjectStore API

    FAE->>UI: 选择机器人（单台或批量），点击删除
    UI->>UI: 展示确认对话框
    FAE->>UI: 确认删除
    alt 单台删除
        UI->>RA: delete(solutionId, robotId)
        RA->>OS: DELETE /api/objects/v1/solutions/{solutionId}/robots/{robotId}
        OS-->>RA: { ok: true }
        RA-->>UI: void
    else 批量删除
        loop 对每个 robotId
            UI->>RA: delete(solutionId, robotId)
            RA->>OS: DELETE /api/objects/v1/solutions/{solutionId}/robots/{robotId}
            OS-->>RA: { ok: true }
        end
    end
    UI->>UI: 刷新机器人列表
```

### 6.11 查看/编辑机器人详情

```mermaid
sequenceDiagram
    participant FAE
    participant UI
    participant OS as ObjectStore API

    FAE->>UI: 点击机器人行
    UI->>OS: GET /api/objects/v1/solutions/{solutionId}/robots/{robotId}
    OS-->>UI: StoredRobotData
    UI->>UI: enrichRobot(storedData) -> RobotDefinition
    UI->>UI: 弹出详情模态框，分标签页展示

    alt FAE 编辑 alias 或 address 并保存
        FAE->>UI: 修改 alias / address (格式 <host>:<port>)
        UI->>UI: parseAddressInput(editedAddress) -> { host, port, addressType }
        UI->>OS: PUT /api/objects/v1/solutions/{solutionId}/robots/{robotId}
        OS-->>UI: { ok: true }
        UI->>UI: 刷新列表和详情展示
    end
```

---

## 7. 异常处理策略

| 错误码 | 触发条件 | 处理方式 |
|--------|---------|---------|
| `SOLUTION_NOT_FOUND` | 对不存在的 ID 执行读取/更新/删除 | 返回 404 等效值；UI 提示"解决方案 '{id}' 不存在。" |
| `SOLUTION_ALREADY_EXISTS` | 使用重复 ID 创建 | 任何存储写入前拒绝；UI 提示"ID 为 '{id}' 的解决方案已存在。" |
| `INVALID_SOLUTION_ID` | ID 违反安全名称正则 | 在验证层拒绝；UI 提示"解决方案 ID 包含非法字符。" |
| `NO_ACTIVE_SOLUTION` | 未设置激活上下文时调用子资源 API | 返回 400；UI 提示用户先选择或创建解决方案。 |
| `SOLUTION_CORRUPTED` | `meta.json` 缺失或不可读 | list 时纳入 `corruptedIds`，get 时抛错；UI 渲染损坏警告标记。 |
| `IMPORT_INVALID_ARCHIVE` | ZIP 不包含有效的解决方案结构 | 预检查阶段拒绝，不写入对象存储；提示"所选文件不是有效的解决方案归档。" |
| `IMPORT_ID_COLLISION` | 导入目标 ID 已存在且用户选择取消 | 中止导入；提示"因 ID 冲突，导入已取消。" |
| `DELETE_ACTIVE_SOLUTION` | 删除当前激活的解决方案 | 额外警告并需要确认；删除后调用 `ActiveSolutionManager.clear()` 并重定向。 |
| `ARTIFACT_NOT_FOUND` | 引用或操作不存在的制品 | 阻断创建引用的操作；提示"制品 '{artifactId}' 不存在。" |
| `ARTIFACT_REFERENCED` | 尝试删除 `refCount > 0` 的制品 | 拒绝删除并提示引用数。由 ArtifactService 处理。 |
| `ARTIFACT_DUPLICATE_CHECKSUM` | 上传的制品校验和与已有文件相同 | 返回已有 `ArtifactMeta`；UI 提示去重。由 ArtifactService 处理。 |
| `INVALID_ARTIFACT_ID` | 制品 ID 违反安全名称正则 | 存储操作前拒绝。由 ArtifactService 处理。 |
| `ROBOT_NOT_FOUND` | 对不存在的 robotId 执行读取/更新/删除 | 返回 404；UI 提示"机器人 '{robotId}' 不存在。" |
| `INVALID_ROBOT_ID` | 机器人 ID 违反安全名称正则 | 在验证层拒绝；UI 提示"机器人 ID 包含非法字符。" |
| `INVALID_ROBOT_ADDRESS` | 地址为空、格式不合法或 host 部分超过 256 字符 | 在验证层拒绝；UI 提示"Robot address format invalid. Expected <IP>:<port> or <mDNS>:<port>." |
| `ROBOT_ADDRESS_EXISTS` | 同一解决方案下已存在相同地址（host + port 组合） | 拒绝创建；UI 提示"该地址已存在于当前解决方案中。" |
| 对象存储无响应 | 网络/服务故障 | 指数退避重试 3 次；最终向用户提示网络错误。 |
| 删除过程部分子资源失败 | 递归删除时部分路径失败 | 记录详细错误日志；向用户报告未删除成功的路径列表。 |
| 克隆中途失败 | 复制过程中失败 | 删除已创建的目标目录，防止产生残缺解决方案。 |
| 引用计数负值 | 内部计算异常导致负值 | 钳制到 0，记录严重错误日志，触发后台审计。由 ArtifactService 处理。 |

---

## 8. 子资源归属契约

### 8.1 寻址规则

所有子资源 API 必须接受 `solutionId` 参数（显式传入或从当前激活解决方案隐式获取）。对象存储路径始终遵循：

```
v1/solutions/{solutionId}/{feature-namespace}/{resourceId}
```

### 8.2 功能命名空间注册表

| 功能 | 命名空间 | 存储格式 | 归属 |
|------|---------|---------|------|
| 机器人管理 | `robots` | `application/json` | 解决方案 |
| BSP / OS 升级包 | `upgrade-packages` | `application/json`（引用文件，指向全局制品） | 解决方案 |
| 地图下发 | `maps` | `application/json`（引用文件，指向全局制品） | 解决方案 |
| 程序配置 | `configs` | `application/json` | 解决方案 |
| 诊断会话 | `diagnostics` | `application/json` | 解决方案 |
| 操作日志 | `logs` | `application/json` | 解决方案 |
| 制品 | `artifacts` | 根据实际文件类型推断 | **全局**（不从属于任何解决方案） |

### 8.3 生命周期耦合

- **创建**：子资源只能在父解决方案存在时创建。全局制品独立创建，不依赖于任何解决方案。
- **读取**：子资源在当前激活解决方案的上下文中被读取。全局制品可在任意上下文中读取。
- **更新**：子资源更新**不会**修改父解决方案的 `updatedAt` 或版本号（除非子模块显式设计为触发更新）。全局制品元数据中的 `refCount` 由引用/解除引用操作自动维护。
- **删除**：删除子资源不会影响父解决方案。若子资源包含对全局制品的引用，删除时递减对应制品的 `refCount`。
- **级联**：删除父解决方案会递归删除该解决方案下的所有子资源（引用文件），并自动递减相关全局制品的 `refCount`，但**不会**删除全局制品本身。

---

## 9. UI 组件设计

### 9.1 解决方案选择器（着陆页）

- **布局**：未设置激活解决方案时展示的全页面网格或列表视图。
- **内容**：卡片或行展示 `name`、截断的 `description`、`updatedAt`、`tags`（Carbon `Tag`）及操作按钮（打开、导出、克隆、删除）。
- **空状态**：列表为空时提示创建或导入解决方案。
- **损坏标记**：`meta.json` 不可读的解决方案渲染警告指示器（如 Carbon `Tag` 红色主题 + 警告图标）。

### 9.2 全局标题栏 / 标题条

- **激活方案展示**：醒目显示当前激活解决方案的 `name`。
- **切换按钮**："切换解决方案"按钮打开选择器模态框或导航至着陆页。
- **最近使用下拉**：由 `RecentSolutionsManager` 驱动的快捷访问下拉菜单，最多展示 10 条。点击条目直接触发激活流程（FR-SOL-009）。

### 9.3 解决方案详情 / 编辑模态框

- **表单字段**：可编辑的 `name`、`description`、`tags`（多标签输入）、`metadata`（键值编辑器）。
- **只读字段**：`id`、`createdAt`、`version`。
- **版本展示**：显示当前 `version`，用户可理解每次保存会自动递增。

### 9.4 创建解决方案模态框

- **字段**：`name`（必填）、`description`、`tags`、`metadata`。
- **自动激活**：创建成功后自动设为当前激活解决方案（UI-SOL-005）。

### 9.5 删除确认

- **模态对话框**：警告破坏性操作，提示所有子资源将被永久删除。
- **激活方案处理**：若删除的是当前激活方案，额外显示警告；确认后清空激活上下文并重定向至选择器。

### 9.6 导出 / 克隆进度

- **进度指示器**：Carbon `ProgressBar` 或内联加载状态，显示"正在打包文件..."或"正在复制资源..."。
- **取消**：耗时操作提供取消按钮，中止 ZIP 流或复制队列并清理已产生的临时数据。

### 9.7 Robots Sub-Interface

- **Layout**: Main content area displays data table (Carbon `DataTable`) or grid view after clicking "Robots" in left sidebar.
- **Breadcrumb**: Navigation breadcrumb showing "Solutions > {Solution Name} > Robots".
- **Table columns**: `alias` (inline-editable), `address` (displayed as `<host>:<port>`, e.g. `192.168.1.101:22`), `model`, `robotSN`, `thingsId`, `megaCosmOSVersion`, action column (Shutdown, Reboot, View Details, Delete).
- **Grid view**: Card layout showing robot alias, address, model, SN, OS version, plus Shutdown / Reboot icon buttons at the bottom of each card.
- **Toolbar**: Search input (filter by alias/address/model/SN substring), "Add Robot" button, view mode toggle (grid/list). The page title area also provides "Download Template", "Import CSV" and "Export CSV"; export is disabled for an empty list. `Add Robot`, `Batch Delete`, `Sort`, and Grid/List buttons use Carbon `size="sm"` so their 32px height matches across the toolbar.
- **Batch selection**: Checkbox per row; "Batch Delete" danger `size="sm"` button appears in toolbar when items selected.
- **Notifications**: Success/error notifications auto-dismiss after 5 seconds.
- **Empty state**: Illustration and "Add your first robot" button.

### 9.8 Add Robot Modal

- **Single add form**: `address` input (format: `<IP>:<port>` or `<mDNS>:<port>`, port optional defaults to 22), `alias` input (pre-filled with auto-generated default like "Robot-1", "Robot-2").
- **No batch add tab**: Batch add has been removed from the Add Robot modal; users add robots one at a time there. Bulk creation is provided separately through the "Import Robots" CSV modal, whose invalid/duplicate rows are skipped without overwriting existing robots. See `documents/design/robot_csv_import_export_design.md`.
- **Confirm button**: "Add", closes modal and refreshes list on success.

### 9.9 Robot Detail Modal

- **Trigger**: Click table row or "Details" button.
- **Layout**: Carbon `Modal` (size="lg") with embedded `Tabs`.
- **Tabs**:
  - **Basic Info**: `alias` (editable), `address` (editable, format `<host>:<port>`, port optional defaults to 22), `model` (read-only), `robotSN` (read-only), `thingsId` (read-only), `vendorId` (read-only), `productId` (read-only), `mainboardSN` (read-only), `mainboardId` (read-only), `mainSOMSN` (read-only).
  - **Other Info**: `hardwareDeviceTree` as `DataTable` (columns: name, firmwareVersion, hardwareVersion, serialNumber, hardwareId, online).
  - **Software Versions**: `megaCosmOSVersion`, `movebaseVersion`, `ggrVersion`, `l4tVersion` as read-only form fields; MCU / actuator / sensor firmware versions as key-value lists.
  - **Hardware Versions**: `mainControlHardwareVersion`, MCU / actuator / sensor hardware versions as key-value lists.
- **Actions**: Bottom "Save" primary button (saves alias/address changes; address is parsed from `<host>:<port>` format into separate `address` and `port` fields), "Close" secondary button.

### 9.10 Task Registry（前端任务类型注册表）

- **位置**：`src/frontend/src/data/taskRegistry.ts`。
- **职责**：集中存储所有任务类型的结构化定义，包括 DAG、机器人选择模式、参数模板等。前端通过 `parseTaskRegistry()` 进行校验，通过 `getTaskTypeDefinition()` 查询。
- **Schema**：
  ```typescript
  interface TaskTypeDefinition {
    type: string;
    name: string;
    description: string;
    robotSelection: { mode: "single" | "multiple"; description?: string };
    dag: DagDefinition;
    expectedResults: string[];
    errorDag?: DagDefinition;
    params: Record<string, TaskParamDescriptor>;
    /** 启用后 Step 2 额外提供逐行手动输入 device id 的多行文本域（不发起 SSH 查询）。 */
    manualDeviceIdInput?: boolean;
  }
  ```
- **扩展性**：新增任务类型时，仅需在 `TASK_REGISTRY` 中追加记录，Create Task Modal 会自动渲染新的任务类型卡片、机器人选择界面和参数表单，无需修改组件代码。

### 9.11 Create Task Flow（创建任务模态框）

- **Step 1 — 选择任务类型**：
  - 从 Task Registry 读取全部任务类型，以卡片列表展示。
  - 每张卡片显示名称、描述、机器人选择模式标签（Single / Multiple）。
  - 提供搜索框，支持按名称子串过滤。
  - 用户单选一项后进入下一步。
- **Step 2 — 选择机器人**：
  - 根据已选任务类型的 `robotSelection.mode` 动态切换交互方式：
    - `multiple`：复选框列表，支持 "Select All"，至少选一个。
    - `single`：单选按钮列表，必须且只能选一个。
  - 提供搜索框，按 alias / address 过滤。
  - 若任务类型声明 `manualDeviceIdInput: true`（如 Collect BlackBox Logs），在机器人列表下方额外渲染 Carbon `TextArea`（界面标签 "Thing IDs"），逐行输入 Thing ID（按行去重、去空白）。内部仍使用现有 `manualDeviceIdInput` / `deviceId` 字段，后端接口不变；手动值与勾选机器人**可并存**，二者合计至少一个即可进入下一步。
- **Step 3 — 配置参数**：
  - 根据已选任务类型的 `params` 定义自动生成表单：
    - `artifact` → 内嵌 Artifact 列表（搜索 + 单选）。
    - `text` → Carbon `TextInput`。
    - `number` → Carbon `TextInput`（`type="number"`）。
    - `select` → Carbon `Select` + `SelectItem`（选项来自 `options`）。
  - 必填项标红星号，未填完禁止进入下一步。
- **Step 4 — 确认并创建**：
  - 展示摘要：任务类型、目标机器人（别名列表）、手动输入的 Thing IDs、参数值。
  - 点击 "Create" 后，前端遍历所选机器人以及手动输入的 device id，逐个调用 `POST /api/flows`：
    - 勾选机器人：`input` 含 `solutionId`、`robotIds:[robotId]`、`robotIp`、`robotPort`、`deviceId:""` 与参数。
    - 手动 device id：`input` 含 `solutionId`、`robotIds:[deviceId]`、`deviceId`、`robotIp:""`、`robotPort:22` 与参数；blackbox DAG 的 `fetch_info`（`GetBlackboxDeviceInfoTask`）直接使用该 device id，不发起 SSH 查询。
    - DAG 取自 Task Registry。

### 9.12 Robot Power Actions（关机 / 重启）

机器人电源操作有两条互不重叠的入口，二者共用同一个后端解析器 `RobotPowerTask`，因此执行的 SSH 命令完全一致：

**入口 A — 机器人界面按钮（即时动作，不产生任务记录）**

- 列表视图每行 Actions 列、网格视图每张卡片底部各渲染两个图标按钮：`Shutdown`（Carbon `Power` 图标）与 `Reboot`（Carbon `Restart` 图标），均使用 `Button` + `hasIconOnly` + `iconDescription` 渲染，`size="sm"`、`kind="ghost"`。
- 网格卡片整体点击仍打开详情弹窗，因此卡片内按钮容器需阻止事件冒泡（`stopPropagation`），避免误触详情。
- 点击按钮后先弹出确认对话框（Carbon `Modal`）：
  - Shutdown：标题 "Shutdown Robot"，`danger` 样式，正文提示机器人将断电并在重新上电前不可达。
  - Reboot：标题 "Reboot Robot"，正文提示机器人将重启并在重启期间暂时不可达。
  - 正文展示目标机器人的 `alias` 与 `formatAddressDisplay(address, port)`。
- 确认后调用 `sendRobotPowerAction(solutionId, robotId, action)` → `POST /api/solutions/:solutionId/robots/:robotId/power`。
- 点击确认后**立即关闭确认对话框**（不等待请求返回），请求在后台执行并通过 toast 异步反馈结果：成功显示 "Shutdown command sent" / "Reboot command sent"；由于后端忽略所有电源动作失败，正常情况下不会出现失败提示，仅在请求层面出错（如机器人记录不存在）时才显示不自动消失的错误提示。

**入口 B — Tasks 子界面的批量电源任务（产生任务记录）**

- Task Registry 中新增两个任务类型，`params: {}`、`robotSelection.mode = "multiple"`：

| type | name | DAG 节点 | resolver | powerAction | expectedResults |
|------|------|---------|----------|-------------|-----------------|
| `shutdown-robots` | Shutdown Robots | `shutdown` | `RobotPowerTask` | `{ value: "shutdown" }` | `["shutdown_done"]` |
| `reboot-robots` | Reboot Robots | `reboot` | `RobotPowerTask` | `{ value: "reboot" }` | `["reboot_done"]` |

- `powerAction` 以字面量（`{ value: ... }`）形式写入 DAG 参数，而非引用 input 变量，因此创建任务的 Step 3 参数步骤为空（直接进入确认步骤）。
- 每台选中的机器人创建一条独立 flow，任务记录可在 Tasks 子界面查看状态与结果。

### 9.13 Set Charging Thresholds

批量设置机器人充电阈值。与 `Shutdown Robots` / `Reboot Robots` 一样通过 Tasks 子界面的 Create Task 流程创建，但需要用户在 Step 3 填写四个阈值参数。

**入口与步骤**

- Task Registry 中新增任务类型：`type: "set-thresholds"`，`name: "Set Charging Thresholds"`，`robotSelection.mode = "multiple"`，`manualDeviceIdInput` 未启用，`expectedResults: ["thresholds_set"]`。
- Create Task 流程沿用通用的四步模态框（Type → Robots → Params → Confirm）：
  - **Step 1**：选择 "Set Charging Thresholds"。
  - **Step 2**：复选一台或多台机器人（可 Select All）。
  - **Step 3**：动态渲染四个 `number` 参数输入框（`#param-threshold1` ~ `#param-threshold4`），并附简短说明。
  - **Step 4**：确认摘要后点击 "Create"。

**参数表**

| 参数 | 类型 | 必填 | 取值 | 说明 |
|------|------|------|------|------|
| `threshold1` | `number` | 是 | 0~100 整数 | Threshold 1 — Request Charging（请求充电） |
| `threshold2` | `number` | 是 | 0~100 整数 | Threshold 2 — Battery Too Low（电量过低） |
| `threshold3` | `number` | 是 | 0~100 整数 | Threshold 3 — Charging Sufficient（充电充分） |
| `threshold4` | `number` | 是 | 0~100 整数 | Threshold 4 — Fully Charged（充满） |

**校验规则**

- 顺序约束（严格递增，任意两个阈值不得相等）：`threshold2 < threshold1 < threshold3 < threshold4`。
- 前端在 Params 步骤实时校验：参数缺失时提示 `Threshold N is required.`，非整数时提示 `Threshold N must be an integer.`，超范围时提示 `Threshold N must be between 0 and 100.`，顺序错误或存在相等值时提示 `Thresholds must satisfy T2 < T1 < T3 < T4 (no equal values).`。
- 错误文案通过 `data-testid="threshold-validation-error"` 呈现，并禁用 "Next"；全部合法后错误消失、"Next" 可用。
- 后端 `SetThresholdsTask` 在建立 SSH 连接前重复执行相同的整数/范围/顺序校验（详见 `backend_task_design.md` 第 52 节）。

**批量 fan-out（每机器人一条 flow）**

- 点击 "Create" 后，前端对每台选中的机器人各调用一次 `POST /api/flows`，`input` 中包含 `solutionId`、`robotIds:[robotId]`、`robotIp`、`robotPort`、`deviceId:""` 以及四个阈值参数（以字符串形式提交，后端解析为整数）。
- 因此选择 N 台机器人会生成 N 条独立 flow/任务记录，而不是一条 flow 承载多台机器人。
- DAG 为单节点 `setThresholds`，`resolver.name = "SetThresholdsTask"`，`results.done = "thresholds_set"`。

**请求路径**

- 复用现有 `POST /api/flows`，不新增 REST 接口；任务查询、暂停/继续/停止/删除等均复用现有 Tasks 接口。

**失败与回读语义**

- 执行的 SSH 命令是一条由 `&&` 串联的完整命令：
  `dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.SetThresholds int32:<t1> int32:<t2> int32:<t3> int32:<t4> && sleep 5 && dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.GetThresholds`
- 命令执行成功后，从输出中校验 `SetThresholds` 返回 `boolean true`，并解析 `GetThresholds` 回读的四个 `int32`；四值必须与期望值完全一致。
- 出现以下任一情况即视为失败，`SetThresholdsTask` 抛错、对应 flow 进入 `FAILED`：`SetThresholds` 返回 `boolean false`、缺少 `boolean true` 确认、回读值不一致、回读输出无法解析出四个 `int32`。
- 成功时在 `SshCommandTask` 结果基础上追加 `thresholds`（回读的四个值）与 `verified: true`。

**与后端 resolver 的契约**

- Resolver 名称为 `SetThresholdsTask`，继承 `SshCommandTask`；`sudo` 强制为 `false`，`retryCount = 1`，`commandTimeout` 默认 `20000` ms（需容纳 `sleep 5` 与两次 D-Bus 往返）。
- DAG 参数映射：`robotIp`、`robotPort`、`threshold1`~`threshold4` 直接引用 input 变量；`provides: ["thresholds_set"]`。
- Mock 变体 `MockSetThresholdsTask` 校验参数、记录日志、`sleep 1s`，直接返回成功并带 `verified: true`，供无机器人环境下的 E2E 与 flow 测试使用。

### 9.14 Configure Robot Network（配置机器人网络）

批量配置 Linux 机器人连接到指定 Wi-Fi 网络，并在连接成功后回显机器人新的 IPv4 地址。沿用通用的 Create Task 四步模态框，后端通过 `nmcli` 执行，结果仅展示 IP、不改写方案中的机器人地址。

**入口与步骤**

- Task Registry 中新增任务类型：`type: "configure-robot-network"`，`name: "Configure Robot Network"`，`robotSelection.mode = "multiple"`，`manualDeviceIdInput` 未启用，`expectedResults: ["network_configured", "wifi_ip"]`。
- **Step 1**：选择 "Configure Robot Network"。
- **Step 2**：复选一台或多台目标机器人（可 Select All）。
- **Step 3**：动态渲染参数。先选择 SSID 加密类型，再输入 SSID，并根据类型显示用户名/密码输入框。
- **Step 4**：确认摘要（密码显示为 `••••••••`）后点击 "Create"。

**参数表**

| 参数 | 类型 | 必填 | 取值/显示条件 | 说明 |
|------|------|------|----------------|------|
| `securityType` | `select` | 是 | `wpa-psk` / `wpa3-sae` / `wpa-eap` / `open` | SSID 加密类型；选项以对象形式提供 label/value |
| `ssid` | `text` | 是 | 非空 | 目标 Wi-Fi SSID |
| `username` | `text` | 条件必填 | 仅 `wpa-eap` 时显示并必填 | 802.1X 身份标识 |
| `password` | `password` | 条件必填 | `wpa-psk` / `wpa3-sae` / `wpa-eap` 时显示并必填 | Wi-Fi/802.1X 密码，输入框掩码 |

**条件显示与校验**

- `TaskParamDescriptor` 新增 `visibleWhen?: { param: string; values: string[] }`，前端根据其它参数值判断字段是否可见；`options` 支持 `{ label, value }` 对象；新增 `password` 参数类型（Carbon `TextInput type="password"`）。
- Params 步骤实时计算可见字段：仅对可见且 `required` 的参数做必填校验，任一可见必填项为空时禁用 "Next"。
- 切换 `securityType` 时清空其所有依赖字段（`username`、`password`）的值，避免旧凭据跨类型复用；提交时所有参数字段均存在（隐藏字段为空字符串），满足 DAG `requires` 变量要求。
- 确认摘要跳过不可见字段，并将 `password` 值掩码为 `••••••••`。

**批量 fan-out 与 DAG**

- 点击 "Create" 后，前端对每台选中的机器人各调用一次 `POST /api/flows`，`input` 中包含 `solutionId`、`robotIds:[robotId]`、`robotIp`、`robotPort`、`deviceId:""` 以及 `securityType`、`ssid`、`username`、`password`。
- 选择 N 台机器人会生成 N 条独立 flow/任务记录。
- 单节点 `configureNetwork` DAG：`requires: ["robotIp","robotPort","securityType","ssid","username","password"]`，`resolver.name = "ConfigureRobotNetworkTask"`，`resolver.results = { done: "network_configured", wifiIp: "wifi_ip" }`，`provides: ["network_configured","wifi_ip"]`。

**请求路径**

- 复用现有 `POST /api/flows`，不新增 REST 接口。

**执行与结果语义**

- 后端先把参数规范化与校验，再生成远程 shell 脚本，base64 编码后通过单条 SSH 命令以 sudo 执行，避免密码等特殊字符破坏命令结构。
- 脚本自动探测 Wi-Fi 网卡（`nmcli -t -f DEVICE,TYPE device` 中 `TYPE=wifi` 的首个设备），开启 radio 后执行 `nmcli device wifi rescan ifname "$IFACE"`（忽略扫描限频错误并等待 2 秒）重新扫描当前 Wi-Fi，删除同名旧配置 `robotops-wifi`，按加密类型创建配置（PSK：`wifi-sec.key-mgmt wpa-psk`；SAE：`sae`；PEAP：`wpa-eap` + `802-1x.eap peap` + `identity` + `password` + `phase1/2` 默认 MSCHAPv2；Open：不设置安全属性），随后执行 `nmcli -w 60 connection up robotops-wifi`；连接成功后校验该网卡当前激活连接（`nmcli -g GENERAL.CONNECTION device show "$IFACE"`）必须为 `robotops-wifi`，且其配置的 SSID（`nmcli -g 802-11-wireless.ssid connection show "$ACTIVE_CONNECTION"`，反转义后）必须与任务 `ssid` 完全一致，否则报错退出；校验通过后轮询读取该网卡的全局 IPv4 地址，最终输出 `ROBOTOPS_WIFI_IFACE=<iface>` 与 `ROBOTOPS_WIFI_IP=<ip>`。
- `onExec` 解析输出并返回 `{ ...baseResult, wifiIp, wifiInterface, ssid, securityType }`；缺少 IP 标记、命令失败或参数非法均抛错，flow 进入 `FAILED`。
- 密码不写入应用日志：SSH 失败日志中的命令通过可重写脱敏钩子隐藏，任务结果也不包含密码/用户名。
- 任务成功后，Tasks 列表 Result 列通过 `wifiIp` 字段展示可复制的新 IP（蓝色下划线，点击复制并弹出 toast），任务详情中 `wifiIp` 也提供 Copy 按钮；不修改机器人存储地址。
- Mock 变体 `MockConfigureRobotNetworkTask` 校验参数、记录脱敏日志、`sleep 1s`，返回固定 `wifiIp: "192.168.1.50"`、`wifiInterface: "wlan0"`，供 E2E 与 flow 测试使用。

---

## 10. 非功能需求与性能设计

| 需求 | 设计方法 |
|------|---------|
| NF-SOL-001：列举 1000 个解决方案 < 2 秒 | 在内存中缓存解决方案元数据列表并设置短 TTL；增删改时增量更新；并行批量读取 `meta.json`（如每次 20 个），避免连接池耗尽。 |
| NF-SOL-002：1 GB 归档流式导出 | 使用流式 ZIP 库（如 `archiver` 或 `yazl`），将对象存储的读取流直接管道接入归档写入流；禁止将整个归档加载到内存。 |
| NF-SOL-003：对象存储临时不可用 | 所有对象存储 HTTP 调用包裹在具备自动重试的弹性客户端中：最多 3 次，指数退避（基数 200 ms，上限 5 秒）。重试耗尽后向用户提示网络错误。 |
| NF-SOL-004：长时间 I/O 操作可取消 | `exportToArchive`、`importFromArchive`、`clone` 均接受 `AbortSignal`。取消时关闭流，并对已部分写入的目标资源执行补偿性 DELETE。 |
| NF-ROB-001：机器人列表加载 < 1 秒 | 对象存储 `list` 操作直接读取 `robots` 目录；并行读取每个机器人定义 JSON；前端使用 React 状态管理避免不必要的重渲染。 |
| NF-ROB-002：别名内联编辑 < 300 ms | 前端直接调用 `PUT` API 更新单字段；使用乐观更新策略，先更新本地状态再同步服务器响应。 |
| NF-ROB-003：批量添加实时反馈 | 后端 `createBatch` 逐条处理并流式返回进度（或使用 Server-Sent Events）；前端展示进度条和成功/失败计数。 |

### 10.1 版本号递增逻辑

`bumpPatchVersion` 辅助函数解析语义化版本字符串 `MAJOR.MINOR.PATCH`，仅递增 `PATCH` 位：

```typescript
function bumpPatchVersion(version: string): string {
  const [major, minor, patch] = version.split(".").map(Number);
  return `${major}.${minor}.${patch + 1}`;
}
```

未来可能支持通过显式用户操作触发 minor/major 递增；当前所有解决方案元数据更新均触发 patch 级自动递增。

### 10.2 导入预检查

在往对象存储写入任何数据之前，导入流程执行轻量级 ZIP 预检查：

1. 打开 ZIP 并读取中央目录（不进行完整解压）。
2. 验证顶层存在且仅存在一个匹配解决方案 ID 正则的目录，或预期路径下存在 `meta.json`。
3. 解析 `meta.json` 以确认其符合 SolutionMeta Schema。
4. 仅当校验通过后，才开始解压并写入对象存储。

### 10.3 Robot Info Cache Strategy

机器人动态信息获取与缓存策略：

- 后端通过 SSH 协议连接机器人，执行预定义命令获取 `RobotBasicInfo`（model、robotSn、thingsId 等）。
- 获取结果存入 mem_store 缓存，key 格式为 `robot:{solutionId}/{robotId}`，缓存值格式为 `{ info: RobotBasicInfo, fetchedAt: string }`。
- 每个缓存条目配置 TTL=5 分钟、cron 刷新间隔=3 分钟。mem_store 自动按 cron 间隔执行 DAG（SSH 连接 + 命令执行）刷新缓存。
- 缓存 miss 时（首次访问或 TTL 过期后首次读取），mem_store 自动触发 DAG 刷新，异步回填缓存。
- 前端在机器人列表挂载时立即查询，此后每 30 秒查询。若首次查询失败，后续成功时清除错误并初始化 SSE 订阅；旧解决方案的迟到响应不应用到当前列表。
- 缓存更新时，mem_store 通过共享 `SseManager` 向所有连接的前端广播 `memstore/entry-updated` 事件，payload 包含 `{ key, value, properties }`，统一封装在 `ServerEvent` 信封中。
- 前端首次加载通过 `GET /api/solutions/:solutionId/robots/info` 获取全量数据，之后通过统一端点 `GET /api/sse` 接收 `memstore/entry-current`（连接时初始推送）、`memstore/entry-updated`（更新）、`memstore/entry-deleted`（删除）事件，按 key 过滤需要关心的机器人。
- 当后端 SSH 获取失败或缓存尚未就绪时，前端使用 `generateMockRobotInfo()` 生成兜底数据。`enrichRobotFromBackend` 函数优先使用后端返回的 basicInfo，缺失字段用 mock 数据补充。
- 创建机器人时，`RobotService.create()` 自动在 mem_store 中创建对应的缓存条目并启动定时刷新。
- 删除机器人时，`RobotService.remove()` 同步删除 mem_store 中的缓存条目。
- 更新机器人地址时，旧的 mem_store 条目被删除，以新地址创建新条目。
- 删除或关闭解决方案时，通过 `SolutionService` 的生命周期回调通知 `RobotService.removeSolutionCache()`，使用 `deleteByPrefix("robot:{solutionId}/")` 批量清理该解决方案下所有机器人的缓存条目。
- 服务重启后 mem_store 为空，首次访问自动触发 DAG 回填，无需手动恢复。
- 仅 `alias`、`address` 和 `port` 可编辑/持久化，所有动态字段只读。
- `address` 输入格式为 `<host>:<port>`（port 可选，默认 22），系统解析后分别存储 `address`（host）和 `port`。

---

## 11. 已确定的设计决策

| Design Item | Decision | Notes |
|--------|------|------|
| 1. ZIP streaming | `archiver` | Backend object store routes use Node.js streaming ZIP library to pipe object store read streams directly to local disk write streams. |
| 2. Object Store HTTP API | Generic RESTful API at `/api/objects/` | Backend provides generic CRUD (GET/PUT/DELETE/LIST) plus specialized clone/export/import routes for backward compatibility. |
| 3. Solution/Robot Backend Services | Dedicated `SolutionService` and `RobotService` | Backend provides specialized services that internally call `ObjectStore` for persistence. Business logic (ID generation, validation, address parsing, dedup) runs on the backend. |
| 4. Solution/Robot HTTP API | Dedicated RESTful APIs at `/api/solutions/...` and `/api/solutions/:solutionId/robots/...` | Frontend uses these dedicated APIs instead of the generic object store API for solution and robot operations. |
| 5. In-memory state management | `SolutionService.openedSolutions` Map + `RobotService.solutionRobots` Map + mem_store | Backend maintains opened solutions and per-solution robot caches in memory. Robot dynamic info is cached in mem_store with TTL=5min and cron refresh=3min. First access loads from object store / triggers DAG refresh; subsequent reads hit cache. Create/update/delete operations sync cache. |
| 6. Clone atomicity | Simple implementation (cleanup on failure) | Delete target directory on failure; no temporary directory + rename mechanism. |
| 7. Local settings persistence | `localStorage` | Active solution ID, recent solutions list, and UI preferences are persisted in browser `localStorage`. |
| 8. Artifact ref count atomicity | Simple implementation (optimistic lock) | ETag-based read-modify-write with up to 5 retries; no distributed locks or transactions. Managed by backend ArtifactService. |
| 9. Checksum algorithm | SHA-256 | Used for artifact deduplication and integrity verification. |
| 10. Robot info acquisition | Backend SSH + mem_store cache + SSE | Robot dynamic info (model, SN, etc.) is fetched via SSH by the backend and cached in mem_store. The frontend subscribes through a single shared SSE connection (`GET /api/sse`) and filters events by memstore key; connection count stays 1 regardless of robot count. Mock data (`generateMockRobotInfo`) serves as fallback when SSH fails or cache is not yet ready. |
| 11. Robot editability | Only `alias`, `address` and `port` | Only alias, address (host part) and port are user-editable and persisted. Users input address in `<host>:<port>` format; the system parses and stores host and port separately. All other fields are dynamically fetched and read-only. |
| 12. Solution/Robot business logic | Backend services | Business logic (validation, ID generation, address parsing, dedup, version bumping) runs in backend `SolutionService` and `RobotService`. Frontend API clients are thin wrappers. |
| 13. Mem_store key format | `robot:{solutionId}/{robotId}` | Namespace prefix `robot:` avoids collision with other resource types. `/` separator expresses hierarchy. Supports `deleteByPrefix("robot:{solutionId}/")` for solution-level cleanup. |
| 14. Mem_store REST API key passing | Query parameter (`?key=...`) | Since keys contain `/`, they cannot be used as URL path segments. Mem_store REST endpoints accept key via query parameter; the unified SSE endpoint `GET /api/sse` takes no key and broadcasts all events for the frontend to filter by key. |
| 15. Solution lifecycle cache cleanup | Callback pattern | `SolutionService.onSolutionRemove()` and `SolutionService.onSolutionClose()` callbacks notify `RobotService.removeSolutionCache()` to clean up mem_store entries via `deleteByPrefix()`. |
