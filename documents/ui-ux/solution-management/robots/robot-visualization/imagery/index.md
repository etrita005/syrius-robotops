# Robot Visualization / Imagery

[界面规格](../ui_ux_spec.md) · [需求](../../../../../requirements/robot_visualization_requirements.md) · [设计](../../../../../design/robot_visualization_design.md) · [测试用例](../../../../../test/robot_visualization_test_cases.md)

## 01 · 选择画面

Camera、Top camera 和 Depth 各自控制开关和帧率。默认关闭，收到首个有效帧后才显示放大图标。点击画面或聚焦后按 Enter 或 Space 打开。图中的色条和深度渐变是模拟测试帧。

![三路实时画面与独立帧率](01_streams.png)

## 02 · 放大相机

浮窗上方标明来源、尺寸和编码。下方左侧显示最近成功帧的时间戳与实测更新频率，右侧为原有帧率档位。Full 表示不额外限制解码频率。画面保持原比例和方向。导航可停止时，底栏另有 Stop navigation。

![以原来的 5 fps 档位放大普通相机画面](02_camera.png)

## 03 · 在窄屏查看深度

通过 Panels → Imagery 打开深度图。伪彩和无效像素与缩略图一致。关闭按钮或 Esc 返回原画面，保持 Imagery 展开。断线时关闭浮窗并清除旧画面，恢复连接后由用户重新放大。

![320 × 568 视口的实时深度浮窗](03_depth_mobile.png)

使用 `tools/generate_ui_sketches.py --robot-visualization` 生成图稿。
