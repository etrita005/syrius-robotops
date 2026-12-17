# Robots / CSV Import & Export UI-UX 规格

> 所属层级：Solution Management → Robots → Import / Export
> 对应需求：`documents/requirements/robot_csv_import_export_requirements.md`

## 1. 信息架构

机器人 CSV 功能是当前解决方案 Robots 子页面的工具能力，不增加顶层导航，也不改变 Add Robot 单台添加流程。

页面标题区固定提供：

1. `Download Template`
2. `Import CSV`
3. `Export CSV`

空列表同样显示模板和导入入口；Export CSV 禁用。非空列表中，现有搜索、Add Robot、Batch Delete、Sort、Grid/List 的位置和行为保持不变。

## 2. 线框索引

| 文件 | 场景 |
|---|---|
| `01_robots_actions.png` | 非空列表与三个 CSV 操作入口 |
| `02_import_csv_select.png` | Import Robots 文件选择状态 |
| `03_import_csv_result.png` | 部分成功、部分跳过的结果状态 |
| `04_export_csv.png` | 浏览器导出完成反馈 |

## 3. 页面操作区

### 3.1 默认状态

- 标题 `Robots` 左侧对齐；CSV 操作在右侧按 Download Template → Import CSV → Export CSV 排列。
- Import CSV 使用 primary 或 secondary 强调；Export CSV 使用 tertiary/secondary，避免与 Add Robot 的主操作竞争。
- 机器人工具栏中的 `Add Robot`、`Batch Delete`、`Sort` 和 Grid/List 操作按钮统一使用 Carbon `size="sm"`（32px），保持同一行高度一致。
- 窄屏下按钮可换行，不能挤压搜索框或覆盖 Grid/List 控件。
- 请求中只禁用对应操作；导入请求中 Import 按钮禁用并显示加载状态。

### 3.2 空状态

保留：

- `No robots yet`
- `Add robots to this solution to manage them.`
- `Add your first robot`

标题区仍可使用 Download Template 和 Import CSV。Export CSV 的 disabled tooltip 为 `No robots to export`。

## 4. Import Robots 对话框

### 4.1 文件选择状态

标题：`Import Robots`

说明文案：

```text
Upload a CSV file to add robots to this solution.
Required: Robot Name, IP. Optional: Port (defaults to 22).
IP supports the existing IPv4 and mDNS address formats.
```

操作与内容：

- `Download Template` 次级按钮。
- 拖放/文件选择区，按钮 `Browse files`，隐藏 input 的 accept 为 `.csv,text/csv`。
- 选择后显示文件名和 KiB 大小，并提供 `Change file`。
- Footer：`Cancel`、`Import`；无文件时 Import disabled。
- 示例只作为帮助文本展示，不写入模板：

```text
Example: AGV-01,192.168.1.101,22
```

### 4.2 导入中状态

- 显示 `Importing robots...`。
- Import 和关闭操作禁用，避免同一文件重复提交。
- 不显示虚假的百分比；后端完成前使用 indeterminate loading。

### 4.3 结果状态

标题保持 `Import Robots`，正文首先显示汇总：

```text
Import completed
2 imported, 2 skipped
```

全部成功时使用成功样式；有 skipped 时使用 warning 样式，但标题不得写成 Import failed。

跳过表：

| Row | Reason |
|---|---|
| 3 | A robot with address 10.0.0.1:22 already exists. |
| 5 | Port must be an integer between 1 and 65535. |

- 表格区域设置最大高度和纵向滚动。
- 行号指原始 CSV 记录起始行，表头为第 1 行。
- Footer 提供 `Import another` 和 `Close`。
- 结果出现后，后台列表已包含 imported 项；关闭不再次导入。

### 4.4 文件级错误状态

- 使用 inline error 通知显示后端 message，例如 `Missing required CSV header: IP.`。
- `Try again` 返回文件选择状态，清除旧文件与旧错误。
- `Close` 关闭对话框。
- 行级错误不使用此状态，而进入结果状态。

## 5. 模板与导出反馈

### 5.1 模板

- 点击后直接触发浏览器下载，无额外界面。
- 文件名 `robot-import-template.csv`。
- 失败时使用持续错误 toast：`Template download failed`。

### 5.2 导出

- 请求中按钮文案保持 Export CSV，配合 loading/disabled。
- 下载文件名示例：`robots-customer-a-2026-12-10T04-33-36-000Z.csv`。
- 成功 toast：标题 `Export complete`，正文 `Robot list exported.`。
- 失败 toast：标题 `Export failed`，正文为请求错误，持续显示。
- 不展示动态字段配置器；列由数据是否非空自动决定。

## 6. 可访问性与交互细节

- 所有图标按钮具备可读 label；本功能主要使用带文字按钮。
- 文件选择可通过键盘完成，拖放不是唯一方式。
- 加载、成功、错误和结果汇总使用可读文本，不仅依赖颜色。
- Toast 与 Modal 不重复宣告同一错误；导入错误留在 Modal，下载错误使用 Toast。
- 长文件名截断时保留完整 `title`；跳过原因允许换行。
- Modal 关闭后焦点返回 Import CSV 按钮。

## 7. 响应式与视觉

- 遵循 Carbon Design System 的 Modal、Button、InlineLoading、DataTable、InlineNotification 模式。
- 桌面线框基准宽度 1200 px；内容区左侧保留现有 220 px 侧栏。
- 对话框中等宽度，结果表格比选择状态需要更多垂直空间，但不全屏。
- 主题颜色沿用现有 Carbon light/dark token，不在实现中新增硬编码主题切换逻辑。
