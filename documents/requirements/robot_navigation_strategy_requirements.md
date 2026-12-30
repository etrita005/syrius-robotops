# 导航控制策略需求

[导航控制需求](robot_navigation_requirements.md) · [导航设计](../design/robot_navigation_design.md) · [VRS 接口与载具参数](../design/navigation_vrs_and_carriers.md) · [验收用例](../test/robot_navigation_test.md)

本文细化 FR-NAV-09 至 14、18、19 和 21 至 24，适用于单点、循环和随机导航。每次访问都从检查出发位置开始。只有该点规定的全部动作成功，任务才能推进到下一点或完成。

**点位默认未关联对象（`None`）。** 此时，若机器人从充电桩范围外出发，Studio 只请求 Marie 完整路由并执行导航。到达后保留原载具。要卸载或清空载具，须显式选择 `Empty`。

## 1. 每次访问如何选择动作

先按第 2 节判断是否需要离桩，再按下表处理目标。出发位置取机器人当时的实际位姿。目标对象和同图充电桩关联取任务受理时的快照，运行中改绑只影响后续新任务。

|目标点关联|判断依据|导航路线|导航成功后的动作|
|---|---|---|---|
|`None`（未关联）|默认或已解除关联|完整|无，保留原载具|
|道闸、电梯、其他|仅记录关联|完整|无，不操作设施或载具|
|普通载具|目标载具的 `perception` 有效|裁去末段|Dock → Lift → 设置目标载具|
|普通载具|目标载具没有 `perception`|完整|直接设置目标载具|
|`Empty`|原载具的 `perception` 有效|完整|Unlift → 清空载具 → 用原载具参数 Undock|
|`Empty`|原载具无 `perception`，或本机无载具记录|完整|直接清空载具|
|充电桩|目标桩的 V 形感知折线有效|裁去末段|Dock to charge，保留原载具|

### 1.1 如何判断载具是否有感知参数

- 装载时查目标载具。卸载时查同一设备最近一次由 VRS 明确受理的载具配置。`Empty` 自身没有感知几何，不能据此决定是否降下和脱离。
- 内置型号按《载具接口设计》“正式载具”章节分类。`cart`、`cart1`、`cart2` 有感知参数，`bbc`、`lazada`、`rainbow`、`trailer` 无感知参数。自定义载具按实际配置判断，不按名称推断。
- 未填写或仅有空白视为无感知。已填写但无效应提示配置错误，禁止按无感知处理。载具感知须为四腿 `MULTIPOLYGON`。缺少感知时仍须校验轮廓、安装点和适用的运动学参数。
- 自定义载具从独立的 Type name 和 Install point 读取 `type`、`properties.install_point`。拖车运动学输入直接构成 `properties.kinematics`，只包装一层。对象显示名独立于设备版本名。录入、预览和保存不改变机器人已受理的载具，卸载仍沿用当时的感知记录。
- Studio 按设备保存已受理记录。写入被拒绝时保留原记录，写入结果未知时阻止新运动并要求现场核实。后者不能按“无记录”处理。当前 VRS 无可靠的参数回读，其他系统改动载具后，本机记录可能与实物不一致。

## 2. 源点与目标点为充电桩时的策略

### 2.1 出发前判断和离桩复核

1. 每段导航规划前，重新获取同一地图的有效位姿。Studio 用后端本机单调时钟记录接收时刻，规划、复核和发令时距接收不得超过 2 秒。机器人 `wall_time` 须为有效正数，不与工作站时间比较。保留定位状态、地图、DDS 与 VRS 坐标一致性及安全联锁检查。计算机器人与同图所有已关联充电桩点位的平面距离，包含未勾选的桩。仅按距离判断在桩和离桩，不读取充电状态。
2. 没有桩在 **1.0 m 以内（含边界）** 时，直接进入目标规划。恰好一个桩在范围内时，使用该源桩的配置执行 Undock from charge。多个桩同时在范围内时，报告位置歧义并停止推进。
3. 后端收到离桩成功结果后，重新订阅位姿，要求本机接收时刻不早于本次离桩复核开始时刻。不得复用离桩前的帧，也不得用机器人时钟与工作站的动作完成时间比较。距原桩 **大于 1.0 m** 且不在其他桩的判定范围内，才允许从离桩后的实际位置向 Marie 请求路由。
4. 仍在原桩范围内按离桩失败处理，可在限额内重试离桩。无法取得有效新位姿、桩位归属改变或存在冲突时，不下发导航。当前 VRS 离桩行为树的失败分支也可能返回成功，因此必须复核距离。

### 2.2 到桩和连续访问

目标为充电桩时按第 3 节裁剪路由，再用目标桩配置执行 Dock to charge。源桩和目标桩各自使用自己的 `dock_info`。充电桩必须提供三点不共线的 V 形 `LINESTRING`。感知缺失或无效时禁止执行相应的充电对接或离桩行为。

|访问场景|预期顺序|
|---|---|
|普通位置 → 桩 B|裁剪路由 → 导航 → 对接 B|
|桩 A → 未关联点|脱离 A → 复核 → 完整路线导航|
|桩 A → 桩 B|脱离 A → 复核 → 重新规划并裁剪 → 导航 → 对接 B|
|桩 A → 有感知载具|脱离 A → 复核 → 重新规划并裁剪 → 导航 → Dock → Lift → 设置载具|

**当前版本的边界行为**　源桩与目标桩相同时，仍先离桩、复核，再按目标桩流程重新对接。对接成功且还有下一目标时，立即开始下一次出发检查，不等待充满、指定电量或停留时长。若为末点且任务结束，不额外离桩。

## 3. Marie 路由与对接位姿

- 完整路线应保留 Marie 返回的最后一段。仅当目标为带感知的普通载具或充电桩时才裁剪路线。先校验路线与目标名称、坐标一致，再保留原终点作为对接目标，删除最后一段，导航至末段起点。Dock 的 `REFERENCE_ROUTE` 从该起点延伸至原目标，保留末段的地图属性和朝向。算法使用这条路线判断是否需要预对位。同一阶段的重试继续携带该路由。
- 仅有一段时，规划时和首次对接下发前的两次位姿都须距末段起点 **≤ 0.25 m**。满足时跳过独立导航，Dock 携带该单段原始路线，仍由算法判断是否需要预对位。超出范围或路线无效时报告失败，不发送空路线，不直接驶向原终点。
- 对接使用原终点的地图坐标。当前版本按 Nautilus 默认值计算朝向，有 `interactive_dir` 时取 `interactive_dir + 3.14`，缺省时取从末段起点指向原终点的方向。现场须核对机型配置和地图朝向。

## 4. VRS 行为及参数

Studio 通过 `/ai.fg.vrs.behavior.VirtualRobotBehaviorService/SendBehavior` 下发行为。每次下发均使用独立的 `behavior_id`，包含重试。公共属性为 `BehaviorRequestExecutionMode=BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE`。下表的消息类型均属于 `ai.fg.vrs.behavior`。

|动作|`behavior_name`|Payload 类型|本动作参数|
|---|---|---|---|
|导航|`navigate_to_pose`|`NavigateToPoseBehavior`|属性 `REFERENCE_ROUTE` 携带本次完整或裁剪后的 Marie 路由|
|Dock 对接载具|`dock_to_cage`|`DockBehavior`|`dock_pose` 为原目标位姿，`dock_info` 为目标载具完整配置|
|Lift 顶升|`lift`|`LiftBehavior`|消息体为空，属性 `verticalState=TOP`，VRS 转为升降设备位置 `1`|
|Unlift 降下|`lift`|`LiftBehavior`|消息体为空，属性 `verticalState=BOTTOM`，VRS 转为升降设备位置 `-1`|
|Undock 脱离载具|`undock_from_cage`|`UndockBehavior`|`dock_info` 为清空前保存的原载具完整配置|
|Dock to charge 充电对接|`dock_to_charger`|`DockBehavior`|`dock_pose` 为原目标位姿，`dock_info` 为目标桩配置|
|Undock from charge 离桩|`undock_from_charging_station`|`UndockBehavior`|`dock_info` 为源桩配置|

两种对接均将地图坐标（米）写入 `dock_pose.pose.position.x/y`，将朝向（弧度）写入 `position.z`。使用默认的 `use_dock_id=false` 和 `navigate_to_staging_pose=false`。两种对接均须通过行为属性传入非空的 `REFERENCE_ROUTE`。Nautilus 优先处理该路由。升降和脱离不携带该属性。

### 4.1 设置和清空载具

调用 `/ai.fg.vrs.parameter.VirtualRobotParameterService/SetDeviceParameters`，设备为 `Navigation`，参数名为 `storage_type`，值为 JSON 字符串。设置使用目标载具完整配置，清空使用 `{"type":"empty","name":"empty"}`。

有感知载具须在 Dock 和 Lift 均成功后才设置。卸载前应保留原配置，Unlift 成功后清空，收到明确受理后才用原配置 Undock。VRS 将参数暂存到后续相关行为启动时同步。界面应区分已受理、实际轮廓和机械动作结果，不为同步额外启动行为。

### 4.2 内置对象的参数示例

以下为 `dock_info` 中 JSON 字符串解码后的内容。内置 `cart` 的对接和脱离使用同一份载具配置。

```json
{
  "name": "cart",
  "type": "cart",
  "properties": {
    "install_point": "POINT(0.0 0.0)",
    "footprint": "POLYGON((0.6 0.49,0.6 -0.49,-0.6 -0.49,-0.6 0.49,0.6 0.49))",
    "perception": {
      "object": "four_leg_cart",
      "description": "MULTIPOLYGON(((-0.605 0.44,-0.605 0.49,-0.555 0.49,-0.555 0.44,-0.605 0.44)),((0.555 0.44,0.555 0.49,0.605 0.49,0.605 0.44,0.555 0.44)),((-0.605 -0.49,-0.605 -0.44,-0.555 -0.44,-0.555 -0.49,-0.605 -0.49)),((0.555 -0.49,0.555 -0.44,0.605 -0.44,0.605 -0.49,0.555 -0.49)))"
    }
  }
}
```

内置 `charger` 的充电对接和离桩使用以下配置。

```json
{
  "type": "charger",
  "name": "charger",
  "properties": {
    "perception": {
      "object": "v_shape",
      "description": "LINESTRING(0.2 0.3,0.3 0.0,0.2 -0.3)"
    }
  }
}
```

## 5. 重试、停止与验收

|阶段|首次之外的重试次数|失败时的处理|
|---|---|---|
|导航及可恢复的规划失败|每次访问独立计数，默认 3，可设 0–10|重新获取位姿并规划，保持目标、轮次和随机顺序|
|Dock、Undock、Dock to charge、Undock from charge|每个阶段独立重试 3 次，最多执行 4 次|只重试当前阶段，依次等待 1、2、4 秒，不重复已完成的导航、升降或写入|
|Lift、Unlift、设置或清空参数|0|立即停止推进，保留已执行结果|

仅明确结束且可重试的失败才能重发。机械行为返回 `success=false` 且错误码为 0 时仍判失败。保留原码并展示设备返回的原因，设备未提供详情时明确说明原因未知。取消、失联、终态未知或设备联锁异常时不得盲目重发。遇到不可重试的失败或用尽重试次数后，结束整单，保留目标、点序、轮次、阶段、尝试次数、最终原因和错误码。

所有阶段均支持手动停止。主动关闭 Navigation control 也停止任务。关闭网页或断开可视化后，已受理任务由后端继续执行，回到原方案和机器人可查看进度并停止。停止不回滚已完成动作。任务和停止告警随进程结束，后端重启后从空闲开始，启动时不向真机发送取消请求。

验收时按[导航测试设计](../test/robot_navigation_test.md)比对实际命令顺序和参数。重点检查 TC-E2E-NAV-029 至 034、NAV-INT-28 至 29 和 NAV-INT-31 至 34。实机装卸、充电接触状态和离桩复核见 NAV-HW-04。
