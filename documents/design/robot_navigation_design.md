# Robot Visualization 导航控制软件设计

[VRS 源码评估与载具协议](navigation_vrs_and_carriers.md)。本文是对[现有可视化设计](robot_visualization_design.md)的增量设计。[需求](../requirements/robot_navigation_requirements.md) · [界面](../ui-ux/solution-management/robots/robot-visualization/navigation/index.md) · [测试](../test/robot_navigation_test.md)

**实现边界**　`--mock` 仅使用 Simulator。普通模式由可视化服务为 DIRECT 和 SSH 会话登记本机页面、方案、机器人、设备地址及服务端生成的监视 URL。取点只读取 Marie 并保存本页快照，不申请控制权。创单时使用该快照和服务端登记的信息，在发令前独立订阅设备的定位和安全状态，详见第 6 节。

## 1. 源码核对与修改边界

前端相对目录：[robots/robot-visualization](../../src/frontend/src/components/robots/robot-visualization/)。下表左列是基线，右列为导航模块职责。

|基线事实|改动位置与理由|
|---|---|
|`RobotVisualizationPage.tsx` 复用 `inspector` 片段，窄屏改用 Sheet；MainView 以 solutionId:robotId 为 key|在页面持有 `useNavigationControl`，在 `NavigationControlPanel` 后插入同级 `SiteObjectPanel`。抽屉卸载不触发停止。给 StageHeader 增加非空闲任务摘要和 Stop，不用另一个路由。|
|`styles/app.scss` 默认三列 300px / 自适应 / 344px，页面用 1100、760 两个断点|沿用原滚动容器、Carbon 主题 white/g100、Sheet 和面板结构。列表内部滚动，操作区不置于点表滚动容器中。|
|`components/MainView.tsx` 持有 sceneRef、指针捕获、平移、旋转、测距和截图合成|把点快照传入原实例，交互仲裁仍由 MainView 统一处理，禁止另建 canvas、相机或动画循环。|
|`render/SceneController.ts` 管理正交相机、RenderScheduler、GridMapLayer、PreviewMapLayer、RobotLayer 及 Marker 线段|增加 `NavigationPointsLayer`，不写原 Marker 缓存、不伪装成 DDS topic，不进入 `enabledTopics` 或持久化图层偏好。|
|`dds/decoders/gridMap.ts`、`render/layers/GridMapLayer.ts:58-76` 提供栅格原点、分辨率、尺寸与世界平面，不构成权威 vector 版本证明|只绑定已确认的 Global Map；Preview、CSpace、地图尺寸相同、列表第一张图均不能证明活动图身份。|
|`hooks/useVisualizationConnection.ts` 管理连接尝试、pagehide 与 close-page；[可视化服务](../../src/backend/src/services/robotVisualizationService.ts) 的 DIRECT 返回 sessionId=null，SSH 仅转发 10081|复用方案、机器人及当前连接尝试标识，仅用于创单校验。后台任务无浏览器租约。可视化握手成功不代表取得运动权限，不能让隧道关闭切断停机核实。|

```mermaid
flowchart LR
  V[Visualization WS 10081] -->|DDS samples| S[原 SceneController]
  S --> M[同一底图与相机]
  I[Inspector] <--> H[页面导航状态]
  M -->|仅选择草稿目标| H
  H -->|点快照与选择| S
  H <-->|REST / SSE| N[Studio 导航服务]
  N -->|点位与路线| A[Marie HTTP]
  N <-->|位姿 / 行为 / 取消与核实 / 载具参数| B[VRS gRPC]
  I <-->|目录与点位关联| O[Studio 对象服务]
  O <--> D[共享对象库 .site-objects/v1.json]
  O -->|冻结并校验到点动作| N
```

## 2. 地图绑定与绘制

**配准前置。** 后端从受信设备信息取得 `{deviceKey,vectorId,mapRevision,frame,unit}` 并验证该版本与当前可视化全局图对应。若无共同版本字段，必须补足设备提供的关联证据，不能根据前端传参自行认定。单位与坐标系一致时，点与机器人都直接用世界米坐标；不同坐标系只允许经验证的同版本变换。无法配准返回 `MAP_UNVERIFIED`，不绘点不运动。图层隐藏和活动图真的变化分开处理。

**坐标例。** 现有栅格平面中心为 `(ox + width × resolution / 2, oy + height × resolution / 2)`。原点 (−10,−5) m，分辨率 0.05 m，点 (1.25,−2.50) m 在从原点起的连续栅格位置 (225,50)。场景锚点仍为 (1.25,−2.50)，不再加原点、乘分辨率或按图片高度反转 Y。与同坐标机器人和 Marker 的投影偏差不得超过 1 CSS px。

**绘制与命中。** 点心按世界 XY 批量绘入原场景，层次高于底图，保留机器人和原 Marker 的可读性。跟随相机更新后，在同一渲染帧把锚点投影到视口；归一化坐标 `(u,v)` 转容器 CSS 坐标 `((u+1)W/2,(1-v)H/2)`。标签是 MainView 内与点心同源的透明交互层，不是第二张地图。只对名称开放指针命中，坐标和连线透传；截图沿用 MainView 合成流程加入可见标签，不含悬停提示、侧栏。禁止用设备像素比重复缩放 CSS 命中框。

**批量勾选**　`NavigationControlPanel` 在同一行左侧放置 Select all 原生复选框，右侧放置 Show points on map。`checkedIds` 对应当前全部有效点。无点时禁用复选框。全选时设置 `checked`，部分选中时用 DOM 的 `indeterminate` 显示横线，包括反选后仍为部分选中的情况。点击或空格切换全选与清空，按住 Shift 点击取当前有效点集合与已选集合的差集。鼠标悬停和无障碍说明提供反选提示。只调用 `control.edit` 更新多选草稿，不改变高亮、图层可见性或执行中的计划。

`useNavigationControl` 持有页面级 `showMapPoints`，新页面初始为 true。Show points on map 关闭时只给场景传空点数组，`NavigationPointsLayer` 释放几何、材质、聚合菜单和 DOM 标签。由于 WebGL 保留上次绘制的像素，`SceneController` 在点位从有到无时同步重绘一次，清掉旧点心、选中圈和目标圈。导出 PNG 时重新渲染，并在同一时刻采集可见标签和引线。列表、草稿、导航状态及底图可用性校验继续使用原数据。开关状态在同一个页面内保留，包括折叠 Inspector 和刷新点位。

裁剪视野外点；标签冲突优先目标、焦点、勾选、普通，先偏移加引线，再聚合并允许展开选名。偏移不移动点心。底图更新、缩放、拖动、旋转、Follow、resize 和主题变化均复用原调度；同帧更新标签命中区。Off、断连、清图或 dispose 清除命中、事件及绘制资源，不能清除非导航图层。

**手势优先级。** 测量、右键/Shift 旋转、多指、滚轮优先于名称。仅同一主指针在同一名称按下并释放、期间最大位移 ≤4 CSS px、无其他手势、版本未变才选点。超阈值交还原平移，pointercancel 或捕获丢失撤销候选。合并双击、拦截键盘重复。Enter 仅选点。

**选点与启动分离。** MainView 不持有发令回调。标签选中后只更新 focusedId 和 single 模式，不改 checkedIds、执行目标或候选单。列表在内部滚动到高亮行，不抢地图键盘焦点。可选性按点表有效性判断，不要求运动权限。Start navigation 是唯一提交入口，按当前草稿重新校验控制权、连接、地图和参数；已有任务时仅在此处请求替换。无控制权时只允许选择。删除 Live motion 文本、复选框、确认状态和复位逻辑。真机保留 Live robot 标识，不新增确认对话框。

## 3. 点位和计划数据流

1. On 或 Refresh 生成请求代次；用权威 vector 查询 Marie HTTP 10039 `GET /vectors`、`GET /vectors/{id}/collections/cell/items`，条件 `labels IS NOT NULL`，limit 1000，offset 递增，短页结束。整千再取一页，检测重复页与无进展。任何页异常均不发布半份快照。
2. 取 `properties.LocationYamlExporterGenID` 和 `properties.node.coordinates` 的有限 X/Y。保留原名与精度，按返回顺序合并完全相同的重复点，隔离同名异坐标和非法记录并汇总。点名只作纯文本；设备查询值必须按其过滤语法安全编码，不能表达时拒绝。点键由 vectorId 和原名组成，版本覆盖地图修订、顺序及未舍入坐标。
3. 返回时再次校验活动图与版本。页面以方案、机器人、连接代次、开关代次、最新请求序号过滤迟到结果。`points` 同时驱动点表和场景，`focusedId`、`checkedIds`、`activeTargetId` 分离。刷新失败保留同图旧层并锁定新建；图变立即移除。计划执行期间依靠变更通知或每段前重新验证，不能只等用户刷新。
4. 后端校验提交点都属于同一有效快照；单点取一个 ID，循环按服务端列表顺序冻结，随机只洗牌一次。循环只维护轮次和游标。每段取新鲜 `SlamRobotDevice /localization/current_pose`，用当前位置与目标 ID 请求 `POST /vectors/{id}/routes?mode=sync`，起点空间包含、终点精确匹配，策略 closest、偏好 fastest。返回路线写入 `REFERENCE_ROUTE`，以唯一 behaviorId 发送 `navigate_to_pose`。仅匹配结果码 0 才进入到点处理，待必要的参数写入受理后再推进一次。剩余距离为零不能触发动作。

### 协议适配与验证

- [Marie HTTP](../../src/backend/src/navigation/marie.ts) 将起终点过滤器放在 `pois` 中，策略和偏好放在顶层。起点采用 `S_CONTAINS(space, POINT(x y))`，终点用 CQL2 单引号文本等值匹配，拒绝无法安全表达的名称。响应必须为 successful 的 FeatureCollection，核对 overview、start 和 end 以及终点名称及未舍入坐标，一般按原始 JSON 下发。对接目标按第 9 节同步裁剪总览与节点。
- [VRS 编解码](../../src/backend/src/navigation/protobuf.ts) 内嵌导航所需的最小消息描述，不加载外部文件。端口 10066。Pivot 发布 Unix 秒级 `wall_time`，解码后的 `timestamp` 必须是有限正数，`crs_id` 可以为空，不能代替活动地图标识。每次取位姿独立订阅，当前位姿最多每 5 秒一次，订阅超时 7 秒。
- **位姿新鲜度**　gRPC 收到当前位姿帧时立即用后端 `performance.now()` 标记 `ReceivedPose.receivedAt`，模拟器遵循同一约定。控制器用本机单调时钟计算接收后耗时。等待第一帧的时间不计入 2 秒有效期。首次取位姿、单段对接及发令前复查都按同一接收时刻判断，允许 0 至 2000 ms（含）。设备 `timestamp` 不与后端时钟比较。接收耗时只衡量帧抵达后在 Studio 内停留的时间，定位状态与 DDS、VRS 坐标核对仍独立执行。
- [gRPC 通道](../../src/backend/src/navigation/vrs.ts) 区分反馈、终态和取消结果。只有匹配行为 ID、名称与结果类型的终态才允许解析结果码。类型完整的空成功载荷及仅含 Succeeded 的结果按 proto3 默认值 0 解码。缺失反馈距离显示未知。当前设备 GetBehavior 始终返回空，不能确认空闲或停车。发送复用刚核实的通道，禁止断线后自动重发。
- [隔离协议测试](../../src/backend/src/navigation/live.test.ts) 仅通过回环地址使用独立的 HTTP、gRPC 与 SSH 假服务，覆盖直接访问与本地转发。没有同步点位索引时，规划后再次读取完整点表与绑定，比较冻结计划中的全部点。模拟控制器还在替换前、后台定时检查和反馈时核对点位。

## 4. 后端契约

前缀 `/api/solutions/:solutionId/robots/:robotId/navigation`，与现有 `/visualization/session` 并列。后端按已登记信息解析实际目标，禁止客户端指定任意地址、端口、行为 ID、过滤表达式或路线。SSH 入口为 22 时直连，其余有效端口（含 10081）由 [NavigationChannels](../../src/backend/src/navigation/channels.ts) 自动建立独立回环转发。SSH 入口与机器人侧服务端口分别校验。机器人侧 10081 用于定位监视，禁止用作 Marie HTTP 或 VRS gRPC 目标。各端口和协议兼容性须通过机型验证。实现、构建、测试及部署均不得依赖临时样例目录或其代码。

|端点|输入及输出|
|---|---|
|GET `/points`|返回 `{vectorId,mapRevision,frame,unit,pointsVersion,bindingsVersion,points:[{id,name,x,y,objectId,bindingStatus}],warnings,canControl,reason}`。模拟返回 `simulated:true`。真机请求携带 X-Navigation-Sketch-Id 和 X-Visualization-Page，返回 sketchId，仅匹配登记会话时允许提交。单独传图号只能查看。|
|POST `/tasks`|`{pageInstanceId,requestId,expectedTaskId,pointsVersion,bindingsVersion,mode,pointIds,rounds?,retryCount?}`，真机另需 visualizationPageInstanceId，空闲 expectedTaskId=null；单点 single，循环 loop，随机 random。合法受理 202，返回状态与 acceptedTaskId。替换须同方案与机器人，expectedTaskId 匹配当前任务。|
|PUT `/points/:pointId/object`，GET / POST `/carrier`|关联、解除、载具写入和操作状态见[对象接口](navigation_vrs_and_carriers.md)。|
|POST `/stop`|同一登记项以 taskId、pageInstanceId 和 requestId 停止，幂等。无需原页面、点位快照或可视化连接。其他登记项 403，旧任务 409。|
|POST `/revoke`、`/verify`|前者使用 `pageInstanceId` 取消仍在提交中的单次请求，仅由主动 Stop 或 Off 触发。后者按原方案、机器人与 `taskId` 在原控制器核实，禁止通过新登记地址重定向。全局 `GET /api/navigation/alerts` 返回当前进程的未确认列表。|
|GET `/status` + SSE `navigation.status`|完整快照含方案、机器人、revision、任务/候选 ID、当前任务创建请求 `taskRequestId`、模式、状态、目标、序号、总点数、轮次、总轮数、剩余米数、原因与错误码。`usedObjectIds` 列出当前设备正在使用的对象 ID，包含待替换计划和未决写入，前端据此禁用编辑按钮。按设备过滤旧 revision，断流禁建并保留 Stop，重连先读完整状态。|

每份计划保存创建时的 `requestId`。状态快照的 `taskRequestId` 只关联当前任务，空闲无任务时为 null。替换期间，在候选真正启动前继续报告原任务的请求 ID。每次提交分配独立的 `pageInstanceId` 用于幂等及在途取消，`visualizationPageInstanceId` 对应当前可视化连接。服务端无导航 heartbeat、令牌或过期逻辑。页面创建、SSE 恢复和从浏览器缓存返回时获取完整状态。组件卸载、pagehide、SSE 异常和可视化掉线均不得发送 stop 或 revoke。关闭的页面不能迟到创单。已受理任务继续运行，包括重试和阶段切换。

校验操作者、方案归属、页面与设备；pageInstanceId 仅关联上下文，不是鉴权凭据。403 权限不足，409 被占用/版本失效/预期任务冲突，422 参数不合法，503 依赖不可用。相同请求 ID 同载荷返回原受理结果，异载荷拒绝。控制凭据不得记录到日志或持久化图层偏好。[服务](../../src/backend/src/services/navigation/service.ts)取消 `confirmLiveMotion` 和 `LIVE_CONFIRMATION_REQUIRED`，不替客户端补 true。仅接受本机同源、匹配登记会话且点位快照有效的创建请求。旧确认字段不得替代任何校验。其他控制端的互斥由现场保障。

## 5. 串行执行和安全停止

每个物理设备一个串行状态机，跨方案别名共用。网络操作异步返回，命令队列不能被规划或反馈流阻塞；用任务代次、段 ID 和 behaviorId 拒绝旧回调。每次发送前核对地图、联锁、定位、外部行为与停止标志，并在内存登记 behaviorId。若存在外部行为，禁止抢占或取消。

|当前状态 / 事件|处理与后继|
|---|---|
|Idle、Completed、Stopped、Failed / 有效提交|Starting，冻结计划，取位姿并规划；下发后 Running。失败按第 7 节分类。|
|Starting 已发送或 Running / 匹配结果|成功按第 9 节推进当前访问的下一阶段。明确失败按第 7 节进入 Retrying 或 Failed。取消进入 Stopped，通信结果不明进入 Stopping，不重发。|
|Retrying / 到时|校验原任务、访问、代次及准入条件，回 Starting，只重试失败阶段，导航失败时重新规划。|
|ApplyingCarrier / 参数返回|受理后才推进。拒绝或未知则 Failed，标记到点动作异常。未知需单独核实载具，禁止后续自动运动。|
|无需写入或写入受理 / 正常推进|下一点回 Starting，最后一点 Completed。保留最后一次载具操作的受理状态。|
|Starting、Running、Retrying / 有效替换 B|先校验 B，冻结 A，最多保留一个 B。进入 Stopping；更多创建返回 409。若 A 确定未发送，撤销规划即可。|
|Stopping / 已发送或可能已发送|独立调用 `CancelBehavior`，保留流并用 `GetBehavior` 辅助核实。ACCEPTED 只是受理。A 的迟到成功只可用于确认结束，不得推进。|
|Stopping / 已确认|匹配的终态或发送已落定且机型验证过的权威无活动证据，进入 Stopped。仅正常替换且 B 仍有效时重新校验，从最新位姿启动 B。|
|Stopping / 拒绝、断流、未知或建议 5 s 超时|Unconfirmed，销毁 B，锁定设备并告警。发送结果不明时一次空查询不解锁；重试只核实/停止原行为，迟到确认不恢复 B。|
|任何活动状态 / Stop、主动 Off、设备失联或地图失效|撤销重试计时器及未发的到点动作，已发参数写入按第 8 节收尾。清空候选，抢先阻止后续发送，执行停止流程。按提交 ID 撤销也要覆盖创建响应未到的窗口，拒绝迟到创建。|

关闭页面或普通切换方案仅释放页面登记和可视化资源。删除方案、删除或改绑机器人时停止原设备任务。运行中后端每 2 秒检查运动许可及同步点位索引。同一后端进程内，切页后仍可从全局告警核实原动作。Pino 记录任务、段、状态转移与脱敏原因。进程或网络故障不能保证停车，现场必须有独立急停手段。

正常退出进程时同时关闭监视隧道并请求导航停止。独立控制通道等待匹配终态或 5 秒停止超时。模拟和真机导航任务随进程结束。后端忽略旧版本留下的导航未决文件，启动时从空闲开始，不向真机发送取消请求。浏览器通过[共享 SSE 连接](sse-manager.md#64-frontend-single-shared-connection)识别进程。默认每 5 秒发送一次心跳，连续 15 秒没有心跳时主动重连。原生连接因 HTTP 500 等原因进入 `CLOSED` 后自动退避重试。此心跳仅检测事件流，不能判断机器人是否已停止。

- 浏览器 `open` 仅表示传输层已打开。有效 `connected` 事件到达后才执行重连同步。首个有效 `instanceId` 建立基准。同一进程更换 `clientId` 时，保留未决告警、任务及版本检查，查询当前状态和未决告警，依据匹配的终态解除告警。
- 确认 `instanceId` 变化时先通知重启，再触发一次同步。`NavigationControl` 清除旧任务、请求标识和提交状态，真机导航需重新打开可视化。`NavigationAlerts` 清空旧进程的版本表、未决记录和面板去重标识。两个订阅者随后分别从 `/status` 和 `/navigation/alerts` 加载当前数据，允许新进程从低版本开始。依靠请求序号与进程代次丢弃旧响应。恢复过程不自动重放任务、停车或核实请求。

共享 SSE 客户端记录后端实例变化次数。手动停止、撤销和 Retry stop 在异步等待前保存当前值，返回后及发出下一步请求前再次核对。离页会移除页面订阅，但不会影响此检查。载具面板查询同时校验可视化会话和导航同步序号。断流或下一次握手使上次的告警查询失效，已显示的告警保留。告警列表按 `no-store` 读取。

全局告警按方案、机器人、任务 ID 区分。页面收到的有效 HTTP 快照也参与核实，可补回错过的未确认事件或匹配的终态。提交尚无任务 ID 且撤销请求失败时，以方案、机器人和创建请求 ID 临时标记风险，只有 `taskRequestId` 匹配的任务才能接管该告警。相同实例内，只有对应任务的 Stopped、Completed 或 Failed 才解除记录，空列表、Idle、其他请求的终态均保留风险。其他方案的别名收到 `observer:true`，不重复生成告警。原地址已解绑时用 `alertOnly:true` 通知原任务的核实结果，不覆盖新设备的面板状态。

## 6. 真机现场验证

- 按当前机器人登记地址和 SSH 端口复用控制器。以 ThingId 或登记端点散列选择本机回环端口锁，跨本机实例保持到终态。冲突时报 DEVICE_BUSY。真机控制及核实使用独立 HTTP/gRPC 通道。
- 取点和控制通道共用可视化的 `ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS` 校验器。变量未设置或仅含空白时，导航首次尝试 SSH 连接会记录一次告警，随后按受信网络模式连接。配置 JSON 映射后，每次 SSH 握手都按登记的 `host:port` 核对 OpenSSH SHA256 指纹。空映射、缺少对应项或指纹不符均拒绝握手，不尝试直连。配置格式错误时后端启动失败。
- [LiveMonitor](../../src/backend/src/navigation/liveView.ts) 直连时使用登记 URL，SSH 时经导航专用的 10081 转发独立订阅 slam_pose，并核对设备实际 sketch_id 与本页快照。Marie 分页前后和每段执行前核实唯一 vector，mapRevision 包含 sketch 集合、图标识、可用的版本及数量字段。点表单独计算版本。该设备没有统一的底图版本号，现场须验证配准。
- DDS 坐标与 VRS 当前位姿相差超过 0.25 m 时拒绝规划。要求定位状态为真，DDS 或 VRS 定位状态中断超过 3 秒、定位丢失、急停按下、手动接管、地图变化时停止。急停和手动接管订阅报告变化事件，初始条件由现场核实。Studio 设定 5 秒停止核实期限。
- 经设备源码核对，VRS 默认 INSERT_FRONT 会取消当前行为。Studio 明确提交 BehaviorRequestExecutionMode=BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE，保留原设备状态机的准入检查。GetBehavior 在当前固件没有填充返回值。非空外部反馈会阻止下发，空消息不构成互斥或停车证据。禁止与其他调度源并行使用。取消按行为 ID，只能取消设备当前行为，排队中的请求可能晚启动。停止未知时保留锁和告警，迟到反馈触发原 ID 的再次停止，迟到终态不得恢复候选。
- 同一进程内收到匹配终态后自动清除未决锁。设备断流且不能查询终态时需现场处置。后端重启后，真机开始新导航前应在现场核实设备空闲且无排队任务，再重新打开可视化以登记会话。按 NAV-HW-01 独立验收。

## 7. 失败诊断与逐点重试

[控制器](../../src/backend/src/services/navigation/controller.ts)负责唯一计时器。前端只显示后端快照，SSE 重连和切换抽屉都不能启动重试。保留原有停止核实代次，另设 `attemptNumber`，不能复用取消计数器。

- `retryCount` 缺省 3，显式 0 保留。上限 10，前后端均拒绝 null、字符串、负数、非整数及越界值。首次尝试从 1 开始。每次访问由 `taskId + round + cursor` 标识，冻结目标、顺序、关联对象版本和 N。仅推进到下一次访问才复位。
- 扩展 `/status` 与 `navigation.status` 为相同快照。增加 `retryCount, attemptNumber, retryAt, failures[], arrivalObject, carrierWrite`。`retryAt` 为后端 UTC 截止时间，非等待态为空。每次失败记录 `{pointId, pointName, round, cursor, attemptNumber, stage, source, code, message, retryable, at}`。每次尝试至多一条失败，仅保留本次访问的最多 N+1 条失败，连续循环不累积历史。最终原因取最后一次失败，成功不继续显示 Failed。保留现有 `reason/errorCode` 供旧客户端摘要使用。
- 在 [protobuf.ts](../../src/backend/src/navigation/protobuf.ts) 校验 ID、行为名及类型后将 `Outcome.message` 随 `errorCode` 送入 DeviceEvent，贯穿 VRS、模拟器、控制器和 SSE。保持空成功载荷的 proto3 兼容性。设备非零码附脱敏文本，空白或通用失败句转为码表说明或“设备未提供详细原因”。9001 对应行为树加载失败，9002 对应坐标变换失败，9003 对应设备报告的导航超时，9004 对应取消。客户端等不到结果与设备返回明确超时终态分开处理。Marie 只取允许的错误字段和 HTTP 状态。禁止在 UI、日志透出响应体、口令、令牌、地址凭据或调用栈。去控制字符、截断至 512 字符，按纯文本显示。
- 先排除迟到事件、取消、失去控制或缺少终态证据的情形。每次确认的失败都写入记录，包括最后一次。仅在下表允许且 `attemptNumber ≤ retryCount` 时进入 Retrying。等待 1、2、4 秒，此后固定 4 秒。等待期间继续监视设备、允许 Stop。到时在设备串行队列内核验代次，旧回调一律丢弃。清空旧距离、更新尝试序号、重读当前位姿和路线，每次真正下发使用新 behaviorId。重试过程中不得重发上一段到点动作。

|事件|处理|
|---|---|
|未发运动命令，Marie 路线计算暂时超时、服务临时不可用或明确无可行路径，且地图、连接与联锁仍有效|可重试规划。不能将所有 `MARIE_REQUEST_FAILED` 视为暂时错误，适配层先区分状态、超时与非法响应。|
|匹配、已结束的导航失败，原因明确为路径搜索无解、无有效路径、等待全局 CSpace 超时、需重新规划，或收到行为自身的超时终态 9003|按 N 重试。当前 VRS 以 9000 合并多种结果，按[已核实的诊断](navigation_vrs_and_carriers.md)精确分类。未来有结构化原因时优先使用。|
|达到上限，或配置无效、拒绝准入、设备忙、预检异常、未知原因无法确认可重试|直接 Failed，保留本次实际原因和次数，解释未重试原因。禁止只按 9000 一律重试。|
|取消 9004、Stop、Off、替换、设备失联、急停、人工接管、定位丢失、地图改变|撤销计时器，按既有停止流程处理。没有未决行为时不伪造取消请求，不能自动续跑。|
|发送后断流、错 ID、无效载荷、结果超时|不能推断任务已结束。拒绝不匹配事件，失去终态证据走 Stopping / Unconfirmed。Retry stop 仅核实旧行为。|
|已经到点，载具参数写入失败|阶段为 `arrival`，显示“已到点”及参数失败原因，不能把重复导航当作重试写入。|

## 8. 到点动作与停止竞态

1. 创建和替换时服务端按 `pointsVersion + bindingsVersion` 一次读取并校验所有选中点。关联版本包含引用对象的修订。编辑自定义对象后刷新相关点表，其他页面持旧版本提交时返回 BINDINGS_CHANGED。计划保存不可变的 `none / set(objectId, revision, payload) / clear`。载具版本缺失、参数不合格或固件不兼容返回 409/422，指出点名，原任务不受影响。充电桩按第 9 节对接，其他设施只展示关联。
2. 收到匹配成功终态并清除内存中的 behaviorId 后，再检查所有权、停止标志和地图。按访问 ID 消费一次成功事件。动作序列按第 9 节执行，参数阶段进入 ApplyingCarrier，持原设备锁和通道，调用与手动操作相同的[载具服务](navigation_vrs_and_carriers.md)。状态显示目标、设置或清空、对象名。末点也必须等待。
3. 只有明确受理且本计划仍可继续时才移动游标或完成。下一次访问即使同点也独立处理。等待期间禁替换和手动写入。Stop 立即阻断后续运动，未发的参数作废，已发的 RPC 等待有界响应。迟到受理仅更新该次写入记录，不能再推进。若已停止，保持 Stopped 并另示参数结果，不能显示“已回滚”。
4. 参数发送前持久化 `deviceKey + operationId + taskId + round + cursor + 目标模型版本` 和未决状态。服务崩溃、响应缺失或超时保留“写入未确认”，锁定该设备的新运动，重启不重放。操作员核实原设备和旧请求已结束后可明确重新设置或清空以消除不确定性。不得拿空查询、旧轮廓或新的设备登记地址解除锁。

```mermaid
sequenceDiagram
    participant C as Studio 控制器
    participant V as VRS
    participant A as 算法服务
    C->>V: 导航到 A 前一节点
    V-->>C: 导航成功
    C->>V: Dock，成功后 Lift
    V-->>C: Lift 成功
    C->>V: 暂存 A 关联的 Cart
    V-->>C: successful
    C->>V: 导航到 B
    V->>A: SetStorageParameters 同步 Cart
    V-->>C: B 路径失败
    C->>C: 等待并重新规划 B
    C->>V: 新行为 ID 重试 B
    V->>A: 再次同步已有 Cart 参数
    V-->>C: B 成功
    C->>V: B 关联 Empty，先 Unlift
    V-->>C: Unlift 成功
    C->>V: 暂存清空
    V-->>C: successful
    C->>V: Undock 使用原载具感知
    V->>A: SetStorageParameters 同步 Empty
    V-->>C: Undock 成功
    C->>C: 任务完成，观测独立展示
```

## 9. 后端分阶段访问

任务、轮次、点序保持不变。`phase` 表示当前动作，`state` 表示 Starting、Running、Retrying 等状态。每个动作单独分配 behaviorId，持久化后才发送。控制器按任务、当前阶段、行为 ID 及结果类型接收一次终态，重复、乱序和无关反馈均不推进。停止、设备联锁和未确认处理沿用第 5 节。关闭网页不打断任何阶段。Dock、Undock 和升降结果以独立的 success 字段判断，false 且错误码为 0 表示失败原因未知。保留原码，优先显示设备文本，否则按行为对应的错误枚举解释。可恢复的对接、脱离失败按 1、2、4 秒等待，最多四次执行，与导航 N 分开。取消、无终态、联锁异常和非法输入不重发。

|阶段|VRS 行为及判据|
|---|---|
|Navigate|`navigate_to_pose`。出发先核对同设备、同图冻结的全部充电桩，含未勾选点。仅按距离判定，不读取充电状态。定位与一桩距离 ≤ 1.0 m 先进入离桩，多桩重叠阻止执行。|
|Dock / Dock to charge|`dock_to_cage` / `dock_to_charger`，DockBehavior 使用原终点位姿及 dock_info，每次发令附带 `REFERENCE_ROUTE`。Nautilus 按该路由和当前位姿选择预对位点，必要时先移动和调整朝向。|
|Lift / Unlift|均为 `lift`，LiftBehavior 和属性 `verticalState=TOP / BOTTOM`。成功后才暂存载具或清空。|
|Undock / Undock from charge|`undock_from_cage` / `undock_from_charging_station`，UndockBehavior 使用保留的原载具或充电桩 dock_info。|
|Verify departure|当前 VRS 的 `undock_from_charging_station.xml` 失败分支也走成功节点。收到匹配的离桩成功终态后记录本机单调时刻，另开一次位姿订阅。本机接收时刻早于复核开始或帧无效时阻止后续导航。仍在原桩 1.0 m 范围内按离桩失败重试。没有新鲜证据时不发导航，不盲重发。|

Marie 的 `features` 由 overview、start、segment 和 end 组成。按 Nautilus 的 route_helper 规则核对含 node 的 Cell 和 LineString 坐标。将已校验路线拆为两份。导航路线删除末段，前一有效节点改为 end。对接路线的 LineString 保留末两个坐标，将分界节点标为 start，保留其后的无节点 Cell、原 end、方向和几何。将对接路线存入本次 Dock 动作，首次与重试均携带，不重复发送已走过的路段。仅一段时，规划位姿及首次对接下发前重新获取的位姿均须距其起点 ≤ 0.25 m，才可跳过导航并将原始单段路由交给 Dock，否则失败。拒绝错位、畸形及无有效末段的路线。对接坐标沿用原点，朝向采用原 end 的 interactive_dir 加算法默认 fix_direction 3.14，缺省时从末段方向推导。现场核对设备配置。

载具使用 four_leg_cart 四腿感知，桩使用 v_shape 折线。无感知载具全程导航后直接设置。按设备保存最近一次明确受理的载具及脱离所需感知，拒绝写入不覆盖，清空前保留本次访问副本。Empty 仅在已知有感知时降下及脱离，顺序为降下、清空、脱离。未知写入须人工核实。门闸、电梯、其他和未关联点不触发这些动作。
