# Robots / robot_visualization UI-UX 规格

> 所属层级：Solution Management → Robots → robot_visualization
> 对应需求：`documents/requirements/robot_visualization_requirements.md`
> 对应设计：`documents/design/robot_visualization_design.md`

## 1. 信息架构

robot_visualization 是当前 Solution 内指定机器人的独立页面，不是浮窗，也不是顶层导航。用户从 Robots 网格卡片或列表行进入；全局 RobotOps 顶栏、Active Solution 栏和 Solution 侧栏保持可见，主内容区替换为可视化页面。

面包屑：

```text
Solutions / <Solution name> / Robots / robot_visualization
```

页头右侧的 **Back to Robots** 与建图页共用 Carbon 小号 ghost 按钮，显示文字和左箭头。返回 Robots 或离开当前页面即结束页面会话。Diagnostics 仍使用现有浮窗，不改成独立页面。

## 2. 线框图索引

[Navigation control 的 19 种状态](navigation/index.md)和同级[载具与设施的 7 种状态](carriers-and-facilities/index.md)。监视 WebSocket 保持只读。真机面板保留 Live robot，手动启动。退出页面后由后台执行原任务。再次进入显示原进度和停止入口，覆盖导航、装卸与充电阶段。

| 文件 | 场景 |
| --- | --- |
| `../01_grid_view.png` | 网格卡片中 Diagnostics 与 robot_visualization 均为图标按钮 |
| `../02_list_view.png` | 列表操作区中的两个相邻图标入口 |
| `01_direct_connected.png` | SSH 22 端口机器人，直接连接并已自动连接 |
| `02_tunnel_connected.png` | SSH 10053 端口机器人，隧道 READY 且已自动连接 |
| `03_tunnel_disconnected.png` | 用户手动 Disconnect 后 WebSocket 为 IDLE，隧道仍 READY，可手动 Connect |
| `04_mobile_connected.png` | 320 px 窄屏，工作区导航移到顶部，Panels 和返回按钮均可点击 |

线框图由 `tools/generate_ui_sketches.py` 生成。实际实现使用 Carbon 组件、图标和主题 token；图中地图、路径、激光与机器人形状只表达区域关系，不限制 Three.js 的真实渲染效果。

## 3. 机器人列表入口

### 3.1 图标与顺序

操作顺序保持电源操作在前，其后依次为：

1. `Diagnostics`：建议使用 Carbon `Activity` 图标，ghost icon-only button。
2. `Open robot visualization`：建议使用 Carbon `View` 图标，ghost icon-only button。

网格和列表中的顺序一致。两个按钮的点击区域不得小于 Carbon 对应 size 的可点击尺寸，图标本身不得作为唯一可访问名称。

### 3.2 行为

- 鼠标悬停和键盘聚焦分别显示 `Diagnostics`、`Open robot visualization` tooltip。
- 点击后不触发卡片或行的 Robot Details。
- Diagnostics 继续打开当前机器人的诊断浮窗。
- robot_visualization 替换主内容区为独立页面，并传递当前 `solutionId + robotId`。
- 不增加 Saved Robots 入口，不因进入可视化修改机器人列表数据。

## 4. robot_visualization 页面布局

### 4.1 标题区

功能名使用小写下划线形式 `robot_visualization`。标题信息格式：

```text
robot_visualization · AGV-02 · 192.168.1.102 · SSH: 10053 · WS: 10081 · ThingId: M000000000002
```

- 名称取当前机器人 `alias`，地址取 `address`，SSH 端口取 `port`。
- `WS: 10081` 明确表示 Integration Service 端口，避免把 SSH 端口当成 WebSocket 端口。
- ThingId 尚未获取时省略整个 `· ThingId: ...` 段，不显示 `"..."`、`—`、`null` 或 `undefined`。
- 初始当前机器人数据提供 alias；SSE 后续补齐 ThingId 时原地更新标题，不重建连接。
- 长标题允许换行；视觉截断时必须保留完整可访问文本。

### 4.2 Robot Connection 区

标题使用单数 `Robot Connection`，不显示参考工具的 Saved Robots 面板。

| 控件/信息 | 内容 | 状态约束 |
| --- | --- | --- |
| `Robot IP Address` | 当前机器人 `address` | 只读，自动填入 |
| `WebSocket Port` | `10081` | 只读，自动填入 |
| `Transport` | `Direct` 或 `SSH tunnel` | 由准备会话响应决定 |
| `WebSocket status` | `CONNECTING`、`CONNECTED`、`IDLE` 或 `ERROR` | 不仅用颜色表达；重连等待仍显示 ERROR 和重试说明 |
| `Tunnel status` | Direct 显示 `Not required`；隧道显示 `STARTING`、`READY`、`FAILED` 或 `CLOSED` | 与 Transport 一致 |
| `Local endpoint` | 实际 `ws://127.0.0.1:<port>` | 仅 SSH tunnel 显示，不硬编码端口 |
| `Disconnect` | 主动关闭机器人 WebSocket | CONNECTING / CONNECTED，以及 ERROR 且等待重连时可用 |
| `Connect` | 手动建立或恢复机器人 WebSocket | IDLE / ERROR 可用；通道失效时先重新准备 |

Direct 页面显示 `Tunnel: Not required`，不显示 Local endpoint；实际目标 `ws://<robot>:10081` 作为只读 Direct endpoint 展示。任何页面都不得暴露 SSH 凭据。

### 4.3 可视化主区

标题区下方保留参考工具的三列工作台，不保留参考工具自己的品牌 Header 或第二套主题切换器：

- **左栏（桌面约 300 px）**：顶部为 `Robot Connection`，下方为可滚动的 LayerPanel。连接区是左栏面板，不是悬浮窗，也不占据中央画布。
- **中央栏**：`Live operations` / 当前机器人摘要、MainView 和底部 Images。MainView 顶部提供 Fit、Robot、Follow、缩放、Rotate L/R、Grid、Axes、Measure、Screenshot；Three.js 画布显示地图、机器人轮廓、位姿、路径、CSpace、激光和 Marker 等。
- **右栏 Inspector（桌面约 344 px）**：Robot State、Navigation control、Carriers & facilities、Path Properties、Sensors、Other Robots、Topics/Stats 和 Map/Mapping Markers 等既有详情。
- 图层设置、四路激光单选、Images 默认不订阅和各路图像独立开关/解码节流保持参考工具原状。
- `Realtime Map`、`Global CSpace`、`Local CSpace` 默认不勾选，也不发送对应 Topic 订阅；用户手动勾选后才显示并订阅。

RobotOps 的页面外壳不得与参考工具的 `100vh`、全局 Carbon 覆盖或通用 CSS 类直接叠加。样式必须按 `robot-visualization` 命名空间或 CSS Modules 隔离，高度使用 RobotOps 主内容区的可用高度。

### 4.4 Imagery 实时放大

[图像入口与实时浮窗](imagery/index.md)覆盖桌面三路画面和移动端的 Panels → Imagery。Camera、Top camera 和 Depth 在收到有效帧后显示右上角放大图标。点击画面或图标、聚焦后按 Enter 或 Space 均可打开。帧率选择器与开关保持独立，不触发放大。 窄卡片优先显示来源、放大入口、帧率选择和开关。卡片宽度 ≤ 250 px 时隐藏通道编号，≤ 204 px 时隐藏有效画面的尺寸和编码，≤ 156 px 时隐藏时间戳与实测频率。浮窗保留完整帧信息。

浮窗居中，图像按原比例完整显示在标题和底栏之间。顶部显示来源、原图尺寸、编码及关闭按钮。底栏显示帧时间戳、实测频率和当前帧率档位。任务允许停止时保留 Stop navigation。关闭按钮和 Esc 恢复缩略图焦点，窄屏不会连带关闭 Imagery。数据失效时清除画面并关闭浮窗。

## 5. 页面状态与反馈

| 页面场景 | WebSocket | Tunnel | 主操作 | 反馈 |
| --- | --- | --- | --- | --- |
| 初始化 | IDLE | STARTING 或 NOT_REQUIRED | Connect/Disconnect 禁用 | `Preparing connection...`，不显示已连接 |
| 自动连接中 | CONNECTING | READY 或 NOT_REQUIRED | Disconnect 可用于取消 | `Connecting to robot...` |
| 已连接 | CONNECTED | READY 或 NOT_REQUIRED | Disconnect | 绿色状态加文本，开始更新 Topics/画布 |
| 用户主动断开 | IDLE | READY 或 NOT_REQUIRED | Connect | 清空最新机器人数据和旧画面；显示 `Disconnected. The page session remains available.`；隧道页面明确 `Tunnel remains ready while this page is open.` |
| 异常中断 | CONNECTING（实际重试时）或 ERROR（重连等待时） | READY 或 NOT_REQUIRED | Disconnect 可取消重连；用户取消后 Connect 可用 | 显示脱敏原因；最新数据标为 stale，动态图层按原过期规则隐藏，不伪造新数据 |
| 隧道失败 | ERROR | FAILED | Connect | `SSH tunnel failed. Connect to prepare a new tunnel.` |
| 会话不可用或过期 | ERROR | CLOSED | Connect | `Visualization session is unavailable or expired. Connect to reconnect.` |
| 无效机器人上下文 | IDLE | CLOSED / NOT_REQUIRED | 仅返回 | 整页 `Robot not found` 或现有错误文案，不发起连接 |
| 页面关闭 | 最终 CLOSED | 最终 CLOSED | 无 | 无需成功 toast；清理失败记录后端日志 |

用户主动 Disconnect 后不得显示错误通知，也不得自动重连。隧道仍 READY 时，Local endpoint 保持可见，便于理解手动 Connect 的复用行为。

## 6. 错误与重试

- 准备隧道失败在 Robot Connection 区使用 inline error notification，保留标题、当前机器人信息和返回入口。
- `Connect` 作为重试入口；若旧隧道 FAILED/CLOSED，先创建新会话，再使用新返回的 URL。
- WebSocket 连接失败与 SSH 隧道失败使用不同文案，避免把所有问题都显示成机器人离线。
- 页面离开时无需弹出确认框，也不使用持续 toast 宣告正常清理。
- 所有界面错误均为英文，不包含密码、SSH 认证配置或堆栈。

## 7. Saved Robots 移除要求

以下元素不得出现：

- Saved Robots 标题、下拉列表或机器人切换列表。
- Save robot、Delete saved robot、Remember robot 等按钮或复选框。
- 通过 localStorage 恢复上次机器人、IP 或端口的行为。

图层偏好保存在 `robot_visualization_layers_v2`，但不得把 `alias`、`address`、SSH/WebSocket 端口、ThingId、sessionId 或 SSH 凭据打包进这些偏好。旧的 `v1` 偏好迁移时重置 Realtime Map 与 Global/Local CSpace 的可见性，保留其他图层设置。主题只使用 RobotOps 全局状态；参考工具的 `robot_visualization_theme_v1` 不作为第二个主题来源。

## 8. 响应式、主题与可访问性

- 桌面线框基准为 1440 × 960；工作区保留 220 px 侧栏。窄屏可视化页面将侧栏移到顶部，标题与操作区可换行。
- 宽屏显示左栏、中央和 Inspector 三列；中等宽度通过 Sheet 打开 Inspector；窄屏从 Panels 打开连接区、图层、Inspector 或 Imagery。已用 320 × 568 视口检查 Panels、返回和 Disconnect。
- Connect/Disconnect 在窄屏连接 Sheet 内可滚动到达。主题沿用 RobotOps，全页样式限定在可视化页面下。
- 使用 RobotOps 全局 Carbon light/dark 主题；状态必须同时提供文字或图标，不仅依赖红绿颜色，不增加参考工具自己的第二个主题按钮。
- 图标按钮、输入框、工具栏和侧栏均支持键盘；focus 顺序从面包屑、左栏连接/图层到中央工具栏和 Inspector/Sheet。
- 状态变化使用适度的 `role="status"` / live region，避免每帧传感器数据触发屏幕阅读器播报。
- Three.js 画布保留参考工具键盘与鼠标操作；测量模式下 Esc 行为不变。
- 所有新增和修改的可见文案使用英文，功能名固定为 `robot_visualization`，字段名固定为 `ThingId`。
