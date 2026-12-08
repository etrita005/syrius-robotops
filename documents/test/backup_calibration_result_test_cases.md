# Backup Calibration Result — 测试用例设计文档

## 1. 概述

本文档定义 "Backup Calibration Result" 功能的测试用例，覆盖后端单元测试、DAG 集成测试与前端 E2E 测试。

---

## 2. 后端单元测试

测试执行命令：`npm --workspace backend run test`（在 `src/` 目录下执行）

### TC-UNIT-BACKUP-CALIB-001: 构建参数覆盖远端路径与本地文件名

**前置条件**：无

**测试步骤**：
1. 创建 `BackupCalibrationResultTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1", robotAlias: "Robot-01", localTargetDir: "/tmp/out" })`

**预期结果**：
- `remoteFilePath` 为 `/tmp/formal_zone_backup.zip`
- `localFileName` 为 `Robot-01_formal_zone.zip`
- `localTargetDir` 保持为 `/tmp/out`
- `verifyChecksum` 默认为 `true`

### TC-UNIT-BACKUP-CALIB-002: Alias 非法字符清洗

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams`，`robotAlias` 传入 `" A/B:C*D? \"E\" "`（含空格、斜杠、冒号、星号、问号、引号）

**预期结果**：
- `localFileName` 为 `A_B_C_D_E_formal_zone.zip`
- 文件名中不含路径分隔符与首尾下划线

### TC-UNIT-BACKUP-CALIB-003: Alias 缺失时回退为机器人 IP

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams`，不传 `robotAlias`，`robotIp` 为 `10.11.8.237`

**预期结果**：`localFileName` 为 `10.11.8.237_formal_zone.zip`

### TC-UNIT-BACKUP-CALIB-004: Alias 与 IP 均缺失时回退为 robot

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams({ localTargetDir: "/tmp" })`

**预期结果**：`localFileName` 为 `robot_formal_zone.zip`

### TC-UNIT-BACKUP-CALIB-005: Mock 任务返回带 Alias 的本地路径

**前置条件**：使用 `MockBackupCalibrationResultTask`

**测试步骤**：
1. 执行 `exec({ robotIp: "192.168.1.10", robotAlias: "Alpha-7", localTargetDir: "/home/user/backup" })`

**预期结果**：
- `done`/`success` 为 `true`
- `localFilePath` 为 `/home/user/backup/Alpha-7_formal_zone.zip`
- `integrityVerified` 为 `true`
- 执行时间约 5 秒（Mock 延迟）

### TC-UNIT-BACKUP-CALIB-006: DAG 集成 — 压缩后下载并完成

**前置条件**：注册 `SshCommandTask`（Mock）与 `BackupCalibrationResultTask`（Mock）

**测试步骤**：
1. 使用与 `BACKUP_CALIBRATION_RESULT_DAG` 相同的 DAG 创建 flow
2. input 包含 `{ robotIp: "192.168.1.10", robotPort: 22, robotAlias: "Robot-01", localTargetDir: "/tmp" }`
3. 等待 flow 完成
4. 检查 taskResults

**预期结果**：
- flow 状态为 `COMPLETED`
- `compress` 与 `download` 两个任务均为 `COMPLETED`
- `download` 结果的 `localFilePath` 为 `<tmp>/Robot-01_formal_zone.zip`

### TC-UNIT-BACKUP-CALIB-007: 回归 — 未传 localFileName 时仍使用 basename

**前置条件**：无

**测试步骤**：
1. 使用 `MockSshFileDownloadTask` 执行
   `{ robotIp: "10.0.0.1", remoteFilePath: "/opt/cosmos/map/preview/sketch.zip", localTargetDir: "/tmp" }`

**预期结果**：`localFilePath` 为 `/tmp/sketch.zip`（既有行为不变）

---

## 3. E2E 测试用例

测试执行命令：`npm run test:e2e`（在 `src/` 目录下执行）

### TC-E2E-BACKUP-CALIB-001: 任务类型出现在创建模态框

**前置条件**：
- 已创建测试 Solution 并添加机器人
- 打开 Solution workspace

**测试步骤**：
1. 进入 Tasks 标签页
2. 点击 "Create your first task"
3. 在任务类型列表中查找 "Backup Calibration Result"

**预期结果**：
- 显示 "Backup Calibration Result"
- 显示 "Robot selection: Multiple robots"

### TC-E2E-BACKUP-CALIB-002: 通过 API 创建 DAG flow

**前置条件**：后端运行中

**测试步骤**：
1. 调用 `POST /api/flows`，提交 `BACKUP_CALIBRATION_RESULT_DAG`（compress + download）及 input（含 `robotAlias`）

**预期结果**：
- HTTP 状态码 201
- 返回 `id`，`state` 为 `RUNNING`

### TC-E2E-BACKUP-CALIB-003: 参数步骤显示本地目标目录

**前置条件**：已打开任务创建模态框

**测试步骤**：
1. 选择 "Backup Calibration Result"
2. 进入机器人选择步骤并选择机器人
3. 进入 Params 步骤

**预期结果**：
- 显示参数标签 "Local target directory"
- 输入框 `#param-localTargetDir` 默认值为 `/tmp`

### TC-E2E-BACKUP-CALIB-004: 批量执行生成每台机器人独立任务

**前置条件**：
- Solution 中存在两个机器人
- Mock 模式运行

**测试步骤**：
1. 选择 "Backup Calibration Result"
2. 勾选 "Select all robots"
3. 保持默认参数并创建任务

**预期结果**：
- 任务列表中出现 2 条 "Backup Calibration Result" 记录
- 两条记录最终状态为 Success

### 既有用例更新

新增多机器人任务类型后，`task-management.spec.ts` 中所有
`Robot selection: Multiple robots` 的计数断言需从 `20` 更新为 `21`（共 9 处）。

---

## 4. 测试数据

| 数据项 | 值 | 说明 |
|--------|-----|------|
| 测试机器人地址 | `192.168.1.10` / `192.168.1.11` | E2E 测试用虚拟地址 |
| 测试 Alias | `Robot-01`、`Alpha-7` | 用于校验文件名 |
| 远端标定目录 | `/opt/cosmos/etc/calib/calibration_result/formal_zone` | 固定值 |
| 远端临时包 | `/tmp/formal_zone_backup.zip` | 固定值 |
| 目标目录 | `/tmp` | 默认下载目录 |
| Mock 延迟 | `5000ms`（下载）/ `2000ms`（压缩命令） | Mock 模式模拟时间 |

---

## 5. 测试覆盖率目标

| 模块 | 目标覆盖率 | 说明 |
|------|-----------|------|
| `BackupCalibrationResultTask` | 参数覆盖与文件名分支全覆盖 | `buildParams` / 文件名清洗 |
| `SshFileDownloadTask.localFileName` | 新增字段与缺省回退 | 兼容性回归 |
| `MockBackupCalibrationResultTask` | 返回值验证 | `onExec` |
| DAG + Flow | 两节点端到端 | 压缩 → 下载 |
| 前端任务选择器 | UI 交互 | 任务类型、参数步骤、批量创建 |
