# 机器人建图软件设计

**实现状态**　已完成模拟回归及 systemd 237 静止真机验证。对应[需求规格](../requirements/robot_mapping_requirements.md)、[测试用例](../test/robot_mapping_test_cases.md)和[界面规格与渲染图](../ui-ux/solution-management/robots/robot-mapping/ui_ux_spec.md)。下文区分本地源码已验证的行为、Studio 实现与现场验收目标。移动采集、非空 Marker 及长时间断网仍需专机验收。

## 1. 设计依据

基线为 RobotOps `e36d727`、本地 `alpha2/movebase-all-lite/src/` 下的各子仓库和用户提供的 `mapping-scripts.zip`。下表的机器人源码路径相对该 `src/`。发布前需用目标固件复核，尤其是桥接配置、时间单位及工具提权条件。

| 证据 | 直接影响 |
| --- | --- |
| `service/eProsima/integration_service_meta` b6d5c49，`deploy/opt/cosmos/usr/integration_service/fastdds_websocket.yaml` 和同目录 `idl/slam/` | 10081 已桥接所需 Topic。MapAndPath 带 PNG、尺寸、原点、分辨率和路径。MarkerPoseArray 只有 Pose3d 数组，桥接器会重放最近快照。 |
| `nav2/davinci` e938c50，`src/ui_supporter/ui_supporter.cc`、`src/feature_drawing.cc`、`src/communication/fastdds/fastdds_data_transfer.cc` | 局部窗口由近期关键帧生成，全局预览按优化后的关键帧重绘。两者均写 `session_id=0`，分别递增图号。建图时额外发布世界系 Marker，启动时尝试清空旧快照。 |
| `basic/engine_data/features_data` d2001e0，`include/features_data/{grid2d,gridmap2d,image_file}.h`、`src/gridmap2d.cc` | 左下角为原点。PNG 编码按高 Y 到低 Y 写入，灰度 150 表示未探索，255 空闲，0 障碍，100 灰区。 |
| `nav2/pivot` d9f22b3，`src/communication/fastdds_data_transfer.cc`、`include/pivot/communication/dbus/pivot_server.h` | `CurrentPoseComing` 发高频位姿及采样时间。这个时钟与构图消息中的墙钟不同。过滤点云中的位姿是增量。 |
| `sensor_pretreater/laser_pretreater` 11fa4c5 的 `src/laser_pretreater{,_impl}.cc` 与 `service/player_engine_daemon` 7de62e6 的 `src/publisher/fastdds_publisher.cc` | 默认 `output_increment_coordinate=false`，合并扫描时应用参考车体位姿的逆变换。点云外层时间戳来自参考帧，嵌套 pose 为前后帧增量。 |
| `nav2/picasso` 81364d8，`interface/dbus/picasso.xml`、`src/sm/mapping_state_controller.cc`、`include/picasso/{server/picasso_dbus_server,grpc/picasso_client}.h` | 状态机可能转入 Exception 但 D-Bus 仍回 200。停止期间持锁等待计算完成，状态查询也取同一把锁。接口返回的两个 URI 是常量，不能证明文件存在。 |
| 同仓 `src/picasso_engine.cc` 的 `SaveMap` 与 `nav2/slam/laser_slam/include/laser_slam/map_render.h` | 先写 PreviewMap.png，再提交 sketch、删除旧 ZIP 并压缩。打包失败有日志，不能据此推定状态机会报错。路径可由启动参数覆盖。 |

附件 ZIP 的 SHA-256 为 `9871cbfa83cc399faea163a5856add7e1b934912e759f340c8b58891fae59759`。已静态比对内部 `SHA256SUMS` 全部 14 项和 ELF 架构（AArch64）。这验证了本次分析的输入一致性。发布信任来自 Studio 审核后固定的清单。附件 README、历史补丁及回放脚本仅作分析资料，不作为自动化操作指令。

## 2. 组件与连接

```mermaid
flowchart LR
    R[RobotsView] --> M[RobotMappingPage]
    M -->|同源 REST| H[MappingRoutes]
    H --> B[MappingService]
    B -->|操作快照与修订号| J[(工作站操作记录)]
    B -->|SSE 通知| M
    B -->|ssh2 exec / SFTP| S[机器人 SSH]
    S -->|准备| K[已校验的准备脚本与工具]
    K --> P[本机 D-Bus / gRPC]
    S -->|开始和结束| D[Picasso 本机 D-Bus]
    S -->|按基线恢复| V[现有 VRS 服务]
    M -->|申请页面会话| T[可视化传输服务]
    T -->|非 22| F[SshTunnelManager]
    M -->|非 22 访问本地回环| F
    F -->|forwardOut| I[Integration Service 10081]
    M -->|22 只读 WS| I
```

- 在 [RobotsView](../../src/frontend/src/components/robots/RobotsView.tsx) 两处共用 `mappingButton`。在 [App](../../src/frontend/src/App.tsx) 将目标扩展成含 `mapping?: boolean` 的独立页面，按需加载。复用机器人信息 hook、失效处理与 Studio 主题，监视会话补充 ThingId。分离获取最新机器人信息和在途操作的原目标，禁止把旧命令发往新地址。
- 抽取 [RobotVisualizationService](../../src/backend/src/services/robotVisualizationService.ts) 的只读传输会话逻辑。现有 `onPageOpen` 会登记导航权限，建图会话必须绕开此回调。由后端路由指定用途，按用途和页面 UUID 隔离关闭与续租。建图页不加载导航控制器。
- **返回入口**　与 robot_visualization 复用 [BackToRobotsButton](../../src/frontend/src/components/robots/BackToRobotsButton.tsx)，在页头末尾显示 Carbon 小号 ghost 按钮与左箭头。页面各自处理离开逻辑。存在建图模式或操作在途时先确认，取消后原页面与轮次不变。确认离开仅关闭监视会话。
- **监视**　SSH 端口为 22 时，浏览器直连 `ws://<address>:10081`。其他端口（包括 10081）走 [SshTunnelManager](../../src/backend/src/services/sshTunnelManager.ts)，工作站 `127.0.0.1:10081` 优先、忙则分配空闲端口，转发至远端 `127.0.0.1:10081`。只使用返回的 URL。心跳 10 s，租约 90 s，离页释放。连接失效时关闭旧页面会话，5 s 后新建会话并重连，也可手动连接。直连与转发均只发 subscribe / unsubscribe。隧道 READY 表示 SSH 与本地监听已就绪。浏览器接入后才调用 forwardOut 打开到机器人回环 10081 的通道。WS 已连接仍需单独检查采集状态和各图层的最后更新时间。
- **控制和文件**　无论是否直连 WS，后端都用记录的 address、port 和配置凭据建立独立 SSH 连接。准备脚本在机器人本机访问 system D-Bus 和回环 gRPC。开始和结束由 SSH 启动的独立会话直接调用 Picasso 的 D-Bus 方法，文件走 SFTP。无需转发四个 gRPC 端口、D-Bus、Caddy、Marie 或 VRS。断开画面不会掐断保存。若未来改由工作站访问本机专属 RPC，应另设后端持有的转发。
- **资源寿命**　页面持有监视会话，工作站持有建图模式和每次操作，Picasso 持有采集状态。三个寿命独立。关闭 Solution 释放页面资源，后台作业继续，重进取快照。仅修改别名不改变目标。修改端点和删除机器人或 Solution 按正常流程提交，提交成功后清理本地建图记录，详见第 4.3 节。

## 3. 建图场景与坐标计算

### 3.1 只订阅五种数据

| WS Topic | DDS 来源（均在 fastdds/ 下） | 解码与显示 |
| --- | --- | --- |
| `slam_v2_global_map` | `map_preview/whole_map` | DaVinci MapAndPath，整图替换。仅这一路 path 可选绘制为历史轨迹。 |
| `slam_v2_local_map` | `map_preview/local_map` | MapAndPath，近期扫描窗口。只画本帧栅格及外框，避免把裁剪路径跨空白区域连线。 |
| `slam_pose` | `current_pose` | Pivot Pose2f，位置米、角度弧度。建图启动时 Pivot 使用 new_sketch，不能沿用导航的正式 sketch 绑定条件。 |
| `nav_laser_point_cloud` | `laser_point_cloud` | 默认预处理笛卡尔点。若现场版本只提供 `nav_filtered_laser_point_cloud`，验证帧语义后可切换至 `filted_laser_point_cloud`（上游拼写），同时只取一路。 |
| `slam_mapping_marker_pose` | `mapping_marker_pose` | DaVinci 估计的建图世界系 MarkerPoseArray。RELIABLE、TRANSIENT_LOCAL、replay_latest。 |

不订阅 `nav_global_map`、`nav_realtime_map`、`nav_marker_pose` 或 `slam_v2_marker` 来补空白。它们分别属于导航栅格、定位地图快照或原始图像观测。缺图时检查 DaVinci 的 `enable_map_preview`、建图模式 `fixed_lag_duration=-1` 和桥接配置。原始极坐标点无已验证外参时不作回退。

[独立监视连接](../../src/frontend/src/components/robots/robot-mapping/connection.ts) 复用 [Topic 定义](../../src/frontend/src/components/robots/robot-visualization/config/topics.ts)、DDS 解码器以及单独实例化的 ConnectionManager、LatestDataStore 和 StatsStore。订阅白名单固定为五路，在确认新 runId、切换雷达源或重连时关闭原页面会话并重建通道。旧订阅先解绑，回收其监视租约。图层开关控制绘制，隐藏机器人仍可为点云配对。图层偏好仅留在页内。[Scene](../../src/frontend/src/components/robots/robot-mapping/scene.ts) 维护时间、历史和代次。[二维画布](../../src/frontend/src/components/robots/robot-mapping/canvas.ts) 用统一的平移、旋转和缩放矩阵绘图，保持与可视化正交俯视图一致。

### 3.2 从栅格到屏幕

设 M 为本轮建图平面，+X 向右、+Y 向上，θ 从 +X 逆时针为正。零旋转时屏幕向下为正 Y。两张图分别读取 `origin=(ox,oy)`、`width=W`、`height=H`（格）、`resolution=r`（米/格）。`origin` 已在 M 中，局部窗口随机器人移动也不再乘当前 pose。

```text
平面尺寸       (W·r, H·r)
地图平面中心 (ox + W·r/2, oy + H·r/2)
PNG 像素中心   M(u,v) = (ox + (u+0.5)·r, oy + (H-1-v+0.5)·r)
世界点查格     i = floor((x-ox)/r), j = floor((y-oy)/r)
PNG 行列       (u,v) = (i, H-1-j)    0 ≤ i < W, 0 ≤ j < H
```

- 沿用 [PreviewMapLayer](../../src/frontend/src/components/robots/robot-visualization/render/layers/PreviewMapLayer.ts) 的平面尺寸和 CanvasTexture 方向。PNG 顶行已对应高 Y，不额外翻转像素。用不对称 L 形角点验方向。先校验 PNG 头与声明尺寸一致，再解码。灰度掩码在原始像素上生成，不能在插值后判未知。
- 绘制顺序为全局灰阶、局部半透明青色、可选轨迹、激光、Marker、机器人、测量。局部未知区 alpha=0，已知区初始 45%，边缘虚线。独显局部时保留米制比例。按最新有效边界 Fit，清除被替换的范围，首张图后不反复改变用户视角。
- 路径是已变换的位姿序列，回环校正后整段替换。现有预览层会自动画两条路径，需要独立可见开关。不得将 path 末点当成实时机器人或将 path.id 当成设备身份。
- 屏幕选点通过画布变换的逆矩阵投到 z=0 平面。Δ=B−A，距离 `hypot(Δx,Δy)`，保存米制端点，仅在显示时取两位小数。坐标轴随视角旋转。示例：原点 (−4,−2)、100×60、r=0.1 时，左上像素中心 (−3.95,3.95)，右下 (5.95,−1.95)。正式 PNG 不沿用实时图元数据。

- [MapBoard](../../src/frontend/src/components/robots/robot-mapping/MapBoard.tsx) 在按下时捕获指针并锁定手势。右键或 Shift 加左键按水平位移每像素 0.01 弧度绕视口中心旋转，向右为顺时针。纵向位移不平移，跟随状态不变。普通左键移动超过 3 像素后平移并停止跟随。旋转与平移后按新视角反算光标坐标。
- 松开、取消或失去捕获时只结束对应指针的手势。仅普通左键单击可选取 Marker 或放置测距端点。画布拦截原生右键菜单。截图复制当前画布，方向复位只清零视角，Fit 另行重算中心和缩放。全部操作留在浏览器内。

### 3.3 雷达和 Marker

机器人姿态记为 `T_MB(t)`。点云中 `pose = inverse(T_prev) · T_current`，用于表示里程计增量。默认预处理结果已经在参考车体帧 B 中。取点云外层 timestamp，筛掉无效或非有限点后，只乘一次对应时刻的车体变换。

```text
xM = xB_origin + cos(θ)·px − sin(θ)·py
yM = yB_origin + sin(θ)·px + cos(θ)·py
例  T_MB=(2,3,π/2)，局部点 (1,0) 应落在世界点 (2,4)
```

1. 按已核实的设备时间单位把 pose、cloud 的采样秒统一换成毫秒。用 pose 历史（2 s，最多 200 个样本）按最近邻配对，建议容差 200 ms。按微秒取整后计算毫秒差。先到达的点云最多保留 200 ms，期间允许用时间更近的后到位姿更新投影，配对不会延长点云寿命。连续超差的点云不能反复推迟告警。超差、零时间、倒退、时基不明或增量坐标模式未经适配时隐藏点云并标出原因。禁止直接沿用 [LaserLayer](../../src/frontend/src/components/robots/robot-visualization/render/layers/LaserLayer.ts) 的 latest 回退。[PoseHistory](../../src/frontend/src/components/robots/robot-visualization/utils/geometry.ts) 按原数值相减，传入秒时会错误放宽容差。
2. DaVinci 构图使用墙钟，不能按其 timestamp 查找高频位姿。Pivot 与 DaVinci 在新建图模式下按共享建图平面显示，优化与高频估计可能短暂不同步。按版本用静止墙角、直行、转动与回环样本验证。若存在未知固定变换则禁用相关叠加并报校准问题，不靠人工拖动底图配准。
3. `DrawMarker` 已计算 `T_Mmarker = T_Mnode · T_nodeMarker` 并融合同一标记的观测。直接用世界 x、y 作锚点，保留 z，归一化四元数 q。对 eX、eY、eZ 分别投影 `(x,y)+0.3·XY(R(q)e)`，沿用红绿蓝，投影极短时画十字。零范数或非法数值拒收，详情显示位置和四元数。每条消息整体替换，空数组立即清空。上游没有发送 ID、时间戳或置信度，不能按数组下标跨帧跟踪。
4. 以 Studio 的 runId 加连接代次隔离缓存。开始前记录现有消息边界，开始确认后只收新帧，不拿恒为 0 的 session_id 分轮。换轮、重连或时钟倒退时清空动态数据、历史与测量，使旧解码失效。全局和局部图在同一连接分别按递增图号接收，重复或回退帧不刷新时效。断开期间可保留冻结底图，恢复后第一条新数据到达前剔除旧图。单图冻结时不与另一张新图叠加。Marker 订阅首个非空快照若可能是重放则先隔离，等新空集后续更新，或在确认本轮新地图后等同一订阅的下一次实时发布。无法证明时显示等待，不冒充本轮快照。
5. 新鲜度使用本地单调接收时间。建议 pose 和点云 3 s 清除，双图 10 s 标记冻结，Marker 10 s 过期并隐藏。依据是局部图默认约 1 s，全图触发约 5 s，Marker 约 1 s，有效关键帧及现场配置会改变频率。空集和没收到消息分别显示。每 150 ms 刷新状态与画布，交互时额外重绘。异步解码只提交当前代最新帧，释放旧位图。遵守现有 32 Mi 格、64 MiB、每帧 20 万点的上限，另对预览 path 应用 20 万点上限。

## 4. 设备控制与状态机

### 4.1 模式、轮次和操作

工作站生成三类 UUID。modeId 只在 Studio 记录，从首次准备持续到退出或经复查确认原模式失效，保存原服务基线。runId 对应一次建图，含开始前文件指纹、采集起止与结果。候选轮次先存入启动意图，只有确认进入采集才切换 runId 和轮次计数。若启动失败且设备仍在状态 2，复查后可继续读取上一轮有效结果。退出后允许取回已验证的结果。下一次准备成功清空当前 runId、计时、轮次和产物绑定，保留独立缓存与设备历史文件提醒。operationId 对应一个耗时请求。采集计时以已确认开始为起点，发出结束后另计等待时间，禁止把恢复后未知的开始时间伪装为零。

```mermaid
stateDiagram-v2
    [*] --> Inspect
    Inspect --> Idle: 0 或 3，或 2 且历史已核对
    Idle --> Preparing: 确认影响
    Preparing --> Ready: gRPC 确认定位会话已释放、服务可用、状态匹配
    Review --> Preparing: 实测状态 4 且 FAE 确认重新准备
    Ready --> Starting: 记录文件基线
    Starting --> Mapping: 200 且状态 1
    Mapping --> Saving: 确认结束一次
    Saving --> Verifying: 200 且状态 2
    Verifying --> Results: PNG 和 ZIP 分别结算
    Results --> Ready: 处理旧产物并复检
    Ready --> Restoring: 确认退出
    Results --> Restoring: 确认退出
    Restoring --> Idle: 原服务状态已核对
    Preparing --> Review: 失败或中断
    Starting --> Review: 结果不明
    Saving --> Review: 超时或冲突
    Restoring --> Review: 恢复失败
    Review --> Inspect: 只读复查
    Inspect --> Mapping: 确认本轮仍在采集
    Inspect --> Verifying: 本轮结束证据充分
    Inspect --> Idle: 空闲且 VRS 已运行，无操作执行
    Inspect --> Review: 异常或状态不明
```

Picasso 设备状态与 Studio 操作阶段分开保存。读取 `com.syriusrobotics.picasso` 的 `/com/syriusrobotics/picasso` 对象、同名接口的 `MappingState`。优先用附件采用的 `busctl` 只读属性查询，关闭自动激活，限制 5 s。只接受 `i 0` 至 `i 4`。附件 `status_mapping.sh` 在 2 时退出码为 2，其余正常状态也返回 1，且异常同样可能返回 1。若使用该脚本，必须严格解析状态行并交叉核对，不能按通用 SSH 成功码处理。

| 状态 | 复查决策 |
| --- | --- |
| 0 IDLE、3 MAPPING_CANCELLED | 可以准备。若之前在启动或保存，先标记原操作中断，不能把旧 ZIP 认成本轮。 |
| 1 MAPPING | 同一目标、可信本轮且无在途结束时回到采集。启动回包丢失时标明“从设备状态恢复”。外部轮次只读展示，交给原操作方处理。 |
| 2 MAPPING_FINISHED | 正常结束按操作回执及状态双检。回包丢失时需要本轮已确认的 1、已发结束记录、同一设备连续性、无在途操作和新产物证据，标注经复查恢复。仅见 2 的初次连接按历史结果处理。 |
| 4 EXCEPTION | 终止旧轮次的控制资格，保留本地副本和仍有效的原 VRS 基线。仅在当前 SSH 读数有效、感知 PID 正、VRS 为 active 或 inactive、无在途建图操作和其他活动建图会话时返回 `allowedActions=[prepare]`，同时展示异常与恢复指引。丢失连接后旧的 4 不授权操作。只读检查不触发服务变更，不直接 Start、Stop、Reset 或退出。 |
| 查询失败 / 未识别 | 显示最后确认状态和时间，单列当前未知。禁止产生第二个请求，保留原操作记录。 |

**感知进程变化**　直接使用已有的感知 MainPID。准备脚本可能重启感知，以准备后的读数为准。开始和结束时在派发前、机器人操作锁内和读回状态时核对进程。进程改变或失效时撤销旧的就绪和采集控制资格，即使仍读到 1 也禁止对新进程发送旧的结束命令。进程号相同不能证明机器人没有重启，仍须核对 VRS、Picasso、操作记录和文件。检查期间持有短时共享锁，写操作使用独占锁。

**采集期间的状态监测**　工作站按设备合并只读查询，建议采集期间每 3 s 读取一次，上一请求未结束则跳过。页面重进或写入前立即复查。检测到非预期的 0、2、3 或 4 时停止实时叠加，标注“设备状态已改变”，核对当前服务、操作回执和文件状态。外部结束产生的文件先列为待核对。停止期间暂停周期查询，优先读取设备操作回执，避免与状态机争锁。监视 WS 保活不能替代设备状态复查。

### 4.2 随版本交付及执行顺序

1. **工具交付**　发布流程将包含新版准备脚本的已核验工具包作为只读资源打入六个目标程序，带版本号、固定 SHA-256、逐文件清单和执行权限表。构建、打包后自检及工作站部署前均核验。只读状态探测不依赖已上传脚本。首次确认准备时检查 ARM64、磁盘、SSH 主机身份、所需 Bash、systemctl、D-Bus、flock、`setsid --wait`、zip、校验工具及 sudo 命令授权。空间检查覆盖工具、临时 sketch 目录和最终预览目录，按机型配置余量。禁止下载未知版本或执行用户输入的脚本。
2. **按需上传**　固定机器人私有目录下按摘要分版本。先比对运行清单，相同即复用，缺失或不符时通过 SFTP 上传到新临时目录。保留 `BaseService.proto`、`common/util/` 相对结构和 `grpcurl_arm`，脚本与二进制恢复可执行权限。固定白名单，拒绝目录穿越、符号链接和多余可执行项。远端逐项复验、检查 proto 可加载，原子切换后才可调用。活动模式固定该版本和同一物理目录，禁止每轮换目录绕过 flock。补丁不应用，回放不调用。上传中断仅清理本次临时文件。
3. **只读检查**　执行 `prepare_mapping.sh --check` 前独立查状态和服务。该脚本也获取目录锁，不能在保存中用它探活。非零需区分锁冲突、感知未运行、权限不足与已删除的数据端口。最后一种可在明确确认后交由准备脚本修复。检查通过不能证明收到了 Marker。
4. **准备**　首次变更前记录原 VRS ActiveState、感知 MainPID 和已有文件元数据。准备失败或状态 4 后重试不能覆盖仍有效的原服务基线。操作锁内核对先前读取的状态和 PID。只有准备接纳 0、2、3、4，采集状态 1 和未知状态禁止准备。
   - [准备脚本](../../src/scripts/robot-mapping/mapping/prepare_mapping.sh) 使用操作中记录的 Picasso 状态。设备已 ACTIVE 时先确认 `GetComputingStage` 为 Idle，计算、渲染、保存或查询失败时阻断。未初始化时不调用计算引擎。确认状态未变后停止 `cosmos-vrs.service`，核实 inactive 和三服务 PID。正常流程保留三个进程。
   - 依次检查 SoloRC 10050、Pivot 10061、DaVinci 10062、Picasso 10064。ACTIVE 复用，INITIALIZED 仅发一次初始化，INITIALIZING 等待。单设备约 30 s，单次 RPC 上限 5 s。机器人本机的 grpcurl 经回环地址调用，标准输入传最小 proto 描述。核对进程、VRS、MappingState 和计算阶段后读取 DaVinci GetActiveSessions 与 Pivot IsWorking。拒绝错误码非零、数量矛盾、非单一有效会话 ID 或查询失败。
   - Pivot 工作中才发一次 Terminate。轮询确认停止后，重新核对 DaVinci 会话 ID，仍为原会话才发一次 StopSession。每个停止请求必须成功且返回 ACCEPTED，再每隔 1 s 查询，最多 20 次。两个服务均空闲后，Picasso Terminate 只清理刚释放的这个 ID 的临时数据，不清理历史地图。无会话跳过。准备不调用 StartSession、Pivot Start 或 D-Bus 建图方法。
   - 只有已受理且轮询期满仍能确认相同占用时，才对该服务单独执行一次 `systemctl --no-block restart`。状态 4 的恢复在释放会话后单独重启 Picasso。重启前重新核对服务、会话及计算状态。systemd 237 的 notify 单元可能长期 activating，最多等 150 s 取得新 PID，再按需初始化并核实。其余服务 PID 不得变化。RPC 超时、拒绝、状态未知或会话变化均停止本次操作，不重放命令。
   - 感知仍映射已删除的奇数 Fast DDS 数据端口时，2 s 后仍异常才重启感知，最多等 45 s 核验 PID、日志和端口。完成时再查会话、进程、Picasso 和 VRS。成功回执与 SSH 终检一致才 Ready。正常保留 0、2、3，只有从 4 恢复要求 0。SSH 中断保留远端作业，依现有锁和回执复查。准备进度只转发固定步骤，断线不能终止作业。退出码 58 表示缺目标服务重启授权，59 为进程异常，60 为会话未确认，61 为计算状态不安全，62–64 依次为 Pivot、DaVinci、Picasso 清理未确认。
   - 真机上 VRS 加载地图会创建 DaVinci 定位会话并启用 Pivot。只停 VRS 后二者仍可能工作，设备 ACTIVE 不能证明会话空闲。DaVinci 拒绝新的 StartSession 时 Picasso 可返回 500 并呈现状态 4，随后直接重发可能返回 400。连续轮次的 StartMapping 不执行重启。
5. **开始**　记录两份产物的基线。在锁内核对原状态、VRS inactive 及感知 PID，直接执行一次 `dbus-send --system --print-reply` 调用 `com.syriusrobotics.picasso.StartMapping`。不调用 `start_mapping.sh`，不再运行准备逻辑。正常成功要求退出 0、回包独立行 `int32 200` 且状态 1。确认后展示新轮次。
6. **结束**　用户确认后，记录在途操作并在锁内复核状态 1，直接发送一次 `com.syriusrobotics.picasso.StopMapping`。`dbus-send` 的 `--reply-timeout=900000` 以毫秒计。开始和结束都不依赖工具目录，不运行 `stop_mapping.sh`，也不部署新工具。正常成功要求退出 0、回包独立行 `int32 200` 且状态 2，随后进入文件核验。保存过程中不并发查询 Picasso。确认状态 4 即转异常。
7. **退出并恢复**　独立于 stop，由 FAE 确认。附件没有恢复脚本，需在受控操作表中新增固定的 VRS 恢复动作。仅允许无在途写入、Picasso 为 0/2/3 且目标和原服务记录有效。原 active 且由本模式停用、现在 inactive 时才启动 `cosmos-vrs.service`。已 active 时核对即可，原 inactive 保持原状。感知若曾重启，复核进程健康，不恢复旧 PID。服务状态未知或 failed 时提示现场复核。VRS 已运行时不重复启动。恢复失败保留基线及已下载结果，允许单独重查恢复。重复退出幂等。退出回执丢失时，无在途操作且感知运行、Picasso 为 0/2/3、VRS 已符合原状态，则只读完成退出。VRS 仍停用且原先运行时只允许显式重试退出和取回已核验结果。已授权的准备中断、原 VRS 由运行转为停用时，保留恢复入口，不判定准备成功。

### 4.3 功能独立性、目标变更和建图命令寿命

- **业务边界**　[后端装配](../../src/backend/src/index.ts) 不在建图与任务引擎、导航或电源服务之间传递占用状态。创建或重试用户任务、启动导航、手动设置或清空载具、关机和重启都不读取建图记录。准备、提交和派发建图命令时同样不查询这些功能的状态。历史记录、等待复查和未退出的 `modeId` 不会触发跨功能拒绝。电源重复请求仍可返回 `POWER_BUSY`，导航保留会话校验和停车告警。
- **实际设备影响**　后端不代替 FAE 编排并发操作。停用 VRS、清理定位会话、升级或重启等仍会影响设备。各入口根据自己的最新探测、权限及服务回执判断是否成功。结束或下载不恢复 VRS，显式退出也不启动导航。
- **仅建图内部去重**　[MappingService](../../src/backend/src/services/mapping/service.ts) 按 Solution 和 robotId 查找记录。仅在判断另一个建图会话是否操作同一设备时，按规范化 SSH 主机和端口、已知非占位 ThingId 及其登记端点关联。同一设备的第二个建图入口只读。相同主机的不同转发端口若无同一设备证据则分开处理。
- **目标变更**　机器人端点更新、删除机器人或删除方案成功后，通知 `MappingService.detach` 移除相应后台监测和退避记录。删除时清除对应日志，改址时用递增的 revision 写入全新的 Idle 记录，重新探测后才能确认。新记录不继承原 VRS 基线、轮次和文件引用。检查返回、等待提交、SSH 授权及落盘前校验记录仍有效，迟到的响应不能重建旧会话。已授权的远端作业仍可能在原机结束，清理过程不派发停止或恢复命令。
- **启动与迟到结果**　后台监测启用前，逐项比对本地登记和日志中的地址、端口。登记消失则清理，地址或端口变更则创建空记录。读取异常时保留日志，暂停该记录的主动探测和同机判断，直到实际登记可读。全新记录使用随机初始修订号，避免同 ID 重新导入后碰巧接受上一份记录的确认。异步读取登记期间如果目标发生变更，原请求失效。复查、文件核验、传输结束和缓存文件交付前均须确认绑定仍有效。
- **后台刷新和隧道**　机器人信息刷新任务携带缓存实例标识。删除后重建的同名缓存拒收旧 ThingId 和软件版本。改址或删除时仅关闭该机器人的建图和可视化隧道，隧道连接完成后再次比对当前地址和端口。改名或提交未变的端点不销毁缓存，不影响其他机器人。
- **取件期间的异常**　若预览或下载前读到 Picasso 状态 4，按设备异常处理，撤销原轮次的控制资格并保留仍有效的 VRS 基线。允许 FAE 确认后重新准备。
- SSH 前台等待 `setsid --wait /bin/bash` 的独立会话。子进程忽略 HUP，认证后关闭 SSH 输入并重定向输出。每个操作独占创建自己的回执，`flock` 只覆盖正在执行的操作。查询前非阻塞检查操作锁，若被占用则等待或提示复查。写入前锁内再次检查 Picasso 和 VRS。准备时再次验证工具摘要，退出前后核对感知进程。操作结束即释放锁。相同 operationId 的重放不能二次执行，当前后端通过 expectedRevision、modeId 和 runId 拒绝迟到的页面请求。
- 不再使用 `.robotops-mapping/owner`、远端前序操作 ID 或 Linux `boot_id`。检查、上传、执行和退出都忽略遗留文件。读取旧工作站记录时丢弃过时字段，下次保存写入精简格式。状态 1 无本轮记录时只读监视。状态 0 且 VRS active、无命令持锁时，失效的本地模式和未完成意图可安全解除。此时清除旧轮次、恢复基线和过期告警，不发送控制命令，不删除本地校验副本。状态 2 仍须独立校验历史结果。当前 VRS 已运行且没有待确认操作的非采集状态不沿用上次准备。
- 兼容 systemd 237。只通过 `systemctl` 查询或控制既有服务，不使用 `systemd-run`、临时服务、用户管理器或 Linger。命令忽略 HUP，读完认证输入即关闭标准输入，实际操作不依赖 SSH 输出管道。工作站断线后，远端进程仍可能因系统策略或重启而退出，必须核对回执和锁，不能假定完成。
- 工作站先记录操作和服务基线，远端获取锁并独占创建 `running` 回执后发出就绪信号。工作站先原子记录在途意图，再通过标准输入授权一次，重复就绪信号无效。未授权即断线、输入为空或等待 30 s 超时均不执行设备变更。预检期间工作站重启只中断本地操作，不产生待查的设备作业。持久记录仅含目标键、模式、操作修订号、时间、服务基线、结果摘要和文件指纹，不含凭据。机器人作业的状态和精简回执可重新读取。断线时既不假定进程存活，也不假定进程退出。待确认操作在工作站重启及连续查询失败后仍按退避策略只读复查，持锁则继续等待。缺少可信回执时继续只读核对，不自动接管采集，不自动重发。
- 回执按 operationId 独占创建。`running` 时以非阻塞共享锁检查操作是否仍持有独占锁。持锁时继续等待，不争抢 Picasso 锁。锁已释放时重读回执，仍为 `running` 或锁文件消失则按中断处理，复查设备状态，禁止自动重发。最终回执经临时文件原子替换。`rejected` 为操作前条件不符，`failed` 为准备、恢复失败或旧版失败。D-Bus 结果区分无可靠答复 `unknown`、明确非 200 `declined`、200 但状态待核实 `accepted`、已观察到状态 4 的 `exception` 和通过即时检查的 `ok`。只有受理或成功回执结合本轮身份和状态 1 能恢复开始。状态 4 中断连续性，后续状态 1 不自动归属旧操作。结束已受理或结果不明时，即使状态仍是 1 也不开放再次结束。明确拒绝后必须复查并重新确认。恢复保存必须核对同一轮、状态 2 及至少一项新产物。缺少最终回执时还要求本地有派发结束的记录，感知 PID 与结束时一致且 VRS 仍停用。仅有旧文件时保持待确认。
- [SshCommandTask](../../src/backend/src/tasks/real/sshCommandTask.ts) 默认命令超时 30 s、有重试且非零退出即失败。建图控制使用专用 ssh2 适配器，变更操作不自动重试，不拼接密码或依赖交互式 sudo。限定可信启动器及固定参数，使用最小授权，禁止让提权入口执行可被普通用户替换的文件。所有子命令超时均保留远端可能已生效的语义。

| 等待项 | 建议工作站策略 | 超时后 |
| --- | --- | --- |
| SSH 连接 / 属性查询 | 10 s / 5 s，读失败按 2、5、10 s 退避 | 只读复查，允许手工再次查询 |
| 上传 / 预览 / 下载 | 30 s 无字节进展告警，大文件不按总耗时截断 | 清理未完成副本，仅重试读取或部署 |
| 准备 / 开始 | 准备远端执行 540 s，含停止 VRS、gRPC 释放旧会话、按需恢复、感知、设备初始化和空闲确认。开始 60 s | 查作业、服务和状态，禁止自动重发 |
| 结束 | 等待 D-Bus 900 s 回包和后续查询，工作站 960 s 观察窗口 | D-Bus 调用超时立即进入未确认，最晚观察窗口到期主动复查 |
| 恢复 | 60 s 后重新检查 VRS | 保留恢复记录并提示检查 |

成功复查后，状态快照不再携带已过期的操作错误，原失败记录仍可由 `GET /operations/:id` 查询。等待框只展示已证实的阶段。原脚本不逐设备报告完整进度，缺少分步回执时统一写“正在准备建图设备”，不能按计时器模拟四个完成勾选。Copy diagnostics 复制机器人标识、页面阶段、操作 ID、动作、最近步骤、设备状态、观测时间、服务状态和脱敏错误。需要进一步核查时，现场可查看 `cosmos.picasso.service`、`cosmos.nav2.perception.service`、`cosmos.pivot.service` 或 `integration-service.service` 的相关事件。Marker 缺失时分别检查感知识别、发布、Pivot 接收和 DaVinci 快照，避免把端口正常误判为整条链路正常。复制内容不包含远端 stderr 或原始日志。

## 5. 结果交付

| 文件 | 默认机器人路径 | 可用条件 |
| --- | --- | --- |
| PNG | `/opt/cosmos/map/preview/PreviewMap.png` | 本轮新鲜、稳定、签名和尺寸有效、可解码 |
| ZIP | `/opt/cosmos/map/preview/sketch.zip` | 本轮新鲜、稳定、可读、有效且非空的 sketch 归档，传输后校验一致 |

1. `LatestPreviewMapURI` 和 `LatestMapURI` 分别为 `/map/preview/PreviewMap.png`、`/map/preview/sketch.zip`。这两个 URI 仅作比对，不作为任意下载路径。默认文件根来自 `FLAGS_temproary_map_path`（上游拼写）。发现配置差异时按审核过的机型配置解析，否则阻断并提示。Picasso 会清理临时工作目录 `/mnt/sdcard/tmp_map_sketch/`，不能把它当作历史存档。
2. 在开始前及结束后分别记录机器人侧的文件存在性、大小、mtime、inode 和摘要。使用机器人侧含小数秒的时间，结束前复查时间为下界，正常保存以最终回执修改时间为上界。若命令提前失败而 Picasso 仍在保存，则以首次复查确认状态 2 的时间为上界。结束后间隔 2 s 连续两次稳定才读取。检查普通文件、路径归属、大小上限、非空、可读性和本轮写入证据。旧文件完全未变、写入时间异常或证据不足记为 STALE / UNKNOWN。与基线内容相同需要 inode 变化作为独立重写证据，仅更新时间不够。首次验证通过后将每项指纹绑定到 runId，后续复查不得将替换文件改认作本轮结果。传输前后再比对指纹，发现被替换就作废。
3. 两项独立维护 ABSENT、CHECKING、READY、STALE、INVALID、TRANSFER_FAILED。ZIP 先查目录和 sketch 内容结构，在工作站完成 SHA-256 和归档完整性检查后才可交付。限制解压规模、条目数和路径，不自动释放到用户目录。每项都可单独复查。保存状态未知时只保留候选文件证据。打开页面即发现的旧文件仅标为历史结果，可经已有 Download Alpha2 Map 流程保留。
4. 复用 [SFTP 下载任务](../../src/backend/src/tasks/real/sshFileDownloadTask.ts) 的流式传输和两端 SHA-256 思路。后端使用受限工作站缓存和独占 `.part` 文件，由操作快照返回已传字节和总字节。校验通过才原子转正。PNG 用 `image/png` 内联，ZIP 经同源附件流下载。返回文件前再校验本地摘要，按需将 Node 文件流转为 Web 流，客户端取消时关闭文件读取。建议文件名 `<robot>-<UTC>-<runId短码>-sketch.zip`。客户端不可指定路径。读取失败删除部分文件，工作站重启时也清理已中断传输对应的临时文件，保留已核验的完整副本。重试不触发 StopMapping。完成后按保留期限清理缓存，未交付文件到期前提示。
5. 浏览器开始下载不能证明用户已落盘。区分“已校验”“已发送到浏览器”和“FAE 确认已保存”。进入下一轮前要求 FAE 确认已保留或明确接受覆盖风险，核对被覆盖的文件版本。退出模式不删除机器人上的结果，也不自动开始下一轮。

## 6. 后端契约

前缀 `/api/solutions/:solutionId/robots/:robotId/mapping`。后端按 ID 查机器人，所有接口复用本地同源检查，排除通用 CORS 并设置 no-store。[路由](../../src/backend/src/routes/mappingRoutes.ts) 与 [MappingService](../../src/backend/src/services/mapping/service.ts) 共同维护状态。

| 方法与相对路径 | 输入 | 输出及约束 |
| --- | --- | --- |
| POST `/session`、`/session/:id/heartbeat`、`/session/close-page` | pageInstanceId | 沿用可视化会话结构和租约，关闭只回收页面资源 |
| GET `/status` | 无 | 200，权威快照、可用动作及禁用原因。无模式时也可查询 |
| POST `/inspect` | requestId | 202，等只读复查结束后返回快照；写入在途直接返回当前进度 |
| POST `/operations` | requestId、expectedRevision、action、适用的 modeId/runId、确认项 | action 限 prepare、start、stop、preview、download、restore，202 返回 operationId 与快照。确认项绑定目标、服务基线及文件指纹，禁止复用过期确认 |
| GET `/operations/:id` | 无 | 200，操作阶段、耗时、最后回执、传输字节或可恢复错误 |
| GET `/runs/:runId/files/:kind` | kind 限 png、zip | 仅当前作用域已校验副本，200 流式返回。缓存已清理返回 410，禁止自动取另一轮替代 |

快照包含 `solutionId, robotId, revision, endpoint, modeId, runId, phase, observedState, observedAt, services, ssh, operation, artifacts, allowedActions, waitingForReceipt, observingExternal, restoring, error`。操作时间采用 Unix 毫秒，文件修改时间采用机器人端含小数的 Unix 秒字符串，observedState 可为 null。allowedActions 列出可执行动作，error 提供阻断原因。POST 变更要求 confirmed=true；有历史或已结束时重新开始还要求 overwrite=true。相同作用域和 requestId 的相同请求返回原操作，幂等查找先于版本检查。相同键不同内容、版本失配或设备忙返回 409，目标不存在 404，来源或权限不符 403，输入非法 422，控制通道不可用 503。执行后失败通过操作资源返回，不把已受理解释为已完成。

后端在启动时解析 `ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS`，不读取或写入 OpenSSH `known_hosts`。修改配置需重启后端。

| 配置 | SSH 行为 |
| --- | --- |
| 未设置、空字符串或纯空白 | 不向 ssh2 提供主机指纹校验器，仍需通过 SSH 用户认证。建图适配器首次连接时通过 Pino 记录一次警告。 |
| 已配置 JSON 对象 | 每次连接按登记的 `host:port` 校验服务器公钥的 OpenSSH SHA256 指纹。IPv6 地址使用方括号。空表 `{}`、未列出的端点、指纹不匹配均在用户认证前拒绝，无跳过校验的重试。 |
| JSON 或指纹格式非法 | 后端启动报错，不回退到未配置模式。 |

`SshDevice.connect` 统一处理探测、作业执行、文件验证和 SFTP。只读检查时主机校验失败会返回 `ssh=false`、不含指纹的错误和空的 `allowedActions`。SSH 22 的直连 WS 可继续监视，不能据此放开控制。非默认端口的 WS 隧道由 `SshTunnelManager` 按同一配置独立建立。建图状态检查、工具包摘要和操作确认仍然生效。

状态快照的 `endpoint` 返回后端登记的 `address` 和 `port`，页面同时校验监视会话返回的地址和 SSH 端口。端点变化或状态接口返回 404 时，卸载工作区、销毁连接、撤销旧弹窗，并提示从机器人列表重新进入。普通网络错误保留原页面以便复查。浏览器仍不参与指定 SSH 目标。

共享 SSE 只推 `mapping.status` 的作用域、revision 和变更提示，读取完整快照走同源接口。按修订号去旧，事件缺口、重连、进入页面时重拉。另按空闲 3 s、作业中 500 ms 查询工作站快照，后端合并设备探测，避免多标签重复 SSH。Pino 仅记录标识、阶段、错误类别、耗时和必要统计。禁止把原始命令、密码、原始日志、地图内容或本地路径广播给浏览器。

## 7. 验证计划与落地条件

| 层级 | 必须覆盖 |
| --- | --- |
| 前端单测 | 白名单和图层依赖、非对称 PNG 与双分辨率、直角转向、秒转毫秒、跨界超差、四元数投影、首帧重放和空集、旧解码晚到、测量及缩放 |
| 后端单测与集成 | 注入时钟、SSH 作业、SFTP 和故障回执，覆盖 0–4 状态、退出码 1/2、200 后状态 4、锁冲突、同机多登记、地址变化、进程重启、15 分钟超时、部分文件、摘要不符、断点恢复与基线保护 |
| Mock / Playwright | 不连接设备，模拟直连与转发、两种入口、长操作收起和重进、五个动作、状态复查与服务恢复。验证监视 WS 无写指令，随机重复点击只产生一次作业，同机任务创建和重试、导航和载具控制、电源及目标管理独立可用，窄屏及键盘可完成流程 |
| 现场联调 | 使用专用测试机器人复核 ARM64 包、systemd 237 兼容性及 sudo 授权、机型参数与时钟。固定角点实测两图、点云和 Marker。覆盖首次启动、连续两轮、保存期断网、旧文件保护、原 VRS 运行/停用两种退出结果，以及服务恢复后的可用性。记录实际耗时与资源上限 |

### 首版运行条件与验收边界

- [SSH 适配器](../../src/backend/src/services/mapping/ssh.ts) 只使用后端登记的 SSH 目标和凭据。建图 SSH 控制、文件传输和监视隧道共用后端启动时创建的 `getVisualizationSshHostVerifier` 校验器。控制和监视相互独立。监视失败不影响成功建立的控制链路。操作日志位于数据库目录同级的 `<dataDir>.mapping`，模拟数据单独使用 `<dataDir>.mock-mapping`。请保留该目录，避免丢失服务恢复基线。
- [发布资源](../../src/backend/res/mapping-tools.zip) 保留 13 个运行文件，移除回放、补丁、说明和附件原清单。固定包 SHA-256 为 `bb8f91a53403797cecbdf81e04832edd83c525b95578a48c83625a7d4032aa5a`。打包沿用 `res/**/*`。后端 `--health-check` 和部署前核对固定摘要，运行文件清单从可信包生成。只允许脚本、grpcurl_arm 和 proto 文件。 更新脚本后在 `src/scripts/robot-mapping` 执行 `zip -X ../../backend/res/mapping-tools.zip mapping/prepare_mapping.sh`，更新固定摘要。测试逐字节比对脚本源码和交付包。
- 复用后端内置的 SSH 账号和凭据。通过 ssh2 的标准输入传送一行凭据，Bash 禁用跟踪并使用未导出的变量，内建 `printf` 经管道交给 `/usr/bin/sudo -k -S`。密码不拼到命令、不传给浏览器、不写日志、环境变量或临时文件。先通过 `sudo -l` 校验 VRS 停启、感知重启和两个 D-Bus 方法的命令权限。仅需恢复时才检查对应单个建图服务的重启授权。准备脚本在普通用户的子 shell 内通过 `source` 执行，复用该 sudo 函数。无需人工输入、免密 sudo 或调整 sudoers。
- 准备时检查用户目录、`/mnt/sdcard` 与 `/opt/cosmos` 各至少 512 MiB 可用。工具放在 `$HOME/.robotops-mapping/<摘要>`。仅准备阶段读取工具包。本机 D-Bus 属性直接经 busctl 读取。预检和执行失败按固定退出码返回具体的脱敏提示，覆盖架构、依赖、空间、目录权限、sudo 授权、感知、工具校验及 D-Bus 确认结果。
- 结束后独立核对大小、更新时间、inode、摘要、两次稳定性和文件头。机器人具备 unzip 时再检查 ZIP 目录及完整性。READY 表示可取件。完整 PNG 解码、ZIP 结构与内容校验在请求取件后进行，失败不向浏览器返回文件。上限为 PNG 64 MiB、ZIP 256 MiB、解压总量 512 MiB、1 万个条目。缓存按 runId 隔离，24 h 后拒绝读取，在服务启动或取件时清理。当前仅保留最近 100 条操作供幂等查找。
- [使用说明](../../README.md#robot-mapping) 与[用例](../test/robot_mapping_test_cases.md)区分本地与专机验证。当前诊断摘要来自操作、状态和服务探测，未采集远端 journal 原文。现场需验证机型时基、权限、脚本输入、断线后的回执核验及稳定性。实际容量应按场地评估。发生无最终回执、外部采集或状态异常时必须保留现场，禁止自动重发。
