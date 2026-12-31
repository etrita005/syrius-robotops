# robot_visualization 软件设计文档

## 1. 设计概述

本设计将参考工程 `robot_visualization_tool` 的前端能力并入 RobotOps 现有 React 应用，并新增一个后端可视化会话服务。前端负责当前机器人上下文、页面状态、WebSocket 订阅和渲染；后端只在 SSH 端口不是 `22` 时建立并管理本地 SSH 转发。

核心决策如下：

1. **设置后端 `SshTunnelManager`**：SSH 连接、本地监听端口和活动 TCP 连接都是后端资源，不能由 React 组件可靠持有。管理器负责并发隔离、幂等关闭、租约回收和后端退出清理。
2. **使用现有 `ssh2`，不启动系统 `ssh` 子进程**：避免依赖 sshpass、交互式密码输入和本机 SSH 配置，同时复用项目已有认证参数。转发行为与用户给出的 OpenSSH 命令等价。
3. **显式关闭与心跳租约并存**：正常离开页面用 `fetch(..., { keepalive: true })` 或 `navigator.sendBeacon()` 立即通知后端；心跳超时用于浏览器崩溃、进程被杀或关闭通知丢失的兜底。
4. **页面会话与 WebSocket 连接分离**：Disconnect 仅关闭页面 WebSocket，已受理的[导航控制](robot_navigation_design.md)任务在后端继续。隧道心跳继续，Connect 可复用隧道。导航使用独立的定位、控制与停止通道，页面租约仅回收可视化隧道。直连和隧道均登记可视化页面，离页均发 close-page。普通模式启动导航时，后端另建只订阅 slam_pose 的监视连接，核对实际定位图，运动指令经独立 VRS 通道下发。
5. **本地端口优先 10081、冲突时动态分配**：保留示例命令的默认行为，同时避免多页面或本机已有服务造成冲突。
6. **导航任务设计**　重试与到点动作由后端串行执行。共享对象库、点位关联和 VRS 暂存协议见[载具与设施设计](navigation_vrs_and_carriers.md)。监视连接仅用于接收定位与轮廓等数据。

## 2. 总体架构

```text
RobotOps Frontend
  RobotsView
    ├─ Diagnostics icon ───────────────> Existing diagnostics modal
    └─ robot_visualization icon ───────> RobotVisualizationPage
                                             ├─ Current robot context
                                             ├─ Visualization session API
                                             ├─ Reference WebSocket manager
                                             └─ Map / layers / sensors / topics
                                                     │
                                      DIRECT         │         SSH_TUNNEL
                        SSH port 22 ┌────────────────┴────────────────┐ SSH port != 22
                                    │                                 │
                                    ▼                                 ▼
                         ws://robot:10081               ws://127.0.0.1:<localPort>
                                                                          │
                                                               RobotOps Backend
                                                               VisualizationRoutes
                                                               VisualizationService
                                                               SshTunnelManager
                                                                 ├─ node:net server
                                                                 └─ ssh2 forwardOut
                                                                          │
                                                                          ▼
                                                               SSH robot.address:robot.port
                                                               remote 127.0.0.1:10081
```

浏览器与 RobotOps 后端必须位于同一工作站。隧道监听地址只能是 `127.0.0.1`，不得暴露给其他主机。

## 3. 前端集成设计

### 3.1 页面导航与上下文

- `src/frontend/src/App.tsx` 保存 `{ solutionId, robotId }`。仅在当前 Solution 与目标归属匹配时按需加载 `RobotVisualizationPage`，否则渲染现有 Robots/Tasks。`robot_visualization` 不新增路由框架、可收藏 URL 或顶层导航项。
- `RobotsView` 通过 `onOpenVisualization(robotId)` 把当前机器人交给 App；Solution 由 App 已有的 `activeId` 提供。网格与列表共用一个打开函数，并对点击事件调用 `stopPropagation()`。
- Diagnostics 按钮改为 Carbon 图标按钮，保留现有 `setDiagnosticsTarget(...)` 行为。robot_visualization 使用与诊断不同的可视化图标，二者均设置 `hasIconOnly`、`iconDescription`、tooltip 和英文可访问名称。
- `useRobotVisualizationRobot(solutionId, robotId)` 先订阅当前机器人的 `robot:<solutionId>/<robotId>` 共享 SSE key，再调用 `fetchRobotInfo()`。SSE 恢复时重新读取机器人记录，并每 30 秒刷新，防止漏收删除或地址变更事件。
- SSE 补齐 `thingsId` 时只更新页面标题/机器人信息，不重建会话；收到 deleted 或初始 fetch 返回不存在时将上下文标为无效并执行页面清理。地址/SSH 端口变更会删除旧 MemStore key，同样必须使旧会话失效；仅 alias 或 ThingId 信息变化不得强制重建隧道。页面会话创建前必须完成当前机器人有效性校验。
- `online` 只表示是否已有 basicInfo，不是 SSH 或 10081 可达性的硬前置条件。缺少 basicInfo/ThingId 时仍可按存储的 address/port 尝试连接，由实际 SSH/WebSocket 结果决定成功或错误。
- 返回、侧栏导航、顶部导航、Recent Solution 或在工作区直接切换/关闭 Solution 时清空旧目标。即使两个 Solution 拥有相同的 `robotId`，也不会自动在新 Solution 中建立连接。
- 返回操作恢复同一 Solution 的 Robots 页面。应用内状态切换和浏览器刷新均通过组件卸载执行第 6.4 节清理；刷新后不恢复机器人或页面会话，避免形成另一套机器人记忆。

### 3.2 参考代码迁移边界

将参考工程的协议、解码、连接管理、状态存储、Three.js 渲染和面板组件迁移到前端模块目录，而不是保留一个嵌套 npm 工程或通过 iframe 嵌入独立构建产物。

```text
src/frontend/src/components/robots/robot-visualization/
├── RobotVisualizationPage.tsx       # RobotOps 页面适配与生命周期
├── components/                      # Connection、StageHeader、MainView 外围面板、ImagePanel、Sheet
├── hooks/                           # 连接状态、图层配置、媒体查询、统计
├── protocol/                        # subscribe / unsubscribe / publish 解码
├── dds/decoders/                    # 地图、点云、路径、传感器等解码
├── render/                          # Three.js SceneController 与图层
├── state/                           # ConnectionManager、LatestDataStore、StatsStore、LayerConfigManager
├── styles/                          # 命名空间化的可视化样式
└── config/、types/、utils/           # 静态 Topic 契约、资源上限和类型
```

具体文件可按参考工程现有边界迁移，避免把全部功能写入单个组件。所需 npm 依赖合并到 `src/frontend/package.json` / npm workspace，禁止全局安装。主要新增运行时依赖为参考工程已经使用的 `three`、`fflate` 及相应类型；Carbon 样式不得重复全量导入。

不得迁入参考工程的独立 `index.html`、`src/main.tsx`、独立 Vite 配置、`vite-plugin-singlefile`、`build:html`、`dist-html` 或 `VITE_ROBOT_WS_URL`。运行时机器人地址只来自 RobotOps 当前机器人和会话 API。

参考工具的 `connectionManager`、`latestDataStore`、`statsStore` 保留类与模块单例结构，但 RobotOps SPA 同一时刻只挂载一个可视化页面，由 `RobotVisualizationPage` 生命周期将该实例作为独占页面会话管理：挂载/切换机器人时 disconnect、清空 LatestDataStore、reset StatsStore 并由当前图层配置替换 desired topics；卸载时断开 socket、清除重连和定时器、重置数据。独立浏览器标签页拥有各自独立的 JS 模块实例，后端再用唯一 sessionId 和 pageInstanceId 隔离。SceneController 仍由 MainView 创建和销毁。该实现避免在单页应用内额外引入 context 注入层；若未来同一 SPA 需要同时嵌入多个可视化实例，则需将以上管理器提升为 provider 级实例。

图层配置可以按浏览器全局保存并合并新增图层默认值，但不得包含机器人身份。主题只消费 RobotOps 现有主题，不迁移参考工具独立 AppHeader、主题切换器或 `robot_visualization_theme_v1` 状态。机器人诊断与可视化不共享 WebSocket 或订阅管理器；它们是不同的只读会话，离开各自页面/浮窗分别清理，不宣称整个 Studio 对同一机器人只有一条连接。

`styles/app.scss` 作用域限定于 `.robot-visualization-page`，随页面分块加载。布局使用 RobotOps 工作区可用高度；桌面保留三栏，窄屏将工作区侧栏移至顶部，并通过 Sheet 提供连接区、图层和 Inspector。

### 3.3 删除 Saved Robots

- 删除 Saved Robots 列表、选择器、保存、删除、切换及相关事件处理。
- 删除 `robot_visualization_profiles_v1`、`robot_visualization_active_profile_v1`、`defaultProfiles()`、`window.location.hostname` 推断、`VITE_ROBOT_WS_URL` 和 active profile 逻辑。迁移后的初始化仅清除这两个旧 profile key，不据此恢复页面。
- `robot_visualization_layers_v2` 保留通用图层偏好；每次进入页面均创建独立 `LayerConfigManager`。`Realtime Map`、`Global CSpace`、`Local CSpace` 默认关闭，需用户手动开启；从 `v1` 迁移时一次性重置这三项可见性并保留颜色、透明度、点大小等其他偏好。三路 Images 每次进入均初始关闭。主题使用 RobotOps 全局状态。
- 每次进入页面都使用当前 `solutionId + robotId`；IP、SSH 端口、WebSocket 端口和 ThingId 均来自 RobotOps 当前机器人数据或准备会话响应。

### 3.4 连接区与标题

标题格式：

```text
robot_visualization · <alias> · <address> · SSH: <robot.port> · WS: 10081[ · ThingId: <thingsId>]
```

连接区包含：

- 只读 `Robot IP Address` 和 `WebSocket Port`。
- `Transport`: `Direct` 或 `SSH tunnel`。
- `WebSocket status`: 原连接管理器状态及英文错误说明。
- `Tunnel status`: Direct 显示 `Not required`；SSH 隧道额外显示 STARTING/READY/FAILED/CLOSED 和实际 `Local endpoint`，Direct 只显示 Direct endpoint。
- `Connect` / `Disconnect` 按钮；准备中和连接中禁用重复操作。
- 不显示 SSH 用户名、密码、Saved Robots 或任何保存当前机器人的入口。

## 4. 后端 API 设计

### 4.1 路由归属

新增独立 Hono 路由模块，与现有 `createRobotRoutes` 使用同一个 mount prefix 并在 static routes 前注册：

```typescript
app.route(
  "/api/solutions/:solutionId/robots",
  createRobotVisualizationRoutes(robotVisualizationService, (c) => getConnInfo(c).remote.address)
);
```

路由模块内部以 `/:robotId/visualization/session...` 定义下列端点；`RobotVisualizationService` 调用现有 `RobotService.getRobotInfo(solutionId, robotId)` 完成 Solution/robot 校验，并读取当前 MemStore 中已有的 ThingId。该方法在缓存为空时触发现有后台刷新，SSE 后续补齐 ThingId，无需在会话创建路由中执行同步 SSH 信息查询。

```text
POST   /api/solutions/:solutionId/robots/:robotId/visualization/session
POST   /api/solutions/:solutionId/robots/:robotId/visualization/session/:sessionId/heartbeat
POST   /api/solutions/:solutionId/robots/:robotId/visualization/session/close-page
```

- `POST .../session`：验证机器人和 Solution 归属；端口 22 返回直接连接信息，其他端口创建 READY 隧道后返回。
- `heartbeat`：校验 `{solutionId, robotId, sessionId, pageInstanceId}` 与机器人当前地址和 SSH 端口，通过后续租。
- `POST .../close-page`：根据请求体中的 `pageInstanceId` 关闭隧道，即使创建请求还在处理、前端尚未拿到 `sessionId`；可用 `fetch` keepalive 或 `sendBeacon`，幂等返回 `204`。
- HTTP 请求必须来自工作站回环地址；浏览器请求只允许同源。该接口不启用通配 CORS；会话 ID 从访问日志中脱敏，不把页面标识写入 URL、日志或浏览器持久化存储。
- 所有路由沿用项目 `{ error: "ERROR_CODE", message: "English message" }` 错误 JSON 和 `AppError` 状态码。现有 `src/frontend/src/api/client.ts` 目前优先把 `error` code 当作 Error.message；本模块 API 封装应同时保留 code 和可展示的 message，可扩展共享 client 的 typed error，而不是让 UI 只显示 `NOT_FOUND` 或复制一套不兼容错误协议。
- 三个 POST 均读取 JSON `{ pageInstanceId }`；Beacon 发送相同 JSON 内容的 `text/plain`，发送失败时回退到同源 keepalive 请求。

### 4.2 创建会话请求与响应

请求体：

```typescript
interface CreateVisualizationSessionRequest {
  pageInstanceId: string; // Random UUID for the current connection attempt
}
```

当机器人地址或 SSH 端口变更、机器人删除后，后端按 solutionId、robotId 关闭该机器人的所有监视隧道，包括建图隧道。正在建立的隧道必须在返回连接信息前再次核对登记端点、页面及隧道状态。其他机器人的会话、仅修改别名的会话均不受影响。

`pageInstanceId` 同时标识创建尝试和会话所有权。重复创建只复用同一机器人和端点的未过期 STARTING/READY 会话；复用于其他机器人或端点返回 409。失败后重新准备使用新 UUID。后端以有界、90 秒 TTL 的内存记录保留提前到达的关闭通知，防止迟到的创建请求开启隧道。

成功响应：

```typescript
interface VisualizationSessionResponse {
  sessionId: string | null; // Null for DIRECT
  transport: "DIRECT" | "SSH_TUNNEL";
  robot: {
    id: string;
    alias: string;
    address: string;
    sshPort: number;
    thingsId: string | null;
    webSocketPort: 10081;
  };
  webSocketUrl: string;
  tunnel: null | {
    state: "READY";
    localHost: "127.0.0.1";
    localPort: number;
    remoteHost: "127.0.0.1";
    remotePort: 10081;
    heartbeatIntervalMs: number;
    leaseTimeoutMs: number;
  };
}
```

直接连接示例：

```json
{
  "sessionId": null,
  "transport": "DIRECT",
  "robot": {
    "id": "robot-001",
    "alias": "AGV-01",
    "address": "192.168.1.101",
    "sshPort": 22,
    "thingsId": "M000000000001",
    "webSocketPort": 10081
  },
  "webSocketUrl": "ws://192.168.1.101:10081",
  "tunnel": null
}
```

隧道连接示例：

```json
{
  "sessionId": "5f7e45a1-32f4-4c20-a1c5-c2fd9912fc80",
  "transport": "SSH_TUNNEL",
  "robot": {
    "id": "robot-002",
    "alias": "AGV-02",
    "address": "192.168.1.102",
    "sshPort": 10053,
    "thingsId": null,
    "webSocketPort": 10081
  },
  "webSocketUrl": "ws://127.0.0.1:10081",
  "tunnel": {
    "state": "READY",
    "localHost": "127.0.0.1",
    "localPort": 10081,
    "remoteHost": "127.0.0.1",
    "remotePort": 10081,
    "heartbeatIntervalMs": 10000,
    "leaseTimeoutMs": 90000
  }
}
```

响应不得包含 SSH 用户名或密码。`webSocketUrl` 由后端生成，前端不得自行假定本地端口一定为 10081。

### 4.3 心跳与关闭

心跳响应：

```typescript
interface VisualizationHeartbeatResponse {
  state: "READY" | "FAILED" | "CLOSED";
  leaseExpiresAt: string | null;
  error: string | null;
}
```

- 默认心跳间隔 `10000 ms`、租约 `90000 ms`。STARTING 即登记租约，READY 时刷新；后端按租约截止时间回收。即使清理回调尚未执行，迟到心跳也不能续活过期会话。
- 初次连接及每次自动/手动重连前校验会话，WebSocket 握手后、发出任何订阅前再验证一次。即使手动断开，页面仍周期发送心跳；从后台恢复可见时补发。
- 心跳收到 `FAILED`、`CLOSED` 或 404 时，前端关闭对应 WebSocket 并进入可重试错误状态；404 统一表示会话未知、已关闭或已过期。
- 主动关闭和租约清理共用后端幂等 `closeSession()`，重复通知不会影响其他会话。

### 4.4 错误码与 HTTP 状态

当前 `AppError.statusCode` 联合类型只支持 400/401/403/404/409/500。实现本设计时扩展为同时支持 502、504，并增加下列具体错误类；不得假定现有 AppError 已能直接返回这些状态。

| 场景 | error code | HTTP |
| --- | --- | --- |
| pageInstanceId 非法 | `INVALID_VISUALIZATION_PAGE_INSTANCE` | 400 |
| 非本地连接或浏览器 Origin 不匹配 | `VISUALIZATION_LOCAL_ORIGIN_REQUIRED` | 403 |
| pageInstanceId 与机器人/现有会话冲突 | `VISUALIZATION_SESSION_CONFLICT` | 409 |
| heartbeat 的 sessionId 未知、已关闭或已过期 | `VISUALIZATION_SESSION_NOT_FOUND` | 404 |
| SSH 认证或连接准备失败 | `VISUALIZATION_SSH_FAILED` | 502 |
| SSH ready/建连超过统一连接超时 | `VISUALIZATION_SSH_TIMEOUT` | 504 |
| 本地 listener 创建失败 | `VISUALIZATION_LISTEN_FAILED` | 500 |

机器人/Solution 不存在继续使用现有 `ROBOT_NOT_FOUND` / `SOLUTION_NOT_FOUND`。有效格式的未知页面 ID 仍可幂等关闭并返回 204。错误信息须为英文、脱敏且适合前端展示。

## 5. SshTunnelManager 设计

### 5.1 职责与记录

```typescript
type TunnelState = "STARTING" | "READY" | "FAILED" | "CLOSING" | "CLOSED";

interface TunnelSession {
  id: string;
  pageInstanceId: string;
  solutionId: string;
  robotId: string;
  robotAddress: string;
  sshPort: number;
  remoteHost: "127.0.0.1";
  remotePort: 10081;
  localHost: "127.0.0.1";
  localPort: number;
  state: TunnelState;
  leaseExpiresAt: number;
  sshClient: Client | null;
  server: Server | null;
  sockets: Set<Socket>;
  socketChannels: Map<Socket, ClientChannel>;
  startup: AbortController;
  closePromise: Promise<void> | null;
  error: string | null;
}

interface SshTunnelManager {
  createSession(input: CreateTunnelInput): Promise<TunnelSessionSnapshot>;
  heartbeat(sessionId: string, solutionId: string, robotId: string, pageInstanceId: string): TunnelSessionSnapshot;
  closePage(solutionId: string, robotId: string, pageInstanceId: string): Promise<void>;
  closeSession(sessionId: string, reason: string): Promise<void>;
  closeAll(reason: string): Promise<void>;
}
```

管理器在后端启动时创建一个实例并注入路由/服务。它是长生命周期服务，不是 `BaseTask` 或 TaskFlow resolver，不进入任务 DAG，也不写入 `backend_task_design.md` 的任务清单。

### 5.2 OpenSSH 命令等价关系

用户给出的参考命令：

```bash
ssh -p 10053 -N -L 10081:127.0.0.1:10081 developer@<robot_ip>
```

`ssh2` 实现映射如下：

| OpenSSH 行为 | 后端实现 |
| --- | --- |
| `-p 10053` | `sshClient.connect({ host: robot.address, port: robot.port, ... })` |
| `developer@<robot_ip>` | 从现有后端 SSH 配置注入 `username` 和 `password`，不经过前端 |
| `-N` | 不调用 `exec()` 或 `shell()`，仅创建转发 channel |
| `-L 10081:127.0.0.1:10081` | 本地 `node:net` server 接受连接，每个连接调用 `forwardOut(..., "127.0.0.1", 10081, ...)` 并双向 pipe |
| 进程退出关闭隧道 | `closeSession()` 停止监听、销毁 socket/channel、结束 SSH client |

### 5.3 创建流程

1. 验证机器人存在且属于指定 Solution，验证地址和 SSH 端口。
2. 创建唯一 `sessionId`，登记 STARTING 记录和初始租约，防止异步创建期间失控。
3. 用后端 SSH 配置连接。管理器使用单一 10 秒握手截止计时器，失败或取消时销毁 SSH 客户端，保留错误监听以接收迟到错误。SSH 保活间隔 10 秒、最大失败次数 3。
4. SSH ready 后创建 `node:net` server，先尝试 `listen(10081, "127.0.0.1")`。
5. 若 `10081` 返回 `EADDRINUSE`，新建监听尝试 `listen(0, "127.0.0.1")`，由操作系统分配空闲端口。只绑定回环地址。
6. 监听成功后更新为 READY，返回实际端口；创建过程中任一步失败都执行统一清理，再从 Map 移除会话。
7. 如果页面在创建过程中已经关闭，标记为 CLOSING；异步创建完成后不得转为 READY，而应立即释放。

在部署环境可通过 `ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS` 提供 `{"host:port":"SHA256:<可信指纹>"}` 映射。配置后只有预先核实的主机密钥通过验证，缺失或不匹配的目标会失败；未配置时沿用现有 SSH 信任策略并记录警告，仅用于受信任的机器人网络。

### 5.4 本地 TCP 转发

每个本地 TCP 连接独立执行：

1. 将 socket 加入会话 `sockets`。
2. 调用 `sshClient.forwardOut(sourceAddress, sourcePort, "127.0.0.1", 10081, callback)`。
3. 成功后保存 channel，并在 socket 与 channel 间双向转发字节。
4. 任一端 `close` 或 `error` 时清理对应另一端和集合记录；会话关闭后迟到的 channel 也立即销毁。
5. 单个 channel 失败只销毁该本地连接并记录结构化 warn/error，不关闭其他会话，也不使后端进程退出。

WebSocket 握手、Upgrade 帧和后续二进制帧均作为 TCP 字节流转发，后端不解析或修改 DDS/WebSocket 消息。

### 5.5 状态变化与异常

- SSH `close` / `error`：若非主动关闭，状态变为 FAILED；保存脱敏错误，关闭本地监听和活动 socket。Map 中保留失败快照，直到前端显式重试或租约到期。
- 心跳 FAILED：不延长租约，响应错误状态；前端停止旧 URL 的自动重连。
- Connect 重试：前端等待旧会话关闭请求结束，再以全新 `pageInstanceId` 创建；成功后使用新返回的 `webSocketUrl`。
- 后端 shutdown：`/api/shutdown` 在安排 `process.exit()` 前 await `closeAll("backend-shutdown")`，SIGINT/SIGTERM 走同一 async shutdown 流程；不能在 `process.on("exit")` 中启动异步网络清理。各会话共享自己的 `closePromise`，禁止重复清理。
- 会话不持久化。后端重启后 Map 为空，旧 sessionId、本地端口和 WebSocket URL 均无效；前端 heartbeat 收到 404 后只能在用户 Connect 时创建新会话，不能恢复旧 SSH 状态。

### 5.6 幂等与并发约束

- `closeSession()` 对未知或 CLOSED 会话直接返回；对同一会话的并发调用共享 `closePromise`。
- 关闭时先将会话标为 CLOSING，阻止新心跳刷新和新本地连接，再清理资源，最后从两个索引（`sessionId`、`pageInstanceId`）移除。
- 会话资源只能由所属会话关闭；不得按机器人全局 `kill` 进程或统一释放某个端口。
- 端口是否可用以本进程成功 `listen()` 为准，不采用“先探测再监听”的竞态方式。
- 在现有 `solutionService.onSolutionRemove/onSolutionClose` 回调中额外关闭该 Solution 的可视化会话；按 Solution 清理只影响所属会话，不中断其他 Solution。当前前端并不依赖 `/close` 作为正常导航信号，因此该回调只是后端删除/关闭时的附加保障，页面卸载与租约仍是主生命周期机制。

## 6. 前端连接与页面状态机

隧道状态与 WebSocket 状态分开保存，避免把 Disconnect 错当成页面关闭。

```text
Tunnel:   NOT_REQUIRED | STARTING | READY | FAILED | CLOSED
WebSocket: idle | connecting | connected | error
```

WebSocket 状态沿用参考工具当前 `ConnectionManager` 的四个内部状态；自动重连是 `error` 后的定时器行为，不虚构新的 `reconnecting` 内部状态。界面可以将状态名显示为大写，并在重连定时器等待期间显示重试说明。参考行为为 10 秒建连超时，异常 close 后从 1 秒开始指数退避，最大 30 秒，不限制次数；`onopen` 重发全部 desired subscriptions，主动 Disconnect 清理连接/重连定时器并使旧 socket 事件失效。

### 6.1 页面打开与自动连接

```mermaid
sequenceDiagram
    participant User
    participant Page as RobotVisualizationPage
    participant API as RobotOps Backend
    participant SSH as SshTunnelManager
    participant WS as Robot WebSocket

    User->>Page: Open robot visualization
    Page->>API: POST visualization/session { pageInstanceId }
    alt SSH port is 22
        API-->>Page: DIRECT + ws://robot:10081
    else SSH port is not 22
        API->>SSH: Create loopback forward to robot 127.0.0.1:10081
        SSH-->>API: READY + actual local port
        API-->>Page: SSH_TUNNEL + local ws URL + sessionId
    end
    Page->>API: Verify current robot or tunnel ownership
    Page->>WS: Automatic Connect using returned URL
    WS-->>Page: open
    Page->>API: Verify again before subscribing
    Page->>WS: Send required subscriptions
    Page->>User: CONNECTED and render incoming data
```

自动连接每次页面挂载仅启动一次。取消时中止未完成的准备请求并按 `pageInstanceId` 关闭；迟到响应不得启动 WebSocket。直连校验机器人地址和端口，隧道校验会话及机器人端点；在校验通过前不收发订阅数据。

### 6.2 手动断开与重连

```text
connected / connecting / error (including a pending reconnect timer)
  └─ Disconnect
       ├─ Mark intentional disconnect
       ├─ Cancel WebSocket auto-reconnect and subscriptions
       ├─ Close only the robot WebSocket and clear latest robot data
       ├─ Keep tunnel heartbeat alive when SSH_TUNNEL
       └─ idle + Connect enabled

idle / error without a pending automatic reconnect
  └─ Connect
       ├─ READY tunnel: verify ownership before reusing local URL
       ├─ DIRECT: verify current robot endpoint
       ├─ FAILED/CLOSED/expired tunnel: close old session and prepare a new one
       └─ connecting -> connected
```

### 6.3 数据与渲染生命周期

- `connected` 只表示 WebSocket 已 open 并已发送当前期望订阅，不保证已收到 Topic 数据；没有订阅 ACK 时不得显示“数据已就绪”。
- 每次 onopen 后通过二次校验，再将全部启用 Topic 标为 waiting 并重发 subscribe；未请求的 Topic 计入 dropped，不进入 LatestDataStore。
- 非主动 close 调用 `markStaleAll()`，保留参考工具的陈旧数据语义；SceneController 按原规则清除过期的动态位姿、DWA、激光和 Shadow，不把所有末帧永久保留。
- 主动 Disconnect、切换机器人和重新 Connect 前清空 LatestDataStore，旧机器人/旧连接画面不得出现在新连接上。手动 Disconnect 后画布显示空数据/等待连接状态。
- StatsStore 在换页和卸载时重置，禁止跨机器人累计；同一页面手动重连保留统计。
- RenderScheduler、WebGL scene、Image bitmap、解码待处理帧和事件监听均由页面/MainView 清理。当前参考实现没有 Worker，解码位于主线程并持续 requestAnimationFrame；不得在设计或测试中以 Worker、按需渲染或自动带宽降级作为既有能力。

### 6.4 页面关闭

```mermaid
sequenceDiagram
    participant Page
    participant WS as Robot WebSocket
    participant API as Backend
    participant Manager as SshTunnelManager

    Page->>Page: Mark page closed and cancel pending work
    Page->>WS: Disable reconnect, unsubscribe as needed, close
    Page->>Page: Stop heartbeat and listeners
    alt Tunnel exists or preparation is pending
        Page->>API: POST close-page with pageInstanceId via keepalive or Beacon
        API->>Manager: closePage(solutionId, robotId, pageInstanceId)
        Manager->>Manager: Destroy sockets/channels, close listener and SSH
        API-->>Page: 204, if response is still observable
    end
```

`useEffect` cleanup 处理应用内导航，`pagehide` 处理浏览器离开。两者可同时发生，前端只发送一次关闭通知，后端以幂等关闭和心跳租约兜底。从浏览器往返缓存恢复时重新准备连接。

## 7. 错误处理与 UI 反馈

| 场景 | 后端行为 | 前端行为 |
| --- | --- | --- |
| 机器人或 Solution 无效 | 不创建会话，沿用 404/错误 JSON | 整页错误和 Back to Robots，不自动连接 |
| SSH 认证/连接失败 | 清理部分资源，返回连接错误 | 显示 `Failed to prepare SSH tunnel`，提供 Connect 重试和返回 |
| 本地监听失败 | 关闭 SSH 和 server，删除会话 | 显示脱敏错误，不尝试机器人 WebSocket |
| WebSocket 建连失败 | 隧道页面会话继续按心跳保活 | 显示连接错误；可按原策略重连，用户可 Disconnect 或 Connect |
| 用户 Disconnect | 不调用隧道 close | WebSocket 进入 IDLE，隧道 READY，Connect 可用 |
| SSH 非预期断开 | FAILED，释放转发资源，不再接受新连接 | 关闭 WebSocket，停止旧 URL 重连，允许重新准备 |
| 心跳超时 | 自动 closeSession | 页面恢复后显示会话过期，Connect 可重新准备 |
| 页面关闭请求丢失 | 90 秒租约到期回收 | 页面已不存在，无需 UI |
| 重复 close / 迟到 heartbeat | 幂等关闭；不得复活 CLOSED 会话 | 忽略已失效页面的迟到响应 |

错误通知不得包含密码、完整认证配置或敏感日志。界面使用英文，详细技术原因通过 Pino 以结构化英文日志记录。

## 8. Integration Service 协议与外部依赖契约

- 以参考工程当前 `src/config/topics.ts` 为静态契约来源：31 个 Topic definition、24 个 Layer definition，包含 DDS type、默认图层、stale 时间和资源上限。没有自动 Topic/Type 发现。
- 浏览器仅处理 JSON `publish` envelope 和参考工具已有的 ISB1 二进制媒体帧；业务 outbound op 只有 `subscribe` / `unsubscribe`。
- 四路激光只订阅用户选择的一路；切换先退订旧 Topic，不在无数据时自动切换备用源。普通相机、顶视相机和深度图每次进入/恢复均默认关闭。
- 保留参考工具对 GridMap、路径 sequence、位姿历史、激光、Shadow、Marker、图像和 depth16 的解码规则及资源上限，不因迁入 RobotOps 而放宽校验。
- 机器人侧必须已经运行 Integration Service 并发布对应 Topic。没有当前位姿、保留快照或新帧时按参考工具显示 waiting/stale，不伪造数据。
- 激光 `angleSign = -1`、零外参、200 ms 位姿匹配容差，相机图像旋转 180°、depth16 单位/invalid/endian 等均属于参考实现的机器人侧契约或硬件假设，本期不擅自修改；其他机型适配需另立变更和实机验证。
- 浏览器经隧道连接时，WebSocket 握手的 Host 通常是 `127.0.0.1:<localPort>`，Origin 是 RobotOps 页面 origin。纯 TCP 转发不会改写这两个头，浏览器 JavaScript 也不能手工覆盖；Integration Service 必须实机验证接受该组合。若拒绝，应重新评审同源 WebSocket 代理或机器人侧配置，不能关闭浏览器安全策略或静默改连其他目标。
- Direct 的 mDNS 由浏览器解析，Tunnel 的 SSH 目标由后端 Node 运行时解析。IP 与 mDNS 都须测试；打包 Linux 静态运行时若存在 resolver 限制，必须作为明确连接错误呈现，不得退化为错误的 22 端口直连。
- 主 HTTP 服务继续遵守 FR-PKG-013 固定端口策略；动态 `listen(0)` 只用于短生命周期 `127.0.0.1` 转发 listener，不修改 `server.port`。打包验收覆盖 Windows/Linux 目标平台上的 listener 创建、转发和释放。
- 当前没有 Web Worker、自动带宽算法或自动 Topic 发现。Three.js 当前为正交 2D 场景，持续 rAF 和主线程解码的性能保持参考实现，后续优化不得冒充本集成已交付能力。

### 8.1 实时图像放大

`ImagePanel` 的三个 `ImageTile` 各自持有 `rateHz` 与 `useDecodedImage`。每路保留一个正在解码的帧和一个待解码的最新帧。放大状态只属于有效帧对应的 `LiveImage`，不进入图层配置、连接管理或解码调度。打开和关闭不改变节流计时、待处理帧及最近六次成功解码的频率统计。Full 沿用不设时间间隔的处理方式。

`LiveImage` 在缩略图按钮与原生 `dialog` 之间移动同一块 Canvas。浏览器按比例缩放其显示尺寸，保留原始像素尺寸。只有新帧到达时才更新画布。普通和顶视相机沿用 JPEG 旋转 180° 绘制，深度图沿用纵向翻转、无效值及 5000 mm 上限的伪彩处理。解码出错时提示错误，保留最后成功帧及其原时间戳。

Esc 和关闭按钮先关闭对话框以恢复焦点，再切回缩略图。浮窗键盘事件不会触发外层 Sheet 的关闭。可停止导航时，页面把已有的停止操作传入浮窗。仅点击 Stop navigation 才调用该操作。Topic 转为 waiting、stale 或 cleared 时取消待解码帧、丢弃迟到结果、释放位图并卸载浮窗。重新收到有效帧后只恢复缩略图。

## 9. UI/UX 设计

与建图页共用 [BackToRobotsButton](../../src/frontend/src/components/robots/BackToRobotsButton.tsx)。使用 Carbon 小号 ghost 按钮，在页头右侧显示 Back to Robots 及左箭头。加载、错误和已连接状态均保留入口。点击仍执行可视化页原有的返回及资源清理流程。

UI/UX 规格与线框图位于：

- [robot_visualization UI/UX 规格](../ui-ux/solution-management/robots/robot-visualization/ui_ux_spec.md)
- [直接连接并已连接](../ui-ux/solution-management/robots/robot-visualization/01_direct_connected.png)
- [SSH 隧道并已连接](../ui-ux/solution-management/robots/robot-visualization/02_tunnel_connected.png)
- [手动断开但隧道保留](../ui-ux/solution-management/robots/robot-visualization/03_tunnel_disconnected.png)
- [320 px 窄屏布局](../ui-ux/solution-management/robots/robot-visualization/04_mobile_connected.png)
- [相机与深度图实时放大](../ui-ux/solution-management/robots/robot-visualization/imagery/index.md)

机器人列表现有网格和列表线框图同步更新 Diagnostics 与 robot_visualization 图标入口：

- [Grid view](../ui-ux/solution-management/robots/01_grid_view.png)
- [List view](../ui-ux/solution-management/robots/02_list_view.png)

## 10. Mock 与可测试性设计

### 10.1 后端

- 通过 SSH client factory、net server factory 和时钟注入隔离真实网络与定时器。
- Hono `app.request()` 用于状态码和错误 JSON，但不能证明真实 listener/TCP 生命周期；至少一组集成测试启动真实 Node server 和 loopback socket 验证 listen、forwardOut、双向字节与关闭。
- Node 18 测试入口不强制退出；测试清理注册的资源，并单独断言 server/socket/channel/SSH/timer 均释放。
- 单元测试覆盖端口选择、forwardOut 参数、字节流两端清理、幂等关闭、租约和并发会话。
- `--mock` 模式注入 `MockSshTunnelManager`，不访问真实机器人；返回可预测的本地端口和会话状态，并记录 heartbeat/close 供集成断言。
- Real 与 Mock 使用相同响应 Schema，前端不得根据 `--mock` 写分支。

### 10.2 前端与 E2E

- RobotOps frontend 当前没有参考工程的 Vitest 配置，因此实现时需把 Vitest、Testing Library、jsdom 配置和 `tests/setup.ts` 纳入 frontend workspace；复用 FakeSocket、虚拟计时器、协议/解码/store/render 测试，不只在文档中声称复用。
- 删除或改写 RobotProfilesPanel 的正向保存测试，新增“不恢复机器人、清除旧 profile key、保留非机器人图层配置”的测试。页面级 manager 所有权和跨机器人数据隔离必须有独立测试。
- 参考 `e2e/mock-ws.mjs` 未直接复制为独立 CI 服务。当前 lockfile 的 Playwright 1.60 使用 `page.routeWebSocket` 在测试内创建 TypeScript 协议夹具，已覆盖 subscribe 捕获、WebSocket close、路由过滤 Vite HMR、Direct 与任意 loopback 端口拦截，以及后端 mock 的 SSH 502、heartbeat 404 注入。
- Playwright 对机器人 WebSocket 使用协议 mock，不访问真实机器人；隧道场景仍通过真实前端会话 API 获取 URL，以验证前端没有硬编码 10081。测试显式断言 subscribe/unsubscribe 以外的控制消息不存在，并验证 Initial Images 默认不订阅。
- E2E 使用项目现有 mock backend、前端端口和 `webServer` 配置，新增 `robot-visualization.spec.ts`。本环境 Chromium 148 默认 Headless Shell 可正常创建 WebGL canvas，无需额外 SwiftShader 启动参数；测试已断言 `.main-view canvas` 可见且无 `.scene-error`，不增加独立 Vite preview。
- 后端测试注入 SSH/Server factory 和时钟验证租约，E2E 推进浏览器时钟验证断开后继续由页面发送心跳。测试、构建与 pkg 打包均使用系统 Node 18，`runtime/backendPaths.ts` 根据 `process.pkg.entrypoint` 或入口脚本目录解析快照/源码资源，避免 pkg 无法转换 `import.meta`。前端地图单元上限调整为 32 Mi，可承载实机 5171×4613 的压缩 GridMap。

## 11. 实际代码变更清单

| 类型 | 文件/目录 | 设计变更 |
| --- | --- | --- |
| 修改 | `src/frontend/src/App.tsx` | 增加 `{ solutionId, robotId }` 页面上下文、按需加载、Solution 切换清理与返回导航 |
| 修改 | `src/frontend/src/components/robots/RobotsView.tsx` | Diagnostics 图标化，新增可视化图标按钮 |
| 新增 | `src/frontend/src/hooks/useRobotVisualizationRobot.ts` | 当前机器人 fetch、ThingId SSE 更新和 deleted 失效处理 |
| 新增 | `src/frontend/src/components/robots/robot-visualization/` | 迁移参考工具、独立样式和 `useVisualizationConnection` 生命周期 |
| 新增 | `src/frontend/src/api/robotVisualizationApi.ts` | 创建、心跳、关闭会话的 API 封装 |
| 修改 | `src/frontend/src/api/client.ts` | 新增 ApiError/requestDetailed，保留既有 client 错误优先级兼容 |
| 修改 | `src/frontend/package.json` / workspace lockfile | 合并 `three`、`fflate`、Vitest/Testing Library 等本地 npm 依赖与测试脚本 |
| 新增 | `src/frontend/vitest.config.ts`、`src/frontend/tests/` | 迁入并适配参考工具单元/组件测试、RobotOps 页面/API/hook 测试 |
| 新增 | `src/backend/src/services/robotVisualizationService.ts` | 机器人校验、直接/隧道选择与响应构造 |
| 新增 | `src/backend/src/services/sshTunnelManager.ts` | SSH 转发、会话、端口和租约管理 |
| 新增 | `src/backend/src/services/mockSshTunnelManager.ts` | mock 模式会话实现 |
| 新增 | `src/backend/src/routes/robotVisualizationRoutes.ts` | Hono 会话路由 |
| 修改 | `src/backend/src/errors/appErrors.ts` | 支持 502/504 及可视化会话、SSH、监听错误类 |
| 修改 | `src/backend/src/index.ts` | 创建管理器、注册路由、Solution 回调、shutdown/signal 清理 |
| 修改 | `src/backend/src/test.ts`、新增 `robotVisualization.test.ts` | 后端管理器、路由和生命周期测试 |
| 新增 | `src/e2e-test/tests/robot-visualization.spec.ts` | 直连、隧道、重连、清理、页面隔离与窄屏测试及 WebSocket 夹具 |
| 修改 | `tools/generate_ui_sketches.py`、`README.md` | 同步机器人列表、新增页面线框图与使用/测试文档 |

本功能不新增后端任务 resolver，因此不需要在 `documents/design/backend_task_design.md` 添加任务条目。

## 12. 验证命令

实现完成后至少执行：

```bash
cd src && npm --workspace backend run test
cd src && npm --workspace frontend run test
cd src && npm run build:frontend
cd src && npm run test:e2e
python3 tools/generate_ui_sketches.py
```

开发、构建、后端测试和 E2E webServer 必须可在 Node.js 18 下运行；发布产物的既有自带运行时目标见打包设计。真实机器人验收分别覆盖 SSH 22 和非 22，并确认浏览器只发送只读订阅消息。
