# Robot Visualization / Carriers & facilities

**载具与设施**　[导航点位与到点动作](../navigation/index.md) · [需求](../../../../../requirements/robot_navigation_requirements.md) · [协议与数据](../../../../../design/navigation_vrs_and_carriers.md) · [验收](../../../../../test/robot_navigation_test.md)

## 01 · 同级折叠栏

只用箭头展开或收起，支持 Enter 和 Space，读屏提供展开状态。与 Navigation control 各自独立。导航关闭时也能浏览、添加及手动设置。选择条目不写机器人。选中普通载具后 Set carrier 可用，选择 Empty 时使用 Clear carrier。Clear carrier 始终针对当前机器人，操作不删除目录项、不解除点位关联。

内置和自定义混排，按类型筛选。Source 列的锁和用户图标分别标识 Built-in、Custom，悬停和读屏均有来源说明。Actions 列的眼睛图标用于查看任一对象，铅笔和垃圾桶只出现在自定义对象行。来源、能否设置、关联和禁用原因可见。无效载具提示缺失字段。设施不能手动设置为载具。充电桩与点关联后参与对接及离桩判断。只读、离线、导航活动或停止未确认时禁用设备写入。对象库操作依各自权限。运行中若打开浮窗，主视图 Stop 必须仍可操作，窄屏在浮窗内保留同一停止入口。

![导航关闭，载具与设施展开，选中已关联的自定义载具](01_library.png)

## 02 · 添加自定义对象

Name 与 Type 同行时顶端对齐、控件均高 40 px，重名提示仅在 Name 下方显示。窄屏时两项上下排列。名称和类型必填，类型初始未选，支持 Carrier、Charger、Gate、Elevator、Other。选择 Carrier 后新增一行 Type name * 和 Install point · WKT *，Footprint · WKT * 同时变为必填。型号无默认值，选择 cart、cubic、trailer。安装点、外轮廓分别要求 POINT、POLYGON。Perception · WKT 和 Kinematics · JSON 选填。示例选中 Carrier，左侧四个腿区与外框对应右侧同一米制坐标系，图例和宽高同步更新。紫色圆圈标记安装点。拖车可插入仅包含 model、pivotal_point、rear_wheel_center 的 JSON 模板，牵引点需按实际尺寸填写。Save object 写入共享库，不触发机器人操作。

![添加四腿车，左右并排显示 WKT 和实时预览](02_create.png)

## 03 · 实时校验

内置名称 Empty 被占用。感知图形第 4 环未闭合，隐藏感知层并保留有效外框。禁用 Save object，将错误与对应字段关联。修复后恢复预览。取消、关闭或 Esc 不写入并还焦。小屏改为上下排列，正文滚动，操作栏固定。

![重名与不闭合 WKT 的独立错误反馈](03_invalid.png)

## 04 · 清空已受理，仍观测到旧轮廓

VRS 已接受 Empty，下一次相应行为启动时同步。观测区仍可能是上一个载具。没有新鲜数据时标 Unknown，禁止把无帧解释为空载。拒绝或未确认分别显示设备原因和处理提示，不能自动重发。内置条目无删除操作。

![清空待同步，旧轮廓仍可见](04_pending.png)

## 05 · 删除自定义对象

引用中的自定义对象禁用垃圾桶并说明原因。解除全部引用后点击行内垃圾桶，在面板内确认该行对象名与跨方案影响。Cancel 保留条目。删除不发送任何设备命令。

![删除不再使用的自定义电梯 Lift A](05_delete.png)

## 06 · 查看内置或自定义对象

点击行内眼睛按钮或聚焦后按 Enter 打开 Object details。顶部显示完整名称、类型及来源，左侧按适用性单列 Type name、Install point · WKT、Perception · WKT、Footprint · WKT 和 Kinematics · JSON，未提供的字段保留标签并显示 Not provided。右侧预览两层几何，窄屏下移。没有几何时显示 No geometry provided。

详情仅供查看。Done、关闭按钮和 Esc 均返回原查看按钮，不改变已选载具。任务运行时保留 Stop navigation。

![查看内置 cart 的感知、外轮廓、运动学参数与几何预览](06_details.png)

## 07 · 编辑自定义拖车

点击铅笔打开 Edit object，字段按当前版本回填。关联数量提示本次编辑的影响。Save changes 保留原关联，取消不写入。内置对象无铅笔。当前设备的活动计划、待替换任务或进行中的写入占用对象时，铅笔禁用并提示原因。对象在其他设备上被占用或打开编辑窗口后发生占用时，拒绝更新并保留草稿。旧版本冲突时提示重新打开。拖车未填写运动学时可以保存，明确提示补齐运动学才能下发。

![编辑自定义拖车，独立填写型号、安装点、轮廓与运动学](07_edit.png)

使用 `tools/generate_ui_sketches.py --navigation` 与导航图一同生成。
