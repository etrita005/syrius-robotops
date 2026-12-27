# Robot Visualization 导航控制软件设计

基线 `33a5cda`。本文是对[现有可视化设计](robot_visualization_design.md)的增量设计。[需求](../requirements/robot_navigation_requirements.md) · [界面](../ui-ux/solution-management/robots/robot-visualization/navigation/index.md) · [测试](../test/robot_navigation_test.md)

**实现边界**　`--mock` 仅使用 Simulator。普通模式由可视化服务为 DIRECT 和 SSH 会话登记本机页面、方案、机器人、设备地址及服务端生成的监视 URL。取点只读取 Marie 并保存本页快照，不申请控制权。创单时使用该快照和服务端登记的信息，在发令前独立订阅设备的定位和安全状态，详见第 6 节。

## 1. 源码核对与修改边界

前端相对目录：[robots/robot-visualization](../../src/frontend/src/components/robots/robot-visualization/)。下表左列是基线，右列为导航模块职责。

|基线事实|改动位置与理由|
|---|---|
|`RobotVisualizationPage.tsx:120-129,214-239,306-314` 复用 `inspector` 片段，窄屏改用 Sheet；MainView 以 solutionId:robotId 为 key|在页面持有 `useNavigationControl`，只插入一次 `NavigationControlPanel`。抽屉卸载不触发停止。给 StageHeader 增加非空闲任务摘要和 Stop，不用另一个路由。|
|`styles/app.scss` 默认三列 300px / 自适应 / 344px，页面用 1100、760 两个断点|沿用原滚动容器、Carbon 主题 white/g100、Sheet 和面板结构。列表内部滚动，操作区不置于点表滚动容器中。|
|`components/MainView.tsx` 持有 sceneRef、指针捕获、平移、旋转、测距和截图合成|把点快照传入原实例，交互仲裁仍由 MainView 统一处理，禁止另建 canvas、相机或动画循环。|
|`render/SceneController.ts` 管理正交相机、RenderScheduler、GridMapLayer、PreviewMapLayer、RobotLayer 及 Marker 线段|增加 `NavigationPointsLayer`，不写原 Marker 缓存、不伪装成 DDS topic，不进入 `enabledTopics` 或持久化图层偏好。|
|`dds/decoders/gridMap.ts`、`render/layers/GridMapLayer.ts:58-76` 提供栅格原点、分辨率、尺寸与世界平面，不构成权威 vector 版本证明|只绑定已确认的 Global Map；Preview、CSpace、地图尺寸相同、列表第一张图均不能证明活动图身份。|
|`hooks/useVisualizationConnection.ts` 管理连接尝试、pagehide 与 close-page；[可视化服务](../../src/backend/src/services/robotVisualizationService.ts) 的 DIRECT 返回 sessionId=null，SSH 仅转发 10081|复用方案、机器人及当前连接尝试标识，但另建导航控制租约。可视化握手成功不代表取得运动权限，不能让隧道关闭切断停机核实。|

```mermaid
flowchart LR
  V[Visualization WS 10081] -->|DDS samples| S[原 SceneController]
  S --> M[同一底图与相机]
  I[Inspector] <--> H[页面导航状态]
  M -->|仅选择草稿目标| H
  H -->|点快照与选择| S
  H <-->|REST / SSE| N[Studio 导航服务]
  N -->|点位与路线| A[Marie HTTP]
  N <-->|位姿 / 行为 / 取消与核实| B[VRS gRPC]
```

## 2. 地图绑定与绘制

**配准前置。** 后端从受信设备信息取得 `{deviceKey,vectorId,mapRevision,frame,unit}` 并验证该版本与当前可视化全局图对应。若无共同版本字段，必须补足设备提供的关联证据，不能根据前端传参自行认定。单位与坐标系一致时，点与机器人都直接用世界米坐标；不同坐标系只允许经验证的同版本变换。无法配准返回 `MAP_UNVERIFIED`，不绘点不运动。图层隐藏和活动图真的变化分开处理。

**坐标例。** 现有栅格平面中心为 `(ox + width × resolution / 2, oy + height × resolution / 2)`。原点 (−10,−5) m，分辨率 0.05 m，点 (1.25,−2.50) m 在从原点起的连续栅格位置 (225,50)。场景锚点仍为 (1.25,−2.50)，不再加原点、乘分辨率或按图片高度反转 Y。与同坐标机器人和 Marker 的投影偏差不得超过 1 CSS px。

**绘制与命中。** 点心按世界 XY 批量绘入原场景，层次高于底图，保留机器人和原 Marker 的可读性。跟随相机更新后，在同一渲染帧把锚点投影到视口；归一化坐标 `(u,v)` 转容器 CSS 坐标 `((u+1)W/2,(1-v)H/2)`。标签是 MainView 内与点心同源的透明交互层，不是第二张地图。只对名称开放指针命中，坐标和连线透传；截图沿用 MainView 合成流程加入可见标签，不含悬停提示、侧栏。禁止用设备像素比重复缩放 CSS 命中框。

裁剪视野外点；标签冲突优先目标、焦点、勾选、普通，先偏移加引线，再聚合并允许展开选名。偏移不移动点心。底图更新、缩放、拖动、旋转、Follow、resize 和主题变化均复用原调度；同帧更新标签命中区。Off、断连、清图或 dispose 清除命中、事件及绘制资源，不能清除非导航图层。

**手势优先级。** 测量、右键/Shift 旋转、多指、滚轮优先于名称。仅同一主指针在同一名称按下并释放、期间最大位移 ≤4 CSS px、无其他手势、版本未变才选点。超阈值交还原平移，pointercancel 或捕获丢失撤销候选。合并双击、拦截键盘重复。Enter 仅选点。

**选点与启动分离。** MainView 不持有发令回调。标签选中后只更新 focusedId 和 single 模式，不改 checkedIds、租约、执行目标或候选单。列表在内部滚动到高亮行，不抢地图键盘焦点。可选性按点表有效性判断，不要求运动权限。Start navigation 是唯一提交入口，按当前草稿重新校验控制权、连接、地图和参数；已有任务时仅在此处请求替换。无控制权时只允许选择。真机每次启动前都需勾选现场确认，刷新、编辑、提交和退出时复位。

## 3. 点位和计划数据流

1. On 或 Refresh 生成请求代次；用权威 vector 查询 Marie HTTP 10039 `GET /vectors`、`GET /vectors/{id}/collections/cell/items`，条件 `labels IS NOT NULL`，limit 1000，offset 递增，短页结束。整千再取一页，检测重复页与无进展。任何页异常均不发布半份快照。
2. 取 `properties.LocationYamlExporterGenID` 和 `properties.node.coordinates` 的有限 X/Y。保留原名与精度，按返回顺序合并完全相同的重复点，隔离同名异坐标和非法记录并汇总。点名只作纯文本；设备查询值必须按其过滤语法安全编码，不能表达时拒绝。点键由 vectorId 和原名组成，版本覆盖地图修订、顺序及未舍入坐标。
3. 返回时再次校验活动图与版本。页面以方案、机器人、连接代次、开关代次、最新请求序号过滤迟到结果。`points` 同时驱动点表和场景，`focusedId`、`checkedIds`、`activeTargetId` 分离。刷新失败保留同图旧层并锁定新建；图变立即移除。计划执行期间依靠变更通知或每段前重新验证，不能只等用户刷新。
4. 后端校验提交点都属于同一有效快照；单点取一个 ID，循环按服务端列表顺序冻结，随机只洗牌一次。循环只维护轮次和游标。每段取新鲜 `SlamRobotDevice /localization/current_pose`，用当前位置与目标 ID 请求 `POST /vectors/{id}/routes?mode=sync`，起点空间包含、终点精确匹配，策略 closest、偏好 fastest。返回路线写入 `REFERENCE_ROUTE`，以唯一 behaviorId 发送 `navigate_to_pose`。仅匹配结果码 0 推进一次；剩余距离为零不是成功。

### 协议适配与验证

- [Marie HTTP](../../src/backend/src/navigation/marie.ts) 将起终点过滤器放在 `pois` 中，策略和偏好放在顶层。起点采用 `S_CONTAINS(space, POINT(x y))`，终点用 CQL2 单引号文本等值匹配，拒绝无法安全表达的名称。响应必须为 successful 的 FeatureCollection，核对 overview、start 和 end 以及终点名称及未舍入坐标，按原始 JSON 下发。
- [VRS 编解码](../../src/backend/src/navigation/protobuf.ts) 内嵌导航所需的最小消息描述，不加载外部文件。端口 10066。Pivot 发布 Unix 秒级 wall_time，crs_id 可以为空，不能代替活动地图标识。当前位姿最多每 5 秒一次，订阅超时 7 秒，发令前再次校验年龄为 0 至 2 秒。
- [gRPC 通道](../../src/backend/src/navigation/vrs.ts) 区分反馈、终态和取消结果。只有匹配行为 ID、名称与结果类型的终态才允许解析结果码。类型完整的空成功载荷及仅含 Succeeded 的结果按 proto3 默认值 0 解码。缺失反馈距离显示未知。当前设备 GetBehavior 始终返回空，不能确认空闲或停车。发送复用刚核实的通道，禁止断线后自动重发。
- [隔离协议测试](../../src/backend/src/navigation/live.test.ts) 仅通过回环地址使用独立的 HTTP、gRPC 与 SSH 假服务，覆盖直接访问与本地转发。没有同步点位索引时，规划后再次读取完整点表与绑定，比较冻结计划中的全部点。模拟控制器还在替换前、续租和反馈时核对点位。

## 4. 后端契约

前缀 `/api/solutions/:solutionId/robots/:robotId/navigation`，与现有 `/visualization/session` 并列。后端按已登记信息解析实际目标，禁止客户端指定任意地址、端口、行为 ID、过滤表达式或路线。直连和 SSH 分别提供 HTTP/gRPC 通道；SSH 单独管理回环转发及生命周期，不能把 10081 当作导航端口。各端口和协议兼容性须通过机型验证。实现、构建、测试及部署均不得依赖临时样例目录或其代码。

|端点|输入及输出|
|---|---|
|GET `/points`|返回 `{vectorId,mapRevision,frame,unit,pointsVersion,points:[{id,name,x,y}],warnings,canControl,reason}`。模拟返回 `simulated:true`。真机请求携带 X-Navigation-Sketch-Id 和 X-Visualization-Page，返回 sketchId，仅匹配登记会话时允许提交。单独传图号只能查看。|
|POST `/tasks`|`{pageInstanceId,requestId,expectedTaskId,pointsVersion,mode,pointIds,rounds?}`，真机另需 visualizationPageInstanceId 和 confirmLiveMotion=true，空闲 expectedTaskId=null；单点 single，循环 loop，随机 random。合法受理 202，返回 taskId、状态及本页独占的控制租约凭证；替换调用须验证旧租约。|
|POST `/heartbeat`|携带页面、控制代次和租约证明；建议每 2 s 续租，8 s 未续失效。读取、监视 WS 与原隧道心跳均不能续控制租约。|
|POST `/stop`|当前任务或待替换任务 ID、页面、requestId、原因及所有者证明。幂等，返回停止进展，不依赖点位接口或可视化 sessionId。允许在租约失效后经授权核实原未决行为。|
|POST `/revoke`、`/verify`|前者使用 `pageInstanceId` 撤销整页控制代次，覆盖尚未收到创建响应时的退出。后者按原方案、机器人与 `taskId` 在原控制器核实，禁止通过新登记地址重定向。全局 `GET /api/navigation/alerts` 返回未确认列表。|
|GET `/status` + SSE `navigation.status`|完整快照含方案、机器人、revision、任务/候选 ID、模式、状态、目标、序号、总点数、轮次、总轮数、剩余米数、原因与错误码。事件不含租约凭证。按设备过滤旧 revision，断流禁建并请求停止，重连先读完整状态。|

校验操作者、方案归属、页面与设备；pageInstanceId 仅关联上下文，不是鉴权凭据。403 权限不足，409 被占用/版本失效/预期任务冲突，422 参数不合法，503 依赖不可用。相同请求 ID 同载荷返回原受理结果，异载荷拒绝。控制凭据不得记录到日志或持久化图层偏好。仅接受本机同源且匹配登记会话的现场确认。其他控制端的互斥由现场保障。

## 5. 串行执行和安全停止

每个物理设备一个串行状态机，跨方案别名共用。网络操作异步返回，命令队列不能被规划或反馈流阻塞；用任务代次、段 ID 和 behaviorId 拒绝旧回调。每次发送前核对地图、联锁、定位、租约、外部行为与停止标志，持久化未决记录后再发。若存在外部行为，禁止抢占或取消。

|当前状态 / 事件|处理与后继|
|---|---|
|Idle、Completed、Stopped、Failed / 有效提交|Starting，冻结计划，取位姿并规划；下发后 Running。明确下发前失败进入 Failed。|
|Running / 匹配结果|成功且有下一段回 Starting，最后一段成功 Completed；明确失败 Failed，保留失败点与原因。通信结果不明进入 Stopping，不重发。|
|Starting、Running / 有效替换 B|先校验 B，冻结 A，最多保留一个 B。进入 Stopping；更多创建返回 409。若 A 确定未发送，撤销规划即可。|
|Stopping / 已发送或可能已发送|独立调用 `CancelBehavior`，保留流并用 `GetBehavior` 辅助核实。ACCEPTED 只是受理。A 的迟到成功只可用于确认结束，不得推进。|
|Stopping / 已确认|匹配的终态或发送已落定且机型验证过的权威无活动证据，进入 Stopped。仅正常替换且 B 仍有效时重新校验，从最新位姿启动 B。|
|Stopping / 拒绝、断流、未知或建议 5 s 超时|Unconfirmed，销毁 B，锁定设备并告警。发送结果不明时一次空查询不解锁；重试只核实/停止原行为，迟到确认不恢复 B。|
|任何活动状态 / Stop、Off、离开、失联或地图失效|清空候选，抢先阻止后续发送，撤销控制代次并走停止流程。按页面撤销也要覆盖创建响应未到的窗口，拒绝迟到创建。|

Disconnect、页面失效、pagehide 及返回列表在现有连接清理前发出导航撤销；后端将关闭页面事件与导航页面代次关联，丢包由租约兜底。控制链路保留到核实完成，不阻塞原 WS 关闭。全局告警按设备保留，切页或重启后凭未决记录重新核实，不恢复计划。Pino 记录任务、段、状态转移与脱敏原因。进程或网络故障不能保证停车，现场必须有独立急停手段。

退出进程时同时关闭监视隧道并请求导航停止。独立控制通道等待匹配终态或 5 秒停止超时，未确认记录保留在磁盘。重启模拟后端只重建待核实的行为，核实不恢复原计划。全局告警按方案、机器人、任务 ID 区分。其他方案的别名收到 `observer:true`，不重复生成告警。原地址已解绑时用 `alertOnly:true` 通知原任务的核实结果，不覆盖新设备的面板状态。

## 6. 真机现场验证

- 按当前机器人登记地址和 SSH 端口复用控制器。以 ThingId 或登记端点散列选择本机回环端口锁，跨本机实例保持到终态。冲突时报 DEVICE_BUSY。真机控制及核实使用独立 HTTP/gRPC 通道，非 22 端口须配置可信 SSH 主机指纹。
- [LiveMonitor](../../src/backend/src/navigation/liveView.ts) 使用登记的 WebSocket URL 独立订阅 slam_pose，并核对设备实际 sketch_id 与本页快照。Marie 分页前后和每段执行前核实唯一 vector，mapRevision 包含 sketch 集合、图标识、可用的版本及数量字段。点表单独计算版本。该设备没有统一的底图版本号，现场须验证配准。
- DDS 坐标与 VRS 当前位姿相差超过 0.25 m 时拒绝规划。要求定位状态为真，DDS 或 VRS 定位状态中断超过 3 秒、定位丢失、急停按下、手动接管、地图变化时停止。急停和手动接管订阅报告变化事件，初始条件由现场核实。2/8 秒续租与 5 秒停止等待由 Studio 管理。
- 经设备源码核对，VRS 默认 INSERT_FRONT 会取消当前行为。Studio 明确提交 BehaviorRequestExecutionMode=BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE，保留原设备状态机的准入检查。GetBehavior 在当前固件没有填充返回值。非空外部反馈会阻止下发，空消息不构成互斥或停车证据。禁止与其他调度源并行使用。取消按行为 ID，只能取消设备当前行为，排队中的请求可能晚启动。停止未知时保留锁和告警，迟到反馈触发原 ID 的再次停止，迟到终态不得恢复候选。
- 重启时通过原登记端点恢复未决告警和行为 ID，不恢复计划。只在匹配终态后自动清除未决锁。设备断流且不能查询终态时需现场处置，按 NAV-HW-01 独立验收。
