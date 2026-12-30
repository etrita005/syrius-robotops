# robot_visualization 测试用例设计文档

## 1. 测试目标与范围

验证 RobotOps 中 robot_visualization 的页面入口、当前机器人上下文、自动/手动连接、22 端口直连、非 22 端口 SSH 隧道、隧道生命周期、Saved Robots 移除和参考工具既有功能回归。

测试分为：

- 后端单元与 Hono 路由集成测试。
- 前端连接管理、页面生命周期和组件测试。
- Playwright E2E，使用 RobotOps mock backend 与 mock WebSocket，不访问真实机器人。
- 真实机器人手工验收，验证实际 SSH 和 Integration Service 链路。

需求来源：`documents/requirements/robot_visualization_requirements.md`。
设计依据：`documents/design/robot_visualization_design.md`。

[导航控制用例](robot_navigation_test.md)额外验证 Inspector 点位、共享底图和导航租约。原 WebSocket 只允许订阅和退订，Disconnect 保留监视隧道并停止本页任务。普通模式还用 NAV-PKG-01 验证真实后端连接本地设备服务及页面的启动、停止链路。

## 2. 测试策略与环境

### 2.1 测试替身

| 对象 | 测试策略 |
| --- | --- |
| SSH client | 注入 factory；模拟 ready、error、close、forwardOut、end/destroy，不依赖真实 SSH。 |
| 本地 net server | 注入 factory；模拟 `listen(10081)` 成功、`EADDRINUSE`、`listen(0)` 和监听失败。 |
| TCP socket/channel | 记录 pipe、close、destroy 和事件绑定；可注入单连接失败与双向数据。 |
| 时钟与租约 | 使用虚拟时钟/注入 now 和 scheduler，90 秒超时不真实等待。 |
| 机器人 WebSocket | 复用参考工具协议帧，使用当前 Playwright 1.60 的 `page.routeWebSocket` 封装 TS 场景夹具；记录 subscribe/unsubscribe 和关闭，可模拟直连与任意动态端口，不占用真实 10081。 |
| RobotOps 后端 | E2E 沿用 `--mock`、现有端口和 webServer；Mock 隧道管理器不建立真实 SSH。 |
| Node 集成与资源断言 | Hono `app.request()` 验证路由；真实 Node server/loopback socket 验证监听与转发。以 Node 18 自然退出和显式资源断言分别校验测试清理与隧道清理。 |
| localStorage | 预置参考工具旧机器人 key、旧主题 key 和图层配置，分别验证机器人/旧主题状态清除、RobotOps 全局主题不受影响和图层保留。 |

### 2.2 标准测试数据

| 数据项 | Direct 机器人 | Tunnel 机器人 |
| --- | --- | --- |
| solutionId | `customer-a` | `customer-a` |
| robotId | `robot-001` | `robot-002` |
| alias | `AGV-01` | `AGV-02` |
| address | `192.168.1.101` | `192.168.1.102` |
| SSH port | `22` | `10053` |
| WebSocket port | `10081` | `10081` |
| ThingId | `M000000000001` | `M000000000002`，另测空值 |
| SSH 用户/密码 | 后端配置 `developer` / `developer`，只验证注入，不断言日志或响应包含密码 |
| 期望连接 | `ws://192.168.1.101:10081` | 默认 `ws://127.0.0.1:10081`，冲突时使用返回的动态端口 |

## 3. 后端单元与集成测试

| ID | 需求 | 操作 | 预期 |
| --- | --- | --- | --- |
| TC-RV-BE-001 | FR-RV-010 | 为 SSH 22 机器人创建会话 | 返回 `transport=DIRECT`、机器人地址和 10081 的 URL、`sessionId=null`、`tunnel=null`；不调用 SSH 或 listen。 |
| TC-RV-BE-002 | FR-RV-011、NFR-RV-008 | 分别以 IP 和 mDNS、SSH 10053 创建会话；另令 basicInfo/online 为空 | SSH 配置使用存储的 host（mDNS 原样保留）和 10053 以及后端凭据；不执行 shell；远端目标严格为 `127.0.0.1:10081`；缺少 basicInfo 不阻止连接尝试。 |
| TC-RV-BE-003 | FR-RV-012 | 本地 10081 可监听 | 仅绑定 `127.0.0.1:10081`，返回 READY 和 `ws://127.0.0.1:10081`。 |
| TC-RV-BE-004 | FR-RV-012 | 第一次 listen 返回 `EADDRINUSE`，随后 `listen(0)` 返回 49152 | 使用同一有效 SSH 会话完成动态端口绑定；响应 URL 和 localPort 均为 49152；原占用者不受影响。 |
| TC-RV-BE-005 | FR-RV-013 | 相同 `pageInstanceId` 对同一机器人并发或重复 POST | 只创建一个隧道；两个请求得到同一 sessionId 和端口，状态均为 READY。 |
| TC-RV-BE-006 | FR-RV-004、013 | 同一有效 `pageInstanceId` 改用于另一 robotId 或 Solution | 返回冲突错误，不改变原会话，不为新机器人建立隧道。 |
| TC-RV-BE-007 | FR-RV-011、013 | READY 后建立两个本地 TCP 连接并发送不同字节 | 每个连接独立调用 forwardOut；字节双向透传；后端不解析、不修改 WebSocket/DDS 数据。 |
| TC-RV-BE-008 | NFR-RV-006 | 一个 socket/channel 抛错，其他连接继续传输 | 仅失败连接及其对端被清理；其他 channel 和同/其他会话不受影响；无未捕获异常。 |
| TC-RV-BE-009 | FR-RV-013、014 | 对 READY 会话并发发送页面关闭请求和 Beacon，并重复关闭 | 所有调用共享关闭流程；活动 socket/channel、server、SSH 和定时器各清理一次；后续 close 安全返回。 |
| TC-RV-BE-010 | FR-RV-014、015 | 创建后每 10 秒心跳，推进虚拟时间 80 秒 | 租约持续顺延，会话保持 READY，监听和 SSH 未关闭。 |
| TC-RV-BE-011 | FR-RV-014、NFR-RV-005 | 创建后不心跳，推进到 89.999 秒再超过 90 秒 | 到期前保留，到期后自动幂等关闭并移除索引；不需要前端参与。 |
| TC-RV-BE-012 | FR-RV-019 | SSH 非预期 close/error 后继续心跳 | 状态变 FAILED，本地转发资源释放；FAILED 心跳不延长租约并返回脱敏错误；不产生新转发。 |
| TC-RV-BE-013 | FR-RV-020 | 在 SSH STARTING 或 listen 未完成时关闭页面，随后让异步操作成功 | 会话不能转为 READY；迟到资源立即关闭；创建响应不得让页面复活已关闭会话。 |
| TC-RV-BE-014 | FR-RV-012、013 | 同时创建不同机器人和同一机器人的多个页面会话，再关闭其中一个 | 各会话 ID、端口和资源互相独立；关闭一个不影响其他会话。 |
| TC-RV-BE-015 | FR-RV-004 | robotId 不存在、Solution 不匹配、SSH 端口非法 | 返回现有 API 错误结构；不调用 SSH、不监听端口、不留下 session 索引。 |
| TC-RV-BE-016 | FR-RV-020 | SSH 认证失败、连接超时、ready 前 error | 清理所有已部分创建的资源；认证/连接失败返回 502 `VISUALIZATION_SSH_FAILED`，超时返回 504 `VISUALIZATION_SSH_TIMEOUT`；Map 无残留，不泄露密码。 |
| TC-RV-BE-017 | FR-RV-020 | 10081 与动态 listen 均失败，或返回非 EADDRINUSE 错误 | 关闭 SSH/server/socket，删除会话；返回脱敏监听错误，不返回伪 READY。 |
| TC-RV-BE-018 | FR-RV-013 | 会话关闭后收到迟到 heartbeat 或新本地 socket | 不刷新租约、不重建转发、不改变 CLOSED；按 API 约定返回不存在/已过期。 |
| TC-RV-BE-019 | NFR-RV-005 | 后端 shutdown，包含 READY、STARTING、FAILED 和已 CLOSED 会话 | `closeAll()` 覆盖全部活动记录，等待关闭完成，无未处理 Promise 拒绝；shutdown API/SIGINT/SIGTERM 在触发进程退出前等待同一清理流程。 |
| TC-RV-BE-020 | NFR-RV-001 | 遍历所有会话成功响应、heartbeat 响应、错误响应和日志 | 不包含 SSH 密码、认证对象或敏感字段；日志使用 Pino 且为英文。 |
| TC-RV-BE-021 | FR-RV-013、014、020 | 调用 heartbeat 和 `POST close-page`，测试错误归属、非本地请求、未知/过期 session、冲突和监听失败 | 非本地/跨源请求返回 403；失效会话或错误会话归属返回 404；冲突 409；监听失败 500；未知页面的有效关闭请求幂等。 |
| TC-RV-BE-022 | FR-RV-019 | 隧道 FAILED 后重复创建，再用新 pageInstanceId 重试 | 不复用旧 READY 响应；关闭后新 UUID 获得新会话和实际可用端口。 |
| TC-RV-BE-023 | FR-RV-013、014 | 触发 Solution remove/close 回调，同时保留另一 Solution 的会话 | 只关闭属于该 Solution 的可视化会话和索引；其他 Solution 的 SSH、监听、心跳与数据不受影响。 |
| TC-RV-BE-024 | FR-RV-014、019 | 用新管理器实例模拟后端重启，再对旧 sessionId heartbeat/close，并重新创建 | 旧会话不持久化，heartbeat 返回 404，旧 URL 不可用；close 仍幂等；新会话获得新 ID，不能复活旧 SSH/socket。 |

## 4. 前端单元与组件测试

| ID | 需求 | 操作 | 预期 |
| --- | --- | --- | --- |
| TC-RV-FE-001 | FR-RV-001、002 | 渲染网格和列表，点击两个图标 | 两者均为 icon-only，有英文 tooltip/aria-label；点击不触发 Details、电源或删除；Diagnostics 行为保持。 |
| TC-RV-FE-002 | FR-RV-005 | 分别以有/无 ThingId、长 alias 渲染；随后通过当前机器人 SSE 补齐 ThingId | 标题包含功能名、alias、address、SSH 和 WS 端口；空 ThingId 无占位段；更新标题不重建 WebSocket 或隧道。 |
| TC-RV-FE-003 | FR-RV-006、007、010 | 挂载 Direct 页面 | 只调用一次准备会话；字段自动填入且只读；收到 DIRECT 后自动连接返回 URL，无需点击 Connect。 |
| TC-RV-FE-004 | FR-RV-007、011 | 挂载 Tunnel 页面，延迟 session READY 响应 | READY 前不创建机器人 WebSocket；READY 后使用响应中的实际本地 URL 自动连接，并立即开始心跳。 |
| TC-RV-FE-005 | FR-RV-004 | 初次进入时 solutionId/robotId 无效；另在已连接后推送机器人删除或 address/port 变更导致的 SSE deleted | 初始无效显示整页英文错误和返回入口，准备会话及 WebSocket 均未调用；运行中 deleted 则停止 WebSocket/心跳并关闭已有隧道，不自动重连到旧地址或已删除机器人。 |
| TC-RV-FE-006 | FR-RV-008、009、015 | CONNECTED 后点击 Disconnect，推进超过原自动重连间隔和多个心跳周期 | WebSocket 关闭、订阅停止、旧事件失效、latestDataStore 清空、不自动重连；隧道和心跳保持；Connect 可用。 |
| TC-RV-FE-007 | FR-RV-008、009 | Disconnect 后点击 Connect | 复用原 READY sessionId 和 localPort，重新创建 WebSocket 并恢复 desired subscriptions；不重复创建隧道。 |
| TC-RV-FE-008 | FR-RV-019 | 连续触发非主动 WebSocket close 并用虚拟时钟推进重试 | 保留 10 秒建连超时；重连延迟依次为 1/2/4/8/16/30 秒且封顶，不重复创建 timer；onopen 清零退避并重发 desired subscriptions；用户 Disconnect 后定时器全部取消。 |
| TC-RV-FE-009 | FR-RV-019、020 | heartbeat 返回 FAILED/CLOSED/404，再点击 Connect | 立即关闭旧 WebSocket 并停止旧 URL 重连；显示英文隧道/会话不可用或过期错误；重试先关闭旧会话、准备新会话，再连接新 URL。 |
| TC-RV-FE-010 | FR-RV-014 | 应用内返回、切换页面、组件 unmount | 停止 WebSocket、重连和心跳；移除事件监听；隧道会话按页面 UUID 通过 keepalive POST 关闭；已准备完毕的 Direct 不发送关闭请求。 |
| TC-RV-FE-011 | FR-RV-014 | 触发刷新或标签页关闭的 pagehide，并同时触发 effect cleanup | 使用 `sendBeacon` 调用 close；重复清理安全，无未处理 Promise 拒绝。 |
| TC-RV-FE-012 | FR-RV-014、020 | 页面关闭后才收到创建会话成功响应 | 不创建 WebSocket、不启动心跳；立即关闭迟到 session；页面状态不被迟到响应更新。 |
| TC-RV-FE-013 | FR-RV-007、013 | 模拟 React 重复 effect/挂载及相同 pageInstanceId 重试 | 创建请求幂等，不产生多条隧道或重复自动连接；旧 generation 的 socket 事件被忽略。 |
| TC-RV-FE-014 | FR-RV-016 | 检查页面并预置 `robot_visualization_profiles_v1`、`robot_visualization_active_profile_v1`、旧主题 key 和图层 key | 无 Saved Robots UI 或第二主题来源；旧机器人 key 被清除且不能恢复上下文；RobotOps 全局主题不受影响，图层偏好保留；sessionId 和凭据不写入存储。 |
| TC-RV-FE-015 | FR-RV-006、021 | 检查所有新增控件、错误、tooltip 和标题 | 文案全部英文；名称为 `robot_visualization`，字段为 `ThingId`；IP/WS 端口只读，无 SSH 用户密码。 |
| TC-RV-FE-016 | FR-RV-017、018 | 复用参考工具协议、解码和状态测试 | 地图、点云、路径、传感器、Marker、Images 等原有用例通过；Images 初始仍不订阅；只产生原工具允许的只读消息。 |
| TC-RV-FE-017 | FR-RV-008、019 | 分别在 connecting、connected、error 且重连 timer 等待中点击 Disconnect | 三种状态都清理连接超时和重连 timer，旧 generation 事件失效，进入 idle，不产生迟到连接或自动重试；隧道心跳不因 WebSocket 操作停止。 |
| TC-RV-FE-018 | FR-RV-008、018、019 | 分别触发非主动 close 和主动 Disconnect，再推进 stale 清理时间 | 非主动 close 标 stale，动态位姿/DWA/激光/Shadow 按参考规则过期，未发布 Topic 不伪造；主动 Disconnect 立即清 LatestDataStore 和旧画面。 |
| TC-RV-FE-019 | FR-RV-004、013、018 | 同测两个页面级 ConnectionManager/LatestDataStore/StatsStore 实例，并销毁其中一个 | socket、desired topics、统计和数据不共享；销毁一个不影响另一个，页面卸载后无全局单例残留。 |
| TC-RV-FE-020 | FR-RV-004、005 | 挂载当前机器人 hook，监听共享 SSE，推送其他机器人及当前机器人事件 | 只注册当前 `robot:<solutionId>/<robotId>` key；其他机器人事件不改变标题；当前 ThingId 更新不重建连接，unmount 取消订阅。 |
| TC-RV-FE-021 | FR-RV-022 | 分别配置 0.5、1、2、5、10 fps 和 Full，用受控时钟在缩略图与浮窗之间切换并持续注入 JPEG 帧 | 放大和返回复用同一 Canvas。已排队的帧按原时间解码，切换不额外解码或绘制，实测频率和所选档位连续。 |
| TC-RV-FE-022 | FR-RV-023 | 在浮窗调用既有停止操作。再次放大，排队下一帧后标记 stale，恢复后清空数据 | 仅显式点击才调用停止一次。失效时取消待处理帧并释放位图，关闭浮窗。新帧仅恢复缩略图，清空时不残留旧画面。 |

## 5. Playwright E2E 测试

建议新增 `src/e2e-test/tests/robot-visualization.spec.ts`。测试 ID 与本节一一对应。

| ID | 需求 | 操作 | 预期 |
| --- | --- | --- | --- |
| TC-E2E-RV-001 | FR-RV-001、002 | 分别在 Grid/List 悬停、聚焦并点击 Diagnostics 与可视化图标 | 不显示 Diagnostics 文字按钮；tooltip 和可访问名称正确；诊断浮窗仍正常；可视化打开独立页面而非 Modal，且不打开详情。 |
| TC-E2E-RV-002 | FR-RV-003～007、010 | 从 Direct 机器人进入页面，等待 mock WebSocket open 和 publish | 页头右侧 Back to Robots 为带左箭头的 Carbon 小号 ghost 按钮。面包屑与完整标题正确。无 ThingId 占位问题；字段自动填入；自动 CONNECTED；未调用隧道创建实现；地图/Topic 数据更新。 |
| TC-E2E-RV-003 | FR-RV-005～007、011 | 从 SSH 10053 机器人进入页面 | 标题显示 SSH 10053、WS 10081 和 ThingId；前端先 POST session，再连接返回的 `ws://127.0.0.1:10081`；Tunnel READY 后自动 CONNECTED。 |
| TC-E2E-RV-004 | FR-RV-008、009、015 | 在隧道页面 Disconnect，等待多个重连/心跳周期，再 Connect | IDLE 后最新机器人数据和旧画面清空，无自动重连；heartbeat 继续且 tunnel 仍 READY；Connect 复用原 URL，重新收到数据后恢复画面与订阅统计。 |
| TC-E2E-RV-005 | FR-RV-003、004、014 | 返回 Robots 或用工作区切换控件切到含相同 robotId 的克隆 Solution | WebSocket/heartbeat 停止，按页面标识发送关闭请求；旧页面清空且新 Solution 不会自动连接。 |
| TC-E2E-RV-006 | FR-RV-014、016 | 在隧道页面刷新或模拟 pagehide，随后按现有导航重新从列表进入 | 旧页面发送 Beacon close；刷新本身不恢复旧机器人页面或自动连接；手动重新进入后获得独立会话，旧定时器和 socket 不再活动。 |
| TC-E2E-RV-007 | FR-RV-012 | Mock 准备响应依次返回本地 10081 和 49152，在两个浏览器标签页/页面实例打开会话 | 各 pageInstanceId 分别连接各自返回的 URL；第二个不会覆盖第一个；关闭第二个后第一个心跳和数据仍正常。 |
| TC-E2E-RV-008 | FR-RV-019、020 | 第一次 session 返回 SSH 错误，随后 Connect 成功；另测 WebSocket 连接失败 | 首失败不创建 WebSocket且错误可见；重试重新准备并成功；WebSocket 失败与 SSH 失败文案不同。 |
| TC-E2E-RV-009 | FR-RV-014、019 | 页面打开时让 heartbeat 返回 404，随后点击 Connect | 旧 WebSocket/重连停止，显示 session unavailable or expired；Connect 创建新会话并连接新 URL；旧会话不再收到心跳。 |
| TC-E2E-RV-010 | FR-RV-016 | 检查页面、刷新并从另一机器人进入 | 不存在 Saved Robots 控件；刷新不会选中或连接旧机器人；新页面始终使用本次点击的机器人上下文。 |
| TC-E2E-RV-011 | FR-RV-018 | 注入地图、位姿、激光和路径；操作图层开关、Fit、Follow、缩放旋转、Measure/Esc 和 Screenshot | 参考工具核心交互无回归；只订阅选中激光数据源；测量和截图输出正常；关闭图层停止对应订阅。 |
| TC-E2E-RV-012 | FR-RV-016～018 | 检查 Topics/Sensors/Other Robots/Markers/Images，并刷新页面 | 各面板工作；三类 Images 每次进入/刷新默认关闭订阅；RobotOps 全局主题保持统一，非机器人图层偏好可保留。 |
| TC-E2E-RV-013 | FR-RV-017 | 记录整个会话中的所有 WebSocket outbound 消息 | 只允许 `subscribe` / `unsubscribe`；不存在控制、导航、任务、配置写入或电源操作。 |
| TC-E2E-RV-014 | FR-RV-002、021、NFR-RV-007 | 键盘遍历入口、返回、Connect/Disconnect 和工具栏；切换 Light/Dark 与窄屏 | focus 可见且顺序合理；状态不只靠颜色；控件不重叠；所有新增可见文案为英文。 |
| TC-E2E-RV-015 | FR-RV-017、022、023 | 通过模拟 WebSocket 发送 ISB1 JPEG 测试图，Camera 选 5 fps 并点击画面，Top camera 选 Full 并按 Enter，替换像素和时间戳，分别用 Esc 和关闭按钮返回 | 无帧不能放大。浮窗立即显示原帧并随新帧更新，尺寸增大，来源、编码、频率及时间戳可见。关闭后焦点回到该路画面并继续刷新，开关浮窗不重订阅，关闭流才退订。另以 20 Hz 连续送帧，在 5 fps 档位分别测量放大前、放大中、关闭后 7 次时间戳更新的平均频率，三阶段均应在 4～5.6 Hz 范围内，放大前后差值小于 0.7 Hz。 |
| TC-E2E-RV-016 | FR-RV-022、023 | 320 × 568 下进入 Imagery，Depth 设为 2 fps，以空格放大，注入反向 depth16 梯度，Esc 返回，再次放大并模拟断线 | 浮窗在视口内。放大前后像素一致，随后颜色和时间戳随帧变化。Esc 不关闭外层面板，焦点及帧率保留。重复打开无额外订阅。断线清除旧帧与浮窗。 |

## 6. 真实机器人手工验收

| ID | 操作 | 预期 |
| --- | --- | --- |
| TC-RV-MAN-001 | 对 SSH 22 且 Integration Service 正常发布数据的机器人打开页面 | 不建立隧道；自动连接真实 `ws://<robot>:10081`；地图、位姿、激光、路径等与参考工具一致。 |
| TC-RV-MAN-002 | 对 SSH 10053、用户/密码均为 developer 的机器人打开页面 | 建立等价于 `ssh -p 10053 -N -L 10081:127.0.0.1:10081 developer@<robot_ip>` 的转发；自动连接和订阅成功。 |
| TC-RV-MAN-003 | 在本机先占用 10081，再打开非 22 机器人页面 | 后端分配其他回环端口；页面显示并使用实际端口；已有占用服务不受影响。 |
| TC-RV-MAN-004 | 在真实隧道页面 Disconnect，观察网络和后端资源，再 Connect | WebSocket 关闭、旧画面清空且不自动重连；SSH 隧道和心跳保留；Connect 后不重登 SSH 即可重新订阅并等待新数据。 |
| TC-RV-MAN-005 | 正常返回、刷新和关闭标签页 | 正常路径立即通知后端关闭；本地监听消失、SSH 会话和活动 channel 释放；无资源持续增长。 |
| TC-RV-MAN-006 | 强制终止浏览器或断网，使显式 close 丢失 | 后端不超过约定租约回收隧道；网络恢复后的旧页面不能错误显示 CONNECTED，可手动重连。 |
| TC-RV-MAN-007 | 使用错误 SSH 凭据、关闭 SSH 服务或停止 Integration Service | 分别显示隧道准备或 WebSocket 错误；无密码泄漏、无残留监听；修复后 Connect 可恢复。 |
| TC-RV-MAN-008 | 连续运行可视化并开关图层、切换激光数据源、打开 Images | 无控制指令；订阅行为与参考工具一致；无显著句柄、内存或 TCP 连接泄漏。 |
| TC-RV-MAN-009 | 通过真实 SSH 隧道完成 WebSocket 握手，记录机器人侧收到的 Host、Origin 和子协议 | Integration Service 接受 Host=`127.0.0.1:<localPort>`、RobotOps Origin 及既有子协议；若拒绝，记录明确兼容性阻塞，不通过关闭浏览器安全策略或任意改头绕过。 |
| TC-RV-MAN-010 | 在 Windows/Linux 打包二进制中分别验证 IP 和可用的 mDNS 机器人，覆盖 Direct、Tunnel 和动态回环端口 | 主 HTTP 固定端口策略不变；listener 可创建/释放；后端能解析支持的 mDNS 地址；不支持的平台给出明确错误，不回退到错误的 22 直连，页面关闭无残留。 |

## 7. 回归与兼容性检查

1. 执行现有机器人管理、Diagnostics、电源操作、Solution 导航和 SSE 相关测试，确认新增页面状态不影响现有视图。
2. 参考工具的协议、解码、连接管理器、状态存储和组件测试迁移后继续执行；Saved Robots 测试替换为“不记忆机器人”测试，不保留已删除功能的假阳性用例。
3. 参考工具当前源码为准：连接内部状态为 `idle / connecting / connected / error`，10 秒建连超时，异常断开后从 1 秒开始指数退避至 30 秒；若后续实现调整这些行为，必须同步需求和测试，不得依赖参考文档中的过期状态名。
4. 构建检查不得引用参考工程的独立 `index.html`、Vite 配置或构建期 `VITE_ROBOT_WS_URL`；运行时地址只能来自当前 RobotOps 机器人和会话响应。

## 8. 需求追踪矩阵

| 需求组 | 主要测试 |
| --- | --- |
| FR-RV-001～005 页面入口与上下文 | FE-001～005、020；E2E-001～003、005 |
| FR-RV-006～009 自动与手动连接 | FE-003、004、006～008、017、018；E2E-002～004；MAN-001、002、004 |
| FR-RV-010～013 直连、隧道与管理器 | BE-001～009、014～018、020～024；FE-004、019；E2E-003、007 |
| FR-RV-014～015 页面关闭和心跳 | BE-009～013、018、019、023、024；FE-006、010～013、017、020；E2E-005、006、009；MAN-005、006 |
| FR-RV-016 Saved Robots 移除 | FE-014；E2E-006、010、012 |
| FR-RV-017～018 只读与原功能回归 | FE-016、018、019；E2E-011～013；MAN-001、002、008 |
| FR-RV-019～020 异常与恢复 | BE-012、013、016～018、021、022、024；FE-008、009、012、017；E2E-008、009；MAN-007 |
| FR-RV-022～023 实时图像放大 | FE-021、022，E2E-015、016 |
| NFR-RV-001～009 安全、资源和可用性 | BE-002、003、008、019、020、021、023；E2E-014；MAN-003、005、006、008～010；Node 18 干净安装、构建和自动化回归 |

> 矩阵中的 `FE-*`、`E2E-*` 分别指带 `TC-RV-`、`TC-E2E-RV-` 前缀的对应编号。

## 9. 执行命令与通过标准

```bash
cd src && npm --workspace backend run test
cd src && npm --workspace frontend run test
cd src && npm run build:frontend
cd src && npm run test:e2e
```

通过标准（使用 Node.js 18）：

- 新增后端、前端和 E2E 用例全部通过，现有机器人管理和诊断测试无回归。
- SSH 管理器创建、失败、心跳、超时和关闭分支全部被覆盖；所有资源清理断言可重复执行。
- E2E 不访问真实机器人，不依赖本机 10081 是否空闲，不真实等待 90 秒。
- 真实机器人至少各验证一台 Direct 和 Tunnel 设备；验证过程中无控制消息、无敏感信息泄漏、无页面关闭后的隧道残留。
- 真实隧道握手确认 Host/Origin 兼容；至少 Windows 和 Linux 打包产物验证 loopback listener 创建/释放及主 HTTP 固定端口策略不受影响。

## 10. 本轮实现与执行记录（2026-12-16）

### 10.1 Node 18 自动化验证

| 层级 | 文件 | 本轮结果 |
| --- | --- | --- |
| 后端 tunnel/API/mock | `src/backend/src/robotVisualization.test.ts`，由 `src/test.ts` 导入 | 26 个可视化测试通过。除直连和本机 TCP 双向转发外，覆盖关闭早于创建、SSH 启动取消、过期心跳、迟到 channel、端点变更、会话归属、同源限制及可信主机指纹。 |
| 后端全量回归 | `npm --workspace backend run test` | 479/479 通过，无失败、跳过或取消；测试进程释放资源后自然退出。 |
| 前端单测和组件测试 | `src/frontend/tests/` | 18 个文件、79 个测试全部通过。新增 5171×4613 真实压缩地图解码、Realtime Map/Global CSpace/Local CSpace 默认关闭及 `v1 → v2` 图层偏好迁移用例，覆盖协议和渲染、连接及订阅前双检查、持续心跳、SSE 断线刷新、页面取消以及位图释放。 |
| 可视化 E2E | `src/e2e-test/tests/robot-visualization.spec.ts` | 8/8 通过。覆盖直连和隧道、断开后页面发送两个周期心跳、关闭清理、并发标签页、握手后验证拒绝、克隆 Solution 切换、默认关闭摄像头和 320 px 操作。 |
| 其他 E2E | Diagnostics、Robot Management、Solution Management、Cross-Module、Robot CSV、Artifacts | 51/51 通过；含可视化在内共 59 个相关 E2E。 |
| 安装和构建 | `npm ci --engine-strict`、`npm run build:backend`、`npm run build:frontend` | Node 18.19.1 下通过；生产构建保留 Vite 分块体积提示，不阻断构建。 |

### 10.2 未在本环境执行的部分

- 已于 2026-12-17 用 Linux 动态打包产物对真实机器人 `10.10.20.34` 完成 Direct（SSH 22）实测：页面显示 `Tegra-Packaged`、`10.10.20.34`、`SSH: 22`、`WS: 10081`、`ThingId: E3BPXBSBNJ`；自动连接后发送 12 条订阅、收到 154 帧，Disconnect 关闭连接，Connect 重新连接并收到 128 帧，返回列表后连接关闭。真实全局地图由 pkg 环境正确解码并渲染为 5 active Topics、0 decode errors；机器人当时未发布 `slam_pose`，因此位姿和需要位姿匹配的激光覆盖层按预期显示 WAITING。该测试暴露并修复了参考工具 `MAX_MAP_CELLS` 上限过小的问题，现调整为 32 Mi 单元。
- `TC-RV-MAN-002～010` 中的真实 SSH 非 22 隧道、mDNS、Windows/macOS 目标设备执行和强制断网租约回收仍需要对应设备/平台；不得将 Linux Direct 和自动化 mock 结果等同于这些验收。
- 自动化使用 Chromium 和可控 WebSocket 夹具，未覆盖所有桌面浏览器、触屏设备及无障碍辅助技术的组合。

## 11. 实时图像放大验证（2026-12-28）

- 前端 116 项测试通过，覆盖六档解码节奏、画布复用、停止入口和失效帧清除。导航与可视化 Chromium 回归 44 项通过。
- Linux x64 静态发布程序使用 `--mock` 启动，可视化 10 项浏览器用例通过。TC-E2E-RV-015 以 20 Hz 模拟 JPEG 输入，选择 5 fps。按连续 7 次帧时间戳更新的 6 个间隔计算，缩略图为 4.96 Hz，浮窗为 4.95 Hz，关闭后为 4.97 Hz。TC-E2E-RV-016 在 320 × 568 视口核对深度图像素与时间戳更新、焦点恢复和断线清除。
- 以上频率为该次本机浏览器测量值。现场相机、机器人网络与其他平台的运行性能未实测。
