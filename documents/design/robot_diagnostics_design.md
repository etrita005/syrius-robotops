# 机器人诊断设计

## 接入协议

参考 `laser_view` 的订阅实现和机器人 `fastdds_websocket.yaml`。浏览器直连所选主机 `ws://<host>:10081`，不用 SSH 端口，不新增后端路由；适用于现场可信网络、浏览器可访问机器人，且页面允许明文 WebSocket 的部署。HTTPS 页面通常会被浏览器禁止直连 `ws://`，此部署不在本次范围。不得向公网开放机器人诊断端口。

| 分类 | topic | subscribe type | Range 字段 | 帧时间字段 |
| --- | --- | --- | --- | --- |
| 激光雷达 | `sensors_laser` | `dds_data::LaserPoints` | `msg.laser_points[*].range` | `msg.timestamp` |
| 线激光雷达 | `sensors_line_laser` | `dds_data::LaserPoints` | `msg.laser_points[*].range` | `msg.timestamp` |
| Sonar | `sensors_sonar` | `dds_data::SinglePointRanging` | `msg.range` | `msg.timstammp` |

开启连接后发送三类 `{op:"subscribe",topic,type}`，以便发现超出机型预期的设备。服务端无订阅 ACK；只处理 `{op:"publish",topic,msg}`，忽略 advertise 和未知消息。设备主键为 `(topic, msg.id.instance_id)`，因为 Sonar/线激光不依赖 `device_id`，且 `laser_view` 按 `instance_id` 区分。传感器帧时间是 Unix 秒（可含小数），不使用单个激光点的时间或浏览器收到帧的时间作为显示值。

## 状态和聚合

空闲 → 连接中 → 采集中 → 已结束或连接失败。10 秒未建连则提示失败。连接打开时开始计时，对每帧在线聚合，不存点云。以单调时钟判断周期边界，定时器延迟时不合并周期；同一设备的 Range 跨帧合并。时间戳取本周期最后收到的有效传感器帧的值，固定保留三位小数，原样显示，不转换为 UTC 或本地时间。每周期替换结果，实际实例行在本次开始到结束之间保留。结束或异常丢弃未完成窗口并停止计时、关闭连接；新会话忽略旧连接事件。离开组件时执行同样清理。

## UI/UX

[诊断浮窗线框图](../ui-ux/solution-management/robots/06_robot_diagnostics.png)

沿用 Carbon 的大号、可滚动浮窗和可键盘操作的 Tab。标题依次显示 `Diagnostics`、机器人名称（列表别名）、IP 或主机名（不含 SSH 端口），以及有值时的 `ThingId`。关闭按钮与 Tab 分离。控制区由 `Acquisition period (s)` 输入、`Start`、`Stop` 及状态组成，窄屏允许换行。按类别预置 `instance_id` 为 `0` 到 `数量 - 1` 的行，额外实例也按数值排序展示；没有预期也没有实际实例时不展示空组。表列为 `Sensor` / `Min Range (m)` / `Max Range (m)`。界面文案全部使用英文。

```text
Robot actions: [power icon] [restart icon] [Diagnostics] …
┌─ Diagnostics · AGV-01 · 192.168.1.101 · ThingId: M000000000000 [×] ┐
│ [LiDAR / Sonar Obstacle Detection]                                 │
│ Acquisition period (s) [ 1 ]  [Start] [Stop]     Collecting        │
│ Latest sensor data timestamp: 1800000001.750                          │
│ Sensor                      Min Range (m)   Max Range (m)          │
│ LiDAR (expected 2)                                                  │
│ Instance 0                         0.40              2.50          │
│ Instance 1                            —                 —           │
│ … Line LiDAR / Sonar                                                │
└─────────────────────────────────────────────────────────────────────┘
```
