# 机器人建图 · UI/UX 规格与渲染图

**首版界面规格**　Solution Management → Robots → Robot mapping。配套[测试用例](../../../../test/robot_mapping_test_cases.md)、[软件需求](../../../../requirements/robot_mapping_requirements.md)与[软件设计](../../../../design/robot_mapping_design.md)。

界面沿用 Studio 的英文文案、IBM Plex 字体、Carbon 图标与工作区导航。以下 28 张 PNG 为模拟数据渲染图。设备、坐标、时长和文件大小均为示例。点击图名可看原尺寸。实际页面使用英文 [MappingPage](../../../../../src/frontend/src/components/robots/robot-mapping/MappingPage.tsx) 和 Carbon 标准弹窗。图中分步进度、时长与现场提示用于解释交互，运行时只显示已核实的步骤。模拟设备单独显示 Simulation 标签。

## 1. 一眼区分采集、监视与保存

![建图中，左侧为叠加画面，右侧为本轮操作、结果与图层](07_mapping.png)

- **当前设备**　页头右侧为与可视化页共用的 **Back to Robots** 小号文字按钮，带左箭头。建图中点击后需确认离页。标题显示 AGV-02、SSH 地址及可用的 ThingId。页头 SSH connected 指向控制链路，WS 10081 · SSH tunnel 指向监视链路。直连时改为 WS 10081 · Direct。悬停 WS 标签可查看监视 URL 与实际本地端口。
- **当前轮次**　右上 Run 02 与计时表明正在采集，蓝色主按钮为此刻可执行的 End mapping。VRS stopped 在整个建图模式内可见。Exit & restore services 单独放置，采集和保存时禁用。退出后仍可取回已核验成果。再次准备成功后显示 Mapping session 和历史文件提醒，重新开始从 Run 01 计数。
- **当前画面**　画布左上角 LIVE 或 FROZEN 附最后帧时间。图层右侧为收到有效帧后的时长，Marker 行同时显示数量。两者都不能替代右侧采集状态。底栏是车体位姿与激光配对时间差，悬停可补充光标坐标。
- **当前结果**　Map result 始终在建图动作下方。产物分别就绪才允许预览或下载。等待时按钮保留原位，禁用原因可聚焦查看。窄屏将操作区放到地图下方，保留结束操作。

## 2. 按现场操作顺序看图

| 阶段 | 渲染图 | 操作与反馈 |
| --- | --- | --- |
| 找到设备 | [01 网格入口](01_grid.png) · [02 列表入口](02_list.png) | 依次为电源、重启、诊断、可视化、建图。焦点框与 Open robot mapping 提示标出新增入口。 |
| 进入及复查 | [26 空闲可准备](26_idle.png) · [27 采集中只读](27_observing.png) | 状态 0 且 VRS 已运行，旧记录不阻止准备。保留历史文件提醒。状态 1 且本机无对应轮次时显示 Mapping · View only，保留实时图、工具和 Check status，禁用变更和取件。 |
| 检查影响 | [03 准备确认](03_prepare.png) | 提示 Other tasks remain available，由现场人员确认停稳且无操作冲突。说明停用 VRS、通过 gRPC 释放旧定位会话，仅在异常恢复时重启相关服务。状态 4 特别说明将重启 Picasso。打开页面不触发任何变更。 |
| 准备 | [04 准备中](04_preparing.png) · [05 可开始](05_ready.png) | 使用内置凭据完成 SSH 与 sudo 认证。按实际阶段显示工具传输、停 VRS、初始化、释放 Pivot / DaVinci 和空闲复核。需要重启时显示具体服务，恢复可能持续数分钟。正常保留状态 0、2 或 3，成功后启动按钮可用。 |
| 启动 | [06 等待开始](06_starting.png) · [07 建图中](07_mapping.png) | 显示直接调用 StartMapping 的确认提示，不重复提示初始化或重启感知。等待 Picasso 确认后等待框自动收起，保留计时和结束按钮。 |
| 巡查 | [08 测距和轨迹](08_measure.png) · [25 Marker 详情](25_marker.png) · [19 窄屏](19_compact.png) | 检查通道、手动对照已知标记和漏扫区域。所有工具仅改变本地视图。 |
| 结束 | [10 结束确认](10_confirm_end.png) · [11 保存中](11_saving.png) · [24 收起进度](24_background.png) | 停稳并确认结束。显示等待保存时间，按 Hide progress 可继续观察，Show progress 返回同一作业。 |
| 查结果 | [13 结果就绪](13_result.png) · [21 读取图片](21_loading_preview.png) · [14 原始 PNG](14_preview.png) | 查看本轮时间和原图尺寸。预览不含现场叠加，关闭后仍在当前轮次。 |
| 导出 | [15 下载进度](15_download.png) | 30.72 MB / 48.00 MB 对应 64% 传输进度。之后还有校验和浏览器保存步骤。 |
| 再来一轮 | [22 上轮结果保护](22_next_run.png) | 提醒固定文件会被后续保存覆盖，确认已保留后复用准备状态。未保留可取消并先下载。 |
| 退出 | [18 确认恢复](18_restore.png) · [23 恢复中](23_restoring.png) | 显示原状态和恢复目标。原先运行才启动 VRS，核实后结束本地模式。明确其他任务始终可用，退出不会恢复导航。 |
| 处理问题 | [20 准备失败](20_prepare_failed.png) · [09 监视断开](09_disconnected.png) · [12 保存未确认](12_unconfirmed.png) · [16 只有 PNG](16_partial.png) · [17 设备异常](17_exception.png) | 按第 5 节分别处理，不能用一个“重试建图”处理所有错误。 |

## 3. 地图和工具

![右键拖动让视角顺时针旋转 10°，轨迹和坐标轴同步旋转，测量距离保持 6.00 m](08_measure.png)

| 对象 | 视觉与交互规则 |
| --- | --- |
| Global map | 深色米制网格上的灰阶底图。Fit 取当前可见地图范围，首次有效图到达自动适配一次。 |
| Local map | 青色虚线框标识移动窗口。默认 45% 透明混合强度，未知区透出全局图。可单独关闭任一图层观察差异。 |
| Robot pose | 蓝色箭头及白色轮廓，与朝向角联动。Robot 单次居中，Follow 持续跟随。手动平移或测量暂停跟随。 |
| Laser cloud | 红色离散点。按最近位姿校正，超过 200 ms 未匹配时隐藏点云并提示 No matching pose within 200 ms。 |
| Marker poses | 黄色锚点和红、绿、蓝三轴投影。点击锚点查看本帧的世界坐标和四元数，下一次快照更新后解除固定。编号不可追溯时不展示 ID。图标为可读性放大，不作为真实物体尺寸。 |
| Mapping trail | 默认关闭，紫色虚线表示本轮历史轨迹，只帮助判断通道是否走过。 |
| Measure | 选 A、B 后标注距离，并在底部列出 ΔX、ΔY。示例为 4.80 m、3.60 m 和 6.00 m。第三次点击开始下一段，Clear 清空，Esc 退出。 |
| 视角和截图 | 左键拖动平移，滚轮缩放。按住右键或 Shift 加左键横拖，绕视口中心连续旋转，右拖顺时针。旋转时保持跟随和测距端点，不选取 Marker。悬停旋转按钮可查看手势说明，点击顺时针转 45°。Reset orientation 恢复方向。截图保留视角、轮次、时间与冻结标记，独立于结果 PNG。 |

新轮次重新建立订阅，重连时不混用新图与已冻结的旧图。图层勾选只代表希望显示。接收状态分别使用 Waiting、帧龄、Stale 或 Frozen。Marker 行区分 Waiting 与数量 0。持续没有有效 Marker 时建议经过已知标记并检查感知和 Pivot 日志。单层过期不遮挡其余数据。

## 4. 确认框、等待框和成果预览

| 长操作 | 完成或收起时的反馈 |
| --- | --- |
| 准备 / 开始 | 不定进度、真实已完成项、当前等待项。明确提示停止服务的影响。完成后回到 Ready to start 或 Mapping。 |
| 结束保存 | 直接调用 Picasso StopMapping，等待 D-Bus 回包最多 15 分钟。采集时长冻结，等待框单独计时。若 SSH 中断后仍能查到运行回执且操作持锁，显示 Waiting for device receipt。锁丢失且没有最终回执时提示现场核对，禁止重发。回包受理后状态仍为 1 时继续只读复查，结束按钮保持禁用。 |
| 预览 / 下载 | 先显示轮次和文件。总量未知用不定进度，已知后显示字节。校验失败不生成完成通知。 |
| 恢复 | 列出本次实际变更，逐项核对。失败仍保留结果和恢复记录。 |

现场条件由 FAE 阅读后按确认按钮，下一轮覆盖需明确点击 Accept & start。渲染图中的复选框展示确认意图。提交前 Cancel 和 Esc 返回原页面。提交后 Hide progress 或 Esc 只收起等待框。收起后在会话区保留步骤和 View progress，仅禁用本次建图中不能并行的按钮。离页确认说明其他任务仍可用、建图操作继续、VRS 不会自动恢复。提醒改址、换端口、删除机器人或方案前先保存结果并恢复原服务。浏览器突然关闭由后台保留状态和回收隧道。

**其他功能**　任务、导航、载具、电源、机器人和方案管理界面不显示建图占用告警，也不因建图模式禁用操作。准备或恢复确认框不要求先关闭其他功能。现场需自行协调会影响定位、服务或供电的操作。导航停车告警、电源重复操作提示和实际设备错误仍按各自流程展示。

![结束建图后等待 Picasso 保存](11_saving.png)

![保存后仅查看机器人生成的 PNG](14_preview.png)

预览保持原比例，默认 Fit，支持 1:1、缩放、平移和 Esc。PNG 单独可用时保留预览，隐藏已验证包提示并禁用下载。ZIP 单独可用时允许下载，标明 PNG 无法预览。传输成功显示已发送到浏览器，并请 FAE 核对本地保存结果。

## 5. 异常处理

| 界面状态 | 仍然可做 | 禁止或需要核对 |
| --- | --- | --- |
| [目标变更或删除](28_target_changed.png) | 从 Back to Robots 返回机器人列表，核对目标后重新进入。页面关闭旧确认框和监视，清空旧画面 | 不继续向旧地址申请操作。新登记若仍在采集，仅显示只读监视。网络短时中断不按目标删除处理 |
| [Preparation failed](20_prepare_failed.png) | 按提示查看磁盘、目录权限、sudo 授权、工具校验或感知故障。Copy diagnostics 提供操作、步骤、状态、观测时间与服务摘要。复查成功即清除过期的准备告警。Last state 时间表示设备观测时间。首次读取状态 2 且存在历史文件时提示保留已有文件 | 不允许直接开始，不掩盖已发生的停服 |
| [WS offline](09_disconnected.png) | 显示冻结底图和最新时间，Reconnect 仅修复监视。SSH 可用且本轮在采集时仍允许结束 | 清除动态层，不因画面中断丢弃建图操作记录 |
| SSH host key verification failed | 配置了指纹表但校验失败时显示 SSH unconfirmed，提示检查登记地址、端口和主机指纹。未配置指纹时按实际连接和设备状态展示 | 即使直连 WS 正常也不得绕过校验，检查状态不会触发建图 |
| SSH unavailable | 保留仍可信的监视数据，展示最后确认时间，恢复 SSH 后 Check status | 禁止凭仍在刷新的画面开始或结束 |
| [Save unconfirmed](12_unconfirmed.png) | 复查原作业、Picasso 和文件，查看脱敏详情 | 禁止再次发送结束、开始新轮或恢复 VRS |
| [Partial result](16_partial.png) | 可查看本轮有效 PNG。Check status 复核设备和文件，异常时可用 Copy diagnostics 复制诊断摘要 | ZIP 不可用时禁止下载、不显示交付完成 |
| [Mapping failed](17_exception.png) | 状态 4 时显示 Picasso exception 和 Prepare mapping 指引。SSH 和服务状态已确认且无其他建图操作时准备按钮可用，确认后先释放定位会话再重启 Picasso。Check status 和 Copy diagnostics 保留 | 禁止自动重置、直接开始或结束、恢复 VRS 和取件。SSH 失联或仍有作业时也禁用准备 |
| Transfer failed | 清理未完成的本地文件，单独重试传输 | 不再触发保存，源文件已变化时重新核验 |
| Restore failed | 保留原服务状态、当前状态和已保存文件。断线后 Check status 核对感知、Picasso 和原 VRS 状态。已恢复则退出，仍未恢复时由 FAE 重试 | 直至确认恢复前禁用准备和开始，不自动下发导航 |

![保存未确认时只允许查询，右侧保留设备状态与说明](12_unconfirmed.png)

## 6. 布局、可访问性及复现

桌面稿为 1600 × 1000。右栏为操作、结果和图层，低高度时优先保持操作可见，其余区域滚动。≤1040 px 缩小操作栏间距，≤850 px 在地图下放置操作区和结果区。窄屏示例为 720 × 1024。更窄时工具允许换行，操作和结果改为单列滚动。

沿用 Carbon 明暗主题，图层颜色辅以形状、线型或标签。图标提供英文可访问名称和焦点提示。对话框限制焦点范围，关闭后返回触发控件。阶段变化由读屏状态区通知，秒表和高频坐标不逐帧播报。键盘用户可用方向键移动测量光标，Enter 放置端点。

在仓库根目录运行 `python3 tools/generate_ui_sketches.py --robot-mapping` 可重新生成本目录的 PNG。生成器使用项目现有的 [TypeScript 渲染脚本](../../../../../src/scripts/robot-mapping/render.tsx)、[地图样例](../../../../../src/scripts/robot-mapping/floor.tsx)、[界面样式](../../../../../src/scripts/robot-mapping/screen.css) 与本地 Playwright Chromium。只渲染静态示意，不访问网络、机器人或附件。
