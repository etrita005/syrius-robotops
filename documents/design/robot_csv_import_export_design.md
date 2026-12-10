# 机器人列表 CSV 模板导入与列表导出软件设计

> 对应需求：`documents/requirements/robot_csv_import_export_requirements.md`
> 父设计：`documents/design/solution_management_design.md`
> 状态：已确认，可用于实现

## 1. 设计目标与约束

本设计在现有 `RobotService`、机器人 MemStore/SSE 刷新机制和 Robots 页面之上增加 CSV 能力，遵循以下约束：

- 机器人创建的唯一业务入口仍为 `RobotService.create()`，避免批量导入绕过地址唯一性、持久化或缓存初始化。
- CSV 是独立传输格式，不扩展 `StoredRobotData`，不持久化动态信息列。
- 后端为格式与校验的权威来源；前端不另写一套业务校验规则。
- 不新增 Task Resolver，不创建用户 flow，不需要修改 `backend_task_design.md`。
- 不引入全局依赖。首版优先使用一个小型、可测试的内部 CSV 解析/序列化模块，不增加第三方运行时依赖。

## 2. 总体结构

```text
Browser
  └─ components/robots/
      ├─ RobotsView.tsx                 # 下载/导入/导出入口与反馈
      └─ ImportRobotsModal.tsx          # 新增：选择、导入中、结果、错误状态
  └─ api/robotApi.ts                    # Blob 下载、multipart 上传
  └─ hooks/useRobots.ts                 # 导入成功后合并列表并建立既有 SSE 订阅

Backend
  └─ routes/robotRoutes.ts              # 三个 HTTP 端点，注意静态路由优先
  └─ services/robotCsvService.ts        # 新增：模板、解析、逐行导入、动态列导出
  └─ services/robotService.ts           # 复用 list/getRobotInfoList/create
  └─ types/robot.ts                     # CSV 结果类型（或集中在 service 中导出）
```

`RobotCsvService` 通过构造函数接收 `RobotService`，不直接访问 ObjectStore、MemStore 或 SSH。

## 3. HTTP API 设计

### 3.1 下载模板

`GET /api/solutions/:solutionId/robots/csv-template`

无请求体。响应：

```http
200 OK
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="robot-import-template.csv"
Cache-Control: no-store
```

Body 为 UTF-8 BOM 加：

```text
Robot Name,IP,Port\r\n
```

模板是静态内容，不需要读取机器人列表；`solutionId` 仅保持 API 归属一致。

### 3.2 导出列表

`GET /api/solutions/:solutionId/robots/export`

成功响应：

```http
200 OK
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="robots-{solutionId}-{timestamp}.csv"
Cache-Control: no-store
```

- `timestamp` 可由 `new Date().toISOString().replace(/[:.]/g, "-")` 生成。
- 服务调用 `robotService.getRobotInfoList(solutionId)` 获取当前存储数据与缓存快照。
- 不存在解决方案返回既有 `SOLUTION_NOT_FOUND` / 404。
- 未预期异常记录 Pino 结构化日志并返回 `ROBOT_EXPORT_FAILED` / 500。

### 3.3 导入列表

`POST /api/solutions/:solutionId/robots/import`

请求：

```http
Content-Type: multipart/form-data
```

字段：`file`，单个 CSV 文件。使用 `c.req.parseBody()`，不要手动设置前端的 multipart Content-Type。

正常响应（包括部分或全部行跳过）：

```http
200 OK
Content-Type: application/json
```

```json
{
  "ok": true,
  "totalRows": 4,
  "importedCount": 2,
  "skippedCount": 2,
  "imported": [
    { "row": 2, "robot": { "id": "robot-a1b2c3", "alias": "AGV-01", "address": "10.0.0.1", "addressType": "ip", "port": 22, "createdAt": "...", "updatedAt": "..." } }
  ],
  "skipped": [
    { "row": 4, "code": "DUPLICATE_ADDRESS", "message": "A robot with address 10.0.0.2:22 already exists." }
  ]
}
```

约束：`totalRows = importedCount + skippedCount`，空白行不参与计数。文件级错误使用需求文档第 7 节定义的错误码。

### 3.4 路由注册顺序

`robotRoutes.ts` 已存在 `GET "/:robotId"`。必须将 `GET "/csv-template"` 和 `GET "/export"` 注册在该动态路由之前，否则会被当作 robotId。`POST "/import"` 也与其他静态路由集中放置，提升可读性。

## 4. 服务层设计

### 4.1 类型

```typescript
export interface ImportedRobotRow {
  row: number;
  robot: StoredRobotData;
}

export interface SkippedRobotRow {
  row: number;
  code:
    | "INVALID_COLUMN_COUNT"
    | "INVALID_NAME"
    | "INVALID_ADDRESS"
    | "INVALID_PORT"
    | "DUPLICATE_ADDRESS";
  message: string;
}

export interface RobotCsvImportResult {
  ok: true;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  imported: ImportedRobotRow[];
  skipped: SkippedRobotRow[];
}

export class RobotCsvService {
  constructor(private robotService: RobotService) {}
  getTemplate(): string;
  importCsv(solutionId: string, content: Buffer): Promise<RobotCsvImportResult>;
  exportCsv(solutionId: string): Promise<string>;
}
```

路由可在文件级校验失败时返回 `{ error, message }`，无需为每种 CSV 格式错误扩张全局 `AppError` 继承体系；若新增异常类，应保持现有 AppError 模式。

### 4.2 CSV 解析器

内部解析器接收 UTF-8 文本并返回带起始行号的记录：

```typescript
interface CsvRecord {
  row: number;       // 记录起始物理行号，表头为 1
  cells: string[];
}
```

解析状态至少包括：字段开始、未加引号字段、加引号字段、引号后的转义判断。要求：

- 去除输入开头的一个 BOM；使用 `TextDecoder("utf-8", { fatal: true })` 拒绝非法 UTF-8。
- 支持 `,`、CRLF、LF；CRLF 作为一个换行处理。
- 加引号字段中的逗号、CR/LF 和 `""` 按 CSV 规则处理。
- 未闭合引号、引号字段闭合后出现非法字符等属于 `INVALID_CSV`。
- 每条记录保存起始行号；多行字段会增加后续记录的物理行号。
- 忽略 `cells.every(cell => cell.trim() === "")` 的数据行。
- 空输入或无表头进入 `EMPTY_CSV`；非空数据行超过 1000 进入 `CSV_TOO_MANY_ROWS`。

### 4.3 表头归一化

```text
normalizeHeader(value) = value.trim().toLowerCase()
```

必需：`robot name`、`ip`。可选：`port`。允许但忽略的导出附加列：

```text
model, robot sn, thingid, vendorid, productid,
mainboard sn, mainboard id, main som sn, l4t, movebase, ggr
```

未知或重复归一化表头使整个文件返回 `INVALID_CSV_HEADERS`。通过表头索引取值，不依赖导入列顺序。

### 4.4 行校验与创建

对每条非空数据记录：

1. `cells.length > headers.length` → `INVALID_COLUMN_COUNT`。
2. `cells.length < headers.length` 时在末尾补空字符串，因此省略可选 Port 合法。
3. `name = value("Robot Name").trim()`；空或长度大于 128 → `INVALID_NAME`。
4. `host = value("IP").trim()`；空、包含 `:`、长度超过现有上限 → `INVALID_ADDRESS`。端口只能由 Port 列提供，避免双来源。
5. `portText = value("Port").trim()`；空时端口为 22，否则必须满足 `/^[0-9]+$/`、转换为整数且位于 1–65535。
6. 通过现有 `parseAddressInput(host + ":" + port)` 得到 `addressType` 并复用地址规则。解析失败 → `INVALID_ADDRESS`。
7. 以 `${host}:${port}` 作为创建输入，`alias = name` 调用 `robotService.create()`。
8. 捕获 `RobotAddressExistsError` / `ROBOT_ADDRESS_EXISTS`，转换成 `DUPLICATE_ADDRESS` 跳过项；其余系统异常继续抛出。

在循环开始前通过 `robotService.list(solutionId)` 验证解决方案并取得已有地址集合。维护 `seenAddresses`，每成功创建一条立即加入。键为解析后的 `address + ":" + port`，与现有唯一性比较保持相同的大小写语义。

`create()` 内仍有最终唯一性检查，可处理并发创建；不得只依赖预检查。所有记录顺序处理，避免并发写入导致结果顺序和重复判定不稳定。

文件级校验应在任何 `create()` 之前完成。业务行校验可按行继续。若对象存储等系统错误中断请求，错误响应为 500；已经成功创建的记录不谎称全部回滚，前端应通过错误提示要求用户核对列表后重试。

### 4.5 CSV 序列化

统一的 `serializeCsv(headers, rows)` 负责：

- 单元格转换为字符串；`null` / `undefined` 为空。
- 含逗号、双引号、CR 或 LF 的字段用双引号包围，内部 `"` 替换为 `""`。
- 每行以 CRLF 连接，最后一行也以 CRLF 结束。
- 最前添加 UTF-8 BOM（由返回给路由的字符串/Buffer 统一处理，避免重复 BOM）。

模板和导出共用序列化器，保证格式一致。

### 4.6 动态列导出

使用描述符数组消除重复映射：

```typescript
const OPTIONAL_COLUMNS = [
  { header: "Model", select: r => r.basicInfo?.model },
  { header: "Robot SN", select: r => r.basicInfo?.robotSn },
  { header: "ThingId", select: r => r.basicInfo?.thingsId },
  { header: "VendorId", select: r => r.basicInfo?.vendorId },
  { header: "ProductId", select: r => r.basicInfo?.productId },
  { header: "Mainboard SN", select: r => r.basicInfo?.mainBoardSn },
  { header: "Mainboard ID", select: r => r.basicInfo?.mainBoardId },
  { header: "Main SOM SN", select: r => r.basicInfo?.mainSomSn },
  { header: "L4T", select: r => r.softwareInfo?.l4tVersion },
  { header: "Movebase", select: r => r.softwareInfo?.movebaseVersion },
  { header: "GGR", select: r => r.softwareInfo?.ggrVersion },
];
```

对每列先规范化所有值为 `value?.trim() ?? ""`，以 `some(value.length > 0)` 决定是否保留，再生成行。固定三列不受此过滤影响。不得调用前端 `enrichRobotFromBackend()`，因此不会导出 `...` 或 mock 兜底值。

## 5. 前端设计

### 5.1 API Client

`robotApi.ts` 新增：

```typescript
fetchRobotCsvTemplate(solutionId: string, signal?: AbortSignal): Promise<Blob>;
exportRobotsCsv(solutionId: string, signal?: AbortSignal): Promise<Blob>;
importRobotsCsv(
  solutionId: string,
  file: File,
  signal?: AbortSignal
): Promise<RobotCsvImportResult>;
```

- 下载使用原生 `fetch()` + `response.blob()`；上传使用 `FormData`。
- 非 2xx 时先尝试解析 `{ message }`，否则使用 `HTTP {status}`。
- 可提取公共的 `downloadBlob(blob, fileName)` 浏览器辅助函数；创建临时 `<a>`，点击后移除并 `URL.revokeObjectURL()`。
- 文件名由前端按约定生成，模板固定文件名；若解析 Content-Disposition，应只作为增强，不依赖复杂编码。

### 5.2 useRobots

新增 `importRobots(file)`：

1. 调用 `importRobotsCsv(solutionId, file)`。
2. 将 `result.imported` 中的 `StoredRobotData` 按返回顺序通过 `enrichRobot()` 转为前端对象。
3. 追加到当前列表；重复行没有返回新对象，因此不会覆盖现有项。
4. 对每个新对象调用既有 `subscribeRobotSse()`，使基础信息和软件版本后续正常推送。
5. 返回完整 `RobotCsvImportResult` 给结果对话框。

不得在导入完成后清空整个 SSE 管理器的共享连接。新增机器人只增加 key 过滤订阅，网络连接仍为一个。

### 5.3 RobotsView

标题区操作：

```text
[Download Template] [Import CSV] [Export CSV]
```

- 非空列表保留现有搜索、Add Robot、Batch Delete、Sort、Grid/List。
- 空状态仍保留 Add your first robot，同时标题区允许模板下载和导入。
- `exporting`、`downloadingTemplate` 状态避免重复点击。
- Export CSV 在 `robots.length === 0` 或请求中时禁用。
- 导出成功后显示成功 toast；失败显示持续错误 toast。

### 5.4 ImportRobotsModal

状态机：

```text
select → importing → result
   │          │
   └──────────┴→ error → select（Try again）
```

- `select`：字段说明、模板下载、原生 file input（`accept=".csv,text/csv"`）或拖放区、文件名/大小、Cancel、Import。
- 前端检查扩展名、非空和 1 MiB 上限；后端仍执行完整校验。
- `importing`：InlineLoading，禁用 Import 和关闭，避免重复请求。
- `result`：Imported / Skipped 计数和跳过原因表；提供 Close、Import another。
- `error`：显示后端 message，提供 Try again / Close。
- 对话框卸载时清理临时状态；对象 URL 只在下载辅助函数内短暂存在。

## 6. 关键时序

### 6.1 导入

```mermaid
sequenceDiagram
  participant FAE
  participant UI as ImportRobotsModal
  participant API as robotApi
  participant CSV as RobotCsvService
  participant RS as RobotService
  participant OS as ObjectStore

  FAE->>UI: 选择 CSV 并点击 Import
  UI->>API: multipart file
  API->>CSV: importCsv(solutionId, buffer)
  CSV->>CSV: UTF-8 / CSV / header validation
  CSV->>RS: list(solutionId)
  loop 每条非空数据行，按文件顺序
    CSV->>CSV: row validation
    alt 合法且地址不重复
      CSV->>RS: create(address:port, alias)
      RS->>OS: persist robot
      RS->>RS: initialize MemStore refresh
      CSV->>CSV: append imported + seenAddresses
    else 无效或重复
      CSV->>CSV: append skipped(row, code, message)
    end
  end
  CSV-->>UI: imported / skipped result
  UI->>UI: append robots and subscribe existing SSE keys
  UI-->>FAE: result summary and row reasons
```

### 6.2 导出

```mermaid
sequenceDiagram
  participant FAE
  participant UI as RobotsView
  participant API as robotApi
  participant CSV as RobotCsvService
  participant RS as RobotService

  FAE->>UI: Export CSV
  UI->>API: GET /robots/export
  API->>CSV: exportCsv(solutionId)
  CSV->>RS: getRobotInfoList(solutionId)
  RS-->>CSV: stored robots + current info snapshots
  CSV->>CSV: select populated optional columns
  CSV->>CSV: serialize UTF-8 CSV
  CSV-->>UI: attachment Blob
  UI->>UI: browser download + revoke object URL
  UI-->>FAE: success toast
```

## 7. 测试设计

- CSV 纯函数：BOM、LF/CRLF、引号、逗号、多行字段、非法结构、Unicode、序列化转义。
- 服务：默认端口、地址类型、名称、行级错误、已有/文件内重复、结果计数、全跳过、动态列省略和映射。
- 路由：Content-Type/Disposition、multipart 文件错误、静态路由不落入 `:robotId`、解决方案不存在。
- E2E：模板下载、空列表导入、部分跳过、CSV 特殊字符、全量导出与动态列、导出再导入。
- 后端测试加入现有 `src/backend/src/test.ts`；E2E 建议新增 `src/e2e-test/tests/robot-csv-import-export.spec.ts`，用例 ID 与 `documents/test/robot_csv_import_export_test_cases.md` 对齐。

## 8. 兼容性与文档同步

- 既有单台 Add Robot、编辑、删除和 SSE 行为保持不变。
- 原设计中的“No batch add tab”指 Add Robot 弹窗内不增加批量 Tab；本功能使用独立 Import Robots 弹窗，不冲突。
- 本功能不修改任务 Resolver，因此无需增加后端任务设计条目。
- 实现后同步父需求、父设计、测试用例、README 和 UI 线框；若实际接口与本设计有差异，以实现验证后的契约为准并同步修订。
