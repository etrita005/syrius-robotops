# Robot Visualization / Navigation control

[原页面](../01_direct_connected.png) · [需求](../../../../../requirements/robot_navigation_requirements.md) · [设计](../../../../../design/robot_navigation_design.md) · [测试](../../../../../test/robot_navigation_test.md)

以下为基于 `33a5cda` 的英文界面设计，非上线截图。沿用 Studio 原页面绘图模板。机器人、底图、激光、路径、Marker 和视口在图间保持一致，便于比较开关效果。原有路径表示可视化订阅数据，不是任务成功或运动权限的证明。

## 视觉原则：共同坐标

先看位置，再读动作。底图与机器人保持稳定，新增内容围绕真实点心排列，不把地图缩成侧栏里的预览，也不以开关重置相机。

数字和名称分行。点心是测量基准，文字可以为避让而移动，必要时用引线明确归属。精确对齐列表和地图上的小数位，减少往返查找。

勾选用方框与蓝点，单行焦点用浅蓝底和边线，运行目标用紫色双环及 Target 字样。三种状态可以落在不同点，也可以同时出现，不用一种颜色承担三种含义。

模拟点位加载后标题旁显示 Simulation。停止动作固定在主视图可见位置。红色只留给停止与风险，地图中原有的红色激光仍保留其物理含义。所有交互在白色和 g100 主题都需要可见的焦点和文字说明。

## 01 · 默认关闭

Inspector 中仅增加一行开关，保留 Robot State、Path Properties 及其他原面板。连接成功不等于开启运动。

![默认关闭，无导航点位](01_off.png)

## 02 · 悬停点名

高亮 Pick B，悬停 Pack C。点地图名称后，列表滚动并高亮 Pack C，切回单点模式，勾选集合不变。核对目标后手动点击 Start navigation 才提交。点坐标不触发。

![原底图上的名称与坐标，Pack C 名称有下划线和动作提示](02_hover.png)

## 03 · 循环执行

Dock A、Pick B、Rack D 按列表顺序执行两轮。当前为第 1 轮第 2 点。编辑下次计划不会改动运行中的计划。地图上方与面板内的 Stop 使用同一动作。

![运行目标叠加在已有路径终点，侧栏显示序号、轮数与距离](03_loop.png)

## 04 · 替换等待

选中 Pack C 不改变正在运行的 Pick B。手动点击 Start navigation 后才进入图中等待状态，B 的目标环在确认结束前保留，C 只是候选。此时禁用创建，Stop 同时撤销候选。

![执行目标 B 与待替换点 C 分离](04_stopping.png)

## 05 · 折叠后仍未确认停止

关闭开关清除导航点，不能清掉风险。左侧 CONNECTED 只说明可视化链路连接正常。主视图和 Inspector 均显示 Retry stop。离页或关闭 Inspector 抽屉后同一告警进入 Studio 全局通知，核实对象始终为原设备上的原任务。

![停止未确认时显示机器人、现场处置提示和重试停止](05_unconfirmed.png)

## 06 · 随机遍历

显示已选数量和每点访问一次的说明，不显示轮数。少于两个有效勾选时禁建并解释原因。

![随机模式只使用勾选集合，不使用高亮行](06_random.png)

## 07 · 真机启动前确认

真机定位图唯一匹配后显示 Live robot。确认项在模式和选点信息下方，默认未勾选。核实机器人、地图、目标、独占控制、作业区和急停后，勾选 Live motion，再手动点击 Start navigation。刷新、修改草稿、提交或退出均清除确认。开关早于首帧时自动重试，定位失效或换图清除旧点。

![真机点位与现场确认](07_live.png)

## 响应式与异常态

|条件|交互|
|---|---|
|桌面 >1100 px|原右栏 344 px，点表独立滚动 200 px。Inspector 其余内容沿用原滚动条。|
|761 至 1100 px|StageHeader 打开 Inspector Sheet。关闭 Sheet 后仍可直接点图上名称，任务摘要和停止按钮可见。|
|≤760 px|从现有 Panels → Inspector 打开；窄屏摘要可换行，停止不能被截断。轻触名称仅选点，再打开 Inspector 手动启动。|
|Loading / No valid points / Stale|取点进度、空提示、旧数据禁用分开显示，提供 Refresh，不遮挡 Stop。|
|地图未核实 / 无控制权|前者不绘点，后者可点击已配准名称并高亮对应行，但启动禁用。|
|Completed / Stopped / Failed|显示最终进度和原因，失败保留点名；不自动清空勾选或重发。|

在仓库根目录运行 `uv run --no-project --with pillow python tools/generate_ui_sketches.py --navigation` 仅生成本组。`--robot-visualization` 同时生成原模块和本组图。
