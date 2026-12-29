# 导航失败与载具参数的 VRS 接口评估

**评审结论**　现有 VRS 支持失败文本、参数暂存和后续行为同步。Studio 可以实现逐点重试、手动设置与清空、成功到点后自动设置与清空，无需改变 VRS 的生效时机。当前接口无法保证每次都有细分错误码、即时回读或四个算法服务同时生效。以下是静态源码核对和Studio 契约，尚未连接设备。

[导航设计](robot_navigation_design.md) · [需求](../requirements/robot_navigation_requirements.md) · [界面](../ui-ux/solution-management/robots/robot-visualization/carriers-and-facilities/index.md) · [验收](../test/robot_navigation_test.md)

## 1. 源码证据

路径相对 `movebase-all/src/`。各组件有独立版本，核对了 VRS `00177b2`、Nautilus `fde74d7`、robot_model `eab0471`、footprint_server `3598ca7`、Pivot `d9f22b3`、Davinci `e938c50`、active_safety_server `cb349b7` 和 config_tree `4e6b5ad`。部署固件须单独核对。

|路径和入口|观察及影响|
|---|---|
|`device/protos/nav2/nautilus/util/nav2_common.proto`，`service/nav2/nautilus/src/task_service.cc` 的 `NavigationReasonCode`，同组件 `include/cosmos_nautilus/task_event_handler.h`|Nautilus 能携带 `reason_code` 和 `error_msg`。如 10011、10012 分别表示起点、目标轮廓检查失败，10018 表示等待全局 CSpace 超时。|
|`server/vrs/src/vrs/behavior/navigate_to_pose/` 中 `navigate_to_pose_node.h`、`navigate_to_pose.xml`、`send_navigate_to_pose_failed_result_node.h`|初次拒绝取响应的错误文本，运行中仅取匹配 task_id 的 TASK_FAILED 文本。失败节点通常写 9000 和具体原因，缺失时写 `NavigateToPoseBehaviorResult failed`，取消写 9004。reason_code 只见于日志，不进入这一结果。该行为树没有整段重试循环。|
|`server/vrs/protos/src/proto/ai/fg/vrs/behavior/payload/NavigateToPoseBehavior.proto`|`NavigateToPoseBehaviorResult` 的字段 1 为 uint32 error_code，2 为 string error_msg。不能把 Nautilus 的 100xx 当作 VRS 已返回的值。反馈中的恢复次数不抵扣 Studio 重试。|
|`server/vrs/protos/src/proto/ai/fg/vrs/parameter/VirtualRobotParameterService.proto`，`server/vrs/src/vrs/include/vrs/grpc/` 下 `server/vrs_grpc_server.h` 和 `service/vrs_parameter_service.h`|服务已注册。SetDeviceParameters 仅把匹配的字符串写入行为控制块 kStorage，未校验 JSON。GetDeviceParameters 和原子写在此版本返回空响应，不能用作核实。|
|`server/vrs/src/vrs/` 下的 `behavior/common_node/set_storage_parameters_node.h`、`behavior/navigate_to_pose/navigate_to_pose.xml`、`include/vrs/executor/behavior_executor.h`|导航树在启动运动前执行 SetStorageParameters。空字符串直接跳过。非空时依次向 Pivot、主动安全、Nautilus、Davinci 调用 UpdateParameters，键为 setStorage。中途失败可能仅部分生效。ResetParameters 未清除 kStorage，后续行为可重复同步。|
|`service/nav2/nautilus/include/cosmos_nautilus/parameter_helper.h`，`service/nav2/footprint_server/include/footprint_server/engine.h`|Nautilus 备份参数并广播 footprint_type，周期重播。轮廓服务按 name 去重，发布 id、carrier.type（来自 name）及 carrier.shape。形状 ID 改变本身不证明解析成功。|
|`robokit/robot_model/src/shape_model/shape_model.cc` 的 SyncStorageFromParam，`robokit/robot_model/include/robot_model/toolbox.h`|识别 cart、cubic、trailer、empty。几何由 GEOS 读取，只使用多边形外环。安装点参与从载具坐标到机器人坐标的平移。|
|`nav2/pivot/src/map_generator/point_cloud_filter.cc`、`nav2/davinci/src/point_cloud_filter.cc`、`service/active_safety_server/include/active_safety_server/util/cart_spec_manager.h`|四腿车过滤依赖 four_leg_cart 和 MULTIPOLYGON。empty 清除过滤数据。这些分支对其他模型的处理与形状服务不同，不能据此承诺从 cart 直接切换到任意模型都有效。|

当 VRS 返回 9000 时，建议仅对以下诊断重试。精确匹配 `ComputePathThroughPoses produced no valid path`、`Timed out waiting for global CSpace`、`ROUTE_REPLAN_REQUIRED` 以及 `cannot found path, route index: ` 加合法数字。保留原文供诊断。`ASSISTED_TELEOPS_ACTIVE`、`MANUAL_BRAKE_RELEASE_BUTTON_PRESSED`、`PRECHECK_STATE_UNAVAILABLE`、设备忙、通用 9000 等不自动重试。缺少可靠原因时展示通用提示和原码。启动失败、执行失败、参数同步失败在旧固件上可能无法进一步区分。若要求全部原因都能精确分类，须由 VRS 追加结构化原因和阶段字段。

## 2. 对象库与点位关联

- [SiteObjects](../../src/backend/src/services/navigation/siteObjects.ts) 使用与 Artifact 相同的后端数据根目录。在 `.site-objects/v1.json` 中原子保存全局自定义对象、点位引用、最近参数写入状态，模拟模式另放在 `navigation-mock` 下。单独快照规避通用 ObjectStore 多次 put 中间状态。内置条目随包只读，ID 使用 `builtin:` 前缀。自定义 ID 为 UUID，目录不随 Solution 删除、导出或克隆。
- 记录字段为 `id, revision, source, name, kind, carrierType, installPointWkt, perceptionWkt, footprintWkt, kinematicsText`。`kind` 为 carrier、charger、gate、elevator、other。服务端根据字段完整性派生 `deviceName, issue`。内置 `builtin:empty` 只允许 clear，名称 Empty 保留。`None` 仅在选择器中对应 null。
- 内置对象取自《载具接口设计》“正式载具”章节第 10–14 页，以命名对象块为准，忽略 Postman 示例中的错名和前文草案。Empty 下发 empty。bbc、lazada 使用 cubic。cart、cart1、cart2 保留各自的四腿 MULTIPOLYGON 与外框。rainbow 和 trailer 使用拖车模型。charger 使用 v_shape 三点折线。没有感知数据的型号不推断腿部几何。
- 自定义对象提交时按 trim、NFKC、大小写折叠生成唯一键。持同一目录写锁完成重名检查、引用检查和版本更新。当前存储层 put 使用直接写文件，设计为在同一存储目录内用临时文件原子替换带版本的目录快照，写入失败保留上版。多实例共用数据目录时用跨进程锁。损坏或读失败返回错误，不以空目录覆盖。绑定和删除竞争时只能有一方成功。
- 关联单独按 `solutionId + robotId + deviceKey + vectorId + mapRevision + pointId` 存储，另核对未舍入 XY。无稳定修订号时以服务端地图及点位快照校验。换图、改名、移动、删除、设备改绑后旧关联标为失效，不按同名自动迁移。提供失效关联的解除入口。方案或机器人删除只清理其关联。克隆和导入默认不带现场绑定。有效引用与冻结计划均按 ID 和版本检查，不能因同名重建而重定向。
- 编辑关联与执行计划隔离。列表显示“下次任务”，任务区显示冻结对象。关联写入未完成时禁建。若有无效引用，显示点名并要求解除或更换。每一份点表返回独立 `bindingsVersion`，关联变更不伪造地图变化。

|接口|行为|
|---|---|
|GET / POST `/api/site-objects`|读取合并后的目录，或以名称、类别、载具型号、安装点、几何和运动学创建自定义对象。POST 成功 201，重名 409，非法输入 422。|
|PUT `/api/site-objects/:id`|与新增相同的完整字段及预期 revision。成功返回更新对象，ID 不变，revision 加一。内置 403，不存在 404，重名、占用、版本冲突 409，非法输入 422。|
|DELETE `/api/site-objects/:id`|带预期 revision。内置 403，仍被引用或版本冲突 409，列表展示关联计数。成功 204。|
|POST `/api/site-objects/preview`|按字段返回安装点、感知和外轮廓几何层及运动学和几何错误，不保存。|
|GET `/points`，PUT `/points/:pointId/object`|以下均在导航 API 前缀内。取点时返回 objectId、关联有效性及版本。PUT 传 `{pointsVersion, bindingsVersion, objectId, visualizationPageInstanceId}`，null 解除。校验编辑权限和当前点身份，返回新版本。仅改 Studio 数据，不改 Marie 地图。|
|POST `/carrier`，GET `/carrier`|手动写入传 `{requestId, visualizationPageInstanceId, action, objectId?, revision?}`。set 要求可用的普通载具，clear 由服务端选 Empty。GET 返回最后一次操作状态，前端另从已有监视订阅读取独立观测信息。调用不依赖开导航或已有点表。|

## 3. 表单与设备模型

[载具与设施面板](../../src/frontend/src/components/robots/robot-visualization/components/SiteObjectPanel.tsx)将行选择、只读查看、编辑和删除分成独立按钮。每行按 `source` 显示锁或用户图标。只有 `custom` 行提供编辑与删除操作，引用未解除时禁用删除。确认删除使用点击时的对象 ID 和修订号，后台仍核验来源和引用。

[只读详情](../ui-ux/solution-management/robots/robot-visualization/carriers-and-facilities/06_details.png)使用列表已返回的对象快照，不依赖当前选中项。按字段显示适用的 `carrierType`、`installPointWkt`、`perceptionWkt`、`footprintWkt`、`kinematicsText` 的原文或空值提示。与添加窗口共用预览接口，预览失败仍可读取原文。关闭时取消未完成的预览请求，并将焦点还给触发按钮。添加窗口的 Name 和 Type 顶部对齐，控件高度均为 40 px，帮助和错误信息占用独立的下方空间。

新增和编辑共用表单和后端验证。名称与类别必填。Carrier 还需要 Type name、二维 POINT 安装点和 POLYGON 外轮廓。感知和运动学可空。填写运动学时校验 JSON 对象，拖车检查模型、铰接点和后轮中心，铰接点的 X 坐标须大于后轮中心的 X 坐标，省略 model 沿用正式拖车模型，空值仅在下发前拦截。其他类型的运动学仅存档。WKT 逐字段解析，支持二维 POINT、LINESTRING、POLYGON 及其 MULTI 形式。拒绝空几何、非有限值、退化或自交环。预览和保存复用后端校验，单字段上限 64 KiB、总顶点 4096。前端输入防抖后刷新合法层，坐标系为对象局部米制，X 向右、Y 向上。独立显示图例、边界尺寸和错误。预览不改变地图或机器人。

前端通过 `usedObjectIds` 禁用本设备使用中的编辑入口，保持查看和停止能力。后端在编辑和删除时检查本进程全部设备的当前计划、停止中或未确认的计划、待替换计划和进行中的参数写入。编辑允许静态点位引用。写锁内核对原修订、名称和来源，保留 ID。点位版本摘要包含关联对象修订，旧页面必须先刷新才能启动新任务。已暂存的设备参数和机械卸载依据的感知副本不随目录编辑改变。

读取旧版合并文本时按字段拆出 type、install_point 和内层 kinematics，不修改 ID、修订或关联。旧记录不可解析时保留原文供修复，不自动赋予型号或安装点。新增和更新的请求只接受拆分字段。

### 表单到设备的字段映射

|界面|目录字段|VRS 载具参数|
|---|---|---|
|Name| `name` |全库唯一显示名。内置对象使用正式名称，自定义对象由 ID 和修订号生成设备名，见第 4 节。|
|Type| `kind` |区分载具、充电桩和其他设施。|
|Type name *| `carrierType` |载具必选。顶层 `type` 取 cart、cubic、trailer。Empty 仅由内置条目提供。|
|Install point · WKT *| `installPointWkt` |载具必填。单独的二维 `properties.install_point`，单位为米。|
|Footprint · WKT| `footprintWkt` |载具必填闭合 POLYGON，对应 `properties.footprint`。其他类别可空。|
|Perception · WKT| `perceptionWkt` |选填。按模型投影为感知描述。|
|Kinematics · JSON| `kinematicsText` |选填。仅填写 `properties.kinematics` 的对象值，解析一次。禁止在其中重复包装 `kinematics` 或混入 `name`、`type`、`install_point`。|

正式载具 rainbow 的运动学输入示例如下。现场应核对实际牵引点、后轮中心和安装位置。

```json
{
  "model": "1dof_uncontraint_trailer",
  "pivotal_point": "POINT(-0.315 0.0)",
  "rear_wheel_center": "POINT(-1.254 0.0)"
}
```

服务端按白名单重组下表字段，不透传自由文本、任意参数名或设备地址。所有 POINT 为有限二维坐标，设备多边形只用合法、非零面积、无孔闭合外环。

|设备 type|从表单生成的 properties|
|---|---|
|cart|`footprint` 为 POLYGON，`install_point` 为 POINT，有感知配置时 `perception.object` 固定 four_leg_cart，`perception.description` 为包含四个独立腿区的 MULTIPOLYGON。|
|cubic|`footprint` 和 `install_point` 必填。需核对目标机型的过滤器兼容性。|
|trailer|保存时运动学可选。下发时按 `shape_model.cc` 中的拖车解析逻辑，除 footprint 和 install_point，`kinematics.pivotal_point` 和 `kinematics.rear_wheel_center` 必须是 POINT，检查牵引尺寸和机型适用性。|
|empty|发送 `{"name":"empty","type":"empty"}`，不附带旧的 properties。禁止空串、null 或仅改列表选择。|

以下为[浮窗图稿](../ui-ux/solution-management/robots/robot-visualization/carriers-and-facilities/02_create.png)和 TC-E2E-NAV-025 使用的四腿车示例。名称和类别选 Assembly cart、Carrier，载具型号选 cart，安装点填 `POINT (0 0)`，无需填写运动学。以下为服务端组装的 `string_value` 反序列化结果，`name` 示意服务端生成的版本标识。

```json
{
  "name": "studio-fixture-v1",
  "type": "cart",
  "properties": {
    "install_point": "POINT (0 0)",
    "footprint": "POLYGON ((-0.6 -0.5, 0.6 -0.5, 0.6 0.5, -0.6 0.5, -0.6 -0.5))",
    "perception": {
      "object": "four_leg_cart",
      "description": "MULTIPOLYGON (((-0.5 -0.4, -0.4 -0.4, -0.4 -0.3, -0.5 -0.3, -0.5 -0.4)), ((0.4 -0.4, 0.5 -0.4, 0.5 -0.3, 0.4 -0.3, 0.4 -0.4)), ((0.4 0.3, 0.5 0.3, 0.5 0.4, 0.4 0.4, 0.4 0.3)), ((-0.5 0.3, -0.4 0.3, -0.4 0.4, -0.5 0.4, -0.5 0.3)))"
    }
  }
}
```

示意坐标只供表单和假服务测试，不能作为任何机型的默认值。接口未提供机型能力握手，现场需先核实模型和切换兼容性，特别是 cart 到 cubic/trailer。系统不自动插入额外清空动作。

## 4. gRPC 写入与结果展示

- DIRECT 或 SSH 使用原设备的独立 10066 通道，创单和手动操作校验登记页面，后台阶段沿用已核验设备、任务归属和现场互斥。手动与自动共用一个写入器，手动限空闲，自动限当前计划的到点阶段。模拟环境只记模拟事件。
- 调用 `/ai.fg.vrs.parameter.VirtualRobotParameterService/SetDeviceParameters`，携带当前 Timestamp stamp、`device="Navigation"` 和唯一的 `parameters[0].name="storage_type"`。`parameters[0].value.string_value` 为一次 JSON 序列化后的字符串。内置载具使用正式名称，自定义载具的 name 由稳定对象 ID 和内容版本生成，同版本重播不改名，修订后不能复用旧名。显示名称留在 Studio。
- gRPC OK 且结果数组恰好一项并且 successful=true 才记为“已暂存，待后续行为同步”。明确 false 显示安全处理后的 reason。超时、断连、空响应或条数错误标为“写入未确认”。同 requestId 或同次到点去重，禁止自动补发。参数受理后仅推进任务明定的阶段。装卸与充电状态机见[导航设计第 9 节](robot_navigation_design.md#9-后端分阶段访问)。
- `nav_robot_shape` 仅作辅助观测。[现有解码](../../src/frontend/src/components/robots/robot-visualization/dds/decoders/robot.ts)合并了本体与载具多边形，额外保留 carrier.type、carrier.shape，通过当前页面数据仓库核对时效。只展示同机新鲜独立载具数据，轮廓缺失、旧帧、订阅关闭或重连时显示未知。明确有效的空载帧才显示“未观测到载具轮廓”。不以 ID、名称或单帧代替所有服务的生效回执。
- 受理和观测分行展示。仅凭下一行为启动不能确定行为树已执行到参数同步节点。如无明确反馈，保持“已暂存，尚未核实”，另列实际观测。关闭页面不清空设备，重启不自动重发。既无版本握手也无全链路回读，部署前必须按机型验证轮廓、过滤与行为开始的先后关系。
