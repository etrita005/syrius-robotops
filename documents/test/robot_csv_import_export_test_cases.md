# 机器人列表 CSV 模板导入与列表导出测试用例

> 对应需求：`documents/requirements/robot_csv_import_export_requirements.md`
> 对应设计：`documents/design/robot_csv_import_export_design.md`

## 1. 测试范围与数据

测试层级：

- Backend Unit / Integration：`src/backend/src/test.ts`，ID 使用 `TC-ROB-CSV-*`。
- Frontend E2E：`src/e2e-test/tests/robot-csv-import-export.spec.ts`，ID 使用 `TC-E2E-ROB-CSV-*`。
- 回归：既有 Robot Management、Solution Management、共享 SSE 测试。

通用前置条件：测试解决方案存在；除明确测试不存在解决方案外，所有请求使用有效 `solutionId`。动态信息测试通过 MemStore 或测试服务注入确定值，不依赖真实机器人。

## 2. 后端单元与集成测试

### TC-ROB-CSV-001：模板内容与响应头

- 优先级：High
- 操作：GET `/api/solutions/{solutionId}/robots/csv-template`
- 预期：200；`text/csv; charset=utf-8`；附件名为 `robot-import-template.csv`；正文有且只有一个 UTF-8 BOM，表头为 `Robot Name,IP,Port`，无示例数据行。

### TC-ROB-CSV-002：导入最小合法文件

- 输入：`Robot Name,IP` + `AGV-01,192.168.1.10`
- 预期：200；totalRows/importedCount 为 1，skippedCount 为 0；持久化 alias=AGV-01、address=192.168.1.10、port=22、addressType=ip。

### TC-ROB-CSV-003：指定端口与 mDNS

- 输入：`AGV-02,robot-02.local,2222`
- 预期：port=2222，addressType=mdns，alias=AGV-02。

### TC-ROB-CSV-004：BOM、CRLF、表头顺序及大小写

- 输入：带 BOM；`port,ip,robot name`；CRLF 换行。
- 预期：按名称而非位置识别列，成功创建，端口正确。

### TC-ROB-CSV-005：CSV 引号与 Unicode 往返

- 输入名称：`"搬运, AGV ""甲"""`，即包含逗号、双引号和中文。
- 预期：名称被完整保存；随后导出再解析得到相同名称。

### TC-ROB-CSV-006：多行字段与原始行号

- 输入：第一条合法名称使用带引号的换行，其后一条为无效端口。
- 预期：多行字段解析正确；无效项 row 为其实际起始物理行号，而不是简单记录索引。

### TC-ROB-CSV-007：非法 UTF-8

- 输入：包含非法 UTF-8 字节序列的 Buffer。
- 预期：400 INVALID_CSV；列表不变。

### TC-ROB-CSV-008：CSV 结构损坏

- 输入：加引号字段未闭合。
- 预期：400 INVALID_CSV；不创建任何机器人。

### TC-ROB-CSV-009：缺少必需表头

- 输入：只有 `Robot Name,Port`。
- 预期：400 INVALID_CSV_HEADERS；不创建任何机器人。

### TC-ROB-CSV-010：未知或重复表头

- 输入 1：包含 `Notes`；输入 2：两个归一化后相同的 `IP`。
- 预期：均返回 400 INVALID_CSV_HEADERS；不创建机器人。

### TC-ROB-CSV-011：空文件与空白行

- 输入 1：零字节；输入 2：只有空白行。
- 预期：400 INVALID_INPUT 或 EMPTY_CSV（与 API 约定一致），无创建。
- 合法文件中穿插的空白行应被忽略且不计入 totalRows。

### TC-ROB-CSV-012：文件与行数限制

- 输入：大于 1 MiB 的文件，以及 1001 条非空数据行。
- 预期：分别返回 CSV_FILE_TOO_LARGE、CSV_TOO_MANY_ROWS；不创建机器人。

### TC-ROB-CSV-013：逐行字段校验并继续

- 文件依次包含：合法行、空名称、超长名称、空地址、带 `:` 的地址、非数字端口、端口 0、端口 65536、最后一个合法行。
- 预期：200；仅首尾两条导入；其余按 INVALID_NAME / INVALID_ADDRESS / INVALID_PORT 跳过；行号准确。

### TC-ROB-CSV-014：字段不足与字段过多

- 输入：三列表头下，一行只有 Robot Name/IP（Port 缺失），一行字段数大于表头。
- 预期：前者 Port 作为空值默认 22；后者 INVALID_COLUMN_COUNT；totalRows 计数准确。

### TC-ROB-CSV-015：已有地址跳过且不覆盖

- 前置：已有 alias=Original，address=10.0.0.1，port=22。
- 输入：同地址的新名称行，加一个不同地址合法行。
- 预期：重复行 DUPLICATE_ADDRESS；Original 名称不变；合法行导入。

### TC-ROB-CSV-016：默认端口与显式 22 冲突

- 前置：已有 10.0.0.1:22。
- 输入：10.0.0.1 且 Port 留空。
- 预期：DUPLICATE_ADDRESS。

### TC-ROB-CSV-017：文件内重复

- 输入：同一文件两次出现相同 host+port，名称不同；中间夹一条其他合法行。
- 预期：第一次和中间合法行成功，后续重复行跳过；创建顺序与文件顺序一致。

### TC-ROB-CSV-018：全部行跳过仍正常返回

- 前置：所有输入地址已存在。
- 预期：200，ok=true，importedCount=0，skippedCount=totalRows，imported 为空，已有列表不变。

### TC-ROB-CSV-019：导出固定列及基础信息全部字段

- 前置：两台机器人，名称/IP/端口已知；至少一台有 Model、Robot SN、ThingId、VendorId、ProductId、Mainboard SN、Mainboard ID、Main SOM SN。
- 预期：列顺序与需求 4.2 一致；字段映射准确；所有机器人行均存在。

### TC-ROB-CSV-020：软件版本映射与范围

- 前置：缓存包含 l4tVersion、movebaseVersion、ggrVersion 和 minimalSystemVersion。
- 预期：输出 L4T、Movebase、GGR；不输出 minimalSystemVersion / megacosmOS 列。

### TC-ROB-CSV-021：可选列全局省略与单元格留空

- 前置：robot A 有 Model 和 GGR，robot B 无 Model 和 GGR；所有机器人均无 L4T。
- 预期：Model、GGR 列保留，B 对应单元格为空；L4T 列完全省略。

### TC-ROB-CSV-022：占位符和空白不是导出值

- 前置：动态信息为空或纯空白；前端展示对象可能含 `...`。
- 预期：后端导出不包含对应可选列，不出现 `...`。

### TC-ROB-CSV-023：空列表导出

- 预期：200；只包含 Robot Name、IP、Port 表头，无可选列，无数据行。

### TC-ROB-CSV-024：导出范围不受 UI 参数影响

- 操作：携带无关 search/sort/selected 查询参数或不传参数调用导出。
- 预期：均返回当前解决方案全部机器人，保持后端列表顺序。

### TC-ROB-CSV-025：导出文件可直接再导入

- 操作：从解决方案 A 导出含附加信息列的 CSV，上传到空解决方案 B。
- 预期：B 创建相同名称/地址/端口；附加信息没有写入 StoredRobotData，也不直接成为 MemStore 值。

### TC-ROB-CSV-026：CSV 特殊字符导出转义

- 前置：alias 含逗号、双引号、换行和中文，动态值含逗号。
- 预期：输出可被标准 CSV 解析器还原为相同单元格；记录数不因字段内换行错误增加。

### TC-ROB-CSV-027：解决方案不存在及静态路由

- 操作：对不存在的 solutionId 调用导入/导出；同时确认 `/csv-template`、`/export` 不被解析为 robotId。
- 预期：导入/导出返回 404 SOLUTION_NOT_FOUND；模板和导出不会返回 ROBOT_NOT_FOUND。

### TC-ROB-CSV-027b：上传文件基础校验

- 操作：分别上传非 `.csv` 文件、缺少 file 字段的 multipart 请求和零字节文件。
- 预期：依次返回 400 UNSUPPORTED_FILE_TYPE、INVALID_INPUT、INVALID_INPUT；不创建机器人。

### TC-ROB-CSV-027c：系统错误明确提示可能已导入前置行

- 操作：第一行为合法机器人，第二行创建时模拟对象存储系统错误。
- 预期：返回 500 ROBOT_IMPORT_FAILED；错误信息要求重试前核对列表；第一台机器人确实已持久化，响应不得暗示整个导入已回滚。

## 3. Playwright E2E 测试

### TC-E2E-ROB-CSV-001：下载模板

- 步骤：进入空解决方案 Robots；点击 Download Template；等待 Playwright download。
- 预期：建议文件名为 `robot-import-template.csv`；保存后解码内容包含正确表头，无示例机器人。

### TC-E2E-ROB-CSV-002：从空列表导入并建立现有订阅

- 步骤：上传包含 IPv4 默认端口和 mDNS 指定端口的 CSV；确认 Import；关闭结果。
- 预期：结果 Imported=2、Skipped=0；两个机器人出现在列表；共享 `/api/sse` 网络连接仍为 1；既有列表恢复行为不回归。

### TC-E2E-ROB-CSV-003：部分成功结果及原因展示

- 步骤：先添加一个机器人，再导入包含已有地址、无效端口和两个合法行的文件。
- 预期：Imported=2、Skipped=2；结果表显示正确原始行号与原因；已有机器人名称未变；合法机器人可见。

### TC-E2E-ROB-CSV-004：文件级错误可重试

- 步骤：选择缺 IP 表头的 CSV 并导入；观察错误；点击 Try again，改选合法文件。
- 预期：第一次显示后端错误且不创建机器人；重试可成功，不重复提交或残留旧错误。

### TC-E2E-ROB-CSV-005：导出全量列表及动态空列

- 步骤：准备至少两个机器人；设置搜索词使页面仅显示一个，并勾选另一台；点击 Export CSV；保存下载文件。
- 预期：文件包含两个机器人，而非筛选或勾选子集；固定列存在；mock 已有动态字段按数据输出；全空字段列省略。

### TC-E2E-ROB-CSV-006：特殊名称导入后导出

- 步骤：导入名称含逗号、双引号和中文的机器人，再导出。
- 预期：列表名称正确；下载 CSV 解析后名称一致；Port 为数字文本。

### TC-E2E-ROB-CSV-007：导出文件再导入到另一解决方案

- 步骤：解决方案 A 导出；切换/创建空解决方案 B；在 B 的 Import Robots 中选择刚下载文件。
- 预期：名称、IP、端口导入成功；结果无表头错误；附加信息列不阻止导入。

### TC-E2E-ROB-CSV-008：空列表导出禁用和重复提交保护

- 步骤：空列表检查 Export CSV；选择合法文件后快速重复点击 Import。
- 预期：空列表 Export CSV 禁用；导入中按钮禁用且只发出一次 import 请求。

## 4. 回归与通过标准

1. 新增后端测试全部通过，既有 RobotService、Robot Routes、MemStore、SSE 测试无回归。
2. 新增 E2E 全部通过，既有 `robot-management.spec.ts` 和 `solution-management.spec.ts` 无回归。
3. 前端 TypeScript/Vite build 与后端 TypeScript build 通过，无未使用导入和新增警告。
4. 重新运行 `tools/generate_ui_sketches.py` 后线框与实现一致。
5. 文档中的端点、字段、错误码、按钮文案和测试 ID 与最终代码一致。

## 5. 本次执行记录

执行日期：2026-12-10。

| 层级 | 命令/范围 | 结果 |
|---|---|---|
| Backend CSV 定向 | `npx tsx --test --test-force-exit --test-name-pattern "Robot CSV" src/test.ts` | 31 passed |
| CSV 往返属性检查 | 1000 组确定性随机字段的 `serializeCsv` / `parseCsvRecords` 往返 | 1000 cases passed |
| Backend 全量 | `npm --workspace backend run test` | 453 passed |
| Backend 类型检查 | `npx tsc --noEmit -p .` | passed |
| Frontend build | `npm run build:frontend` | passed（仅既有 Vite chunk/dynamic-import 警告） |
| CSV E2E | `npx playwright test tests/robot-csv-import-export.spec.ts` | 8 passed |
| Robot + Solution E2E | `npx playwright test tests/robot-management.spec.ts tests/solution-management.spec.ts` | 27 passed |
| 同名机器人回归 | `TC-E2E-ROB-019`（含于机器人 E2E） | passed |

Playwright 在当前环境使用隔离的 Chromium 运行库目录（`LD_LIBRARY_PATH`），未安装系统级包。
