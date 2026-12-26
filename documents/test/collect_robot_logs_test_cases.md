# Collect Logs with data_collection — 测试用例设计文档

## 1. 概述

本文档定义 "Collect Logs with data_collection" 功能的测试用例，覆盖后端单元测试、DAG 集成测试、前端 E2E 测试与现场机器人验证。

---

## 2. 后端单元测试

测试执行命令：`npm --workspace backend run test`（在 `src/` 目录下执行）

### TC-UNIT-ROBOT-LOG-001: 下载任务覆盖远端路径与本地文件名

**前置条件**：无

**测试步骤**：
1. 创建 `RobotLogDownloadTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1", robotAlias: "Robot-01", localTargetDir: "/tmp/out" })`

**预期结果**：
- `remoteFilePath` 为 `/mnt/sdcard/log.zip`
- `localFileName` 为 `Robot-01_log.zip`
- `localTargetDir` 保持为 `/tmp/out`
- `verifyChecksum` 默认为 `true`

### TC-UNIT-ROBOT-LOG-002: Alias 非法字符清洗

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams`，`robotAlias` 传入 `" A/B:C*D? \"E\" "`（含空格、斜杠、冒号、星号、问号、引号）

**预期结果**：
- `localFileName` 为 `A_B_C_D_E_log.zip`
- 文件名中不含路径分隔符与首尾下划线

### TC-UNIT-ROBOT-LOG-003: Alias 缺失时回退为机器人 IP

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams`，不传 `robotAlias`，`robotIp` 为 `10.11.8.237`

**预期结果**：`localFileName` 为 `10.11.8.237_log.zip`

### TC-UNIT-ROBOT-LOG-004: Alias 与 IP 均缺失时回退为 robot

**前置条件**：无

**测试步骤**：
1. 调用 `buildParams({ localTargetDir: "/tmp" })`

**预期结果**：`localFileName` 为 `robot_log.zip`

### TC-UNIT-ROBOT-LOG-005: Mock 下载任务返回带 Alias 的本地路径

**前置条件**：使用 `MockRobotLogDownloadTask`

**测试步骤**：
1. 执行 `exec({ robotIp: "192.168.1.10", robotAlias: "Alpha-7", localTargetDir: "/home/user/logs" })`

**预期结果**：
- `done` / `success` 为 `true`
- `localFilePath` 为 `/home/user/logs/Alpha-7_log.zip`
- `integrityVerified` 为 `true`
- 执行时间约 5 秒（Mock 延迟）

### TC-UNIT-ROBOT-LOG-006: 清理任务以 sudo 删除固定路径

**前置条件**：无

**测试步骤**：
1. 创建 `DeleteRobotLogTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1" })`
3. 调用 `getSshCommand({})`

**预期结果**：
- `sudo` 为 `true`
- `retryCount` 为 `1`
- 命令为 `rm -f /mnt/sdcard/log.zip`

### TC-UNIT-ROBOT-LOG-007: Mock 清理任务返回成功

**前置条件**：使用 `MockDeleteRobotLogTask`

**测试步骤**：
1. 执行 `exec({ robotIp: "192.168.1.10", robotPort: 22 })`

**预期结果**：
- `done` / `success` 为 `true`
- `exitCode` 为 `0`
- 执行时间约 1 秒（Mock 延迟）

### TC-UNIT-ROBOT-LOG-008: DAG 集成 — 收集后下载并清理

**前置条件**：注册 `DataCollectionTask`（Mock）、`RobotLogDownloadTask`（Mock）、`DeleteRobotLogTask`（Mock）

**测试步骤**：
1. 使用与 `COLLECT_LOGS_WITH_DATA_COLLECTION_DAG` 相同的 DAG（collect → download → cleanup）创建 flow
2. input 包含 `{ robotIp: "192.168.1.10", robotPort: 22, robotAlias: "Robot-01", localTargetDir: "/tmp" }`
3. 等待 flow 完成
4. 检查 taskResults

**预期结果**：
- flow 状态为 `COMPLETED`
- `collect`、`download`、`cleanup` 三个任务均为 `COMPLETED`
- `download` 结果的 `localFilePath` 为 `/tmp/Robot-01_log.zip`
- `cleanup` 结果的 `done` 为 `true`

### TC-UNIT-ROBOT-LOG-009: 收集任务固定 sudo、单次重试、30 分钟超时与固定命令

**前置条件**：无

**测试步骤**：
1. 创建 `DataCollectionTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1", retryCount: 5, sudo: false, commandTimeout: 1000 })`
3. 调用 `getSshCommand({})`

**预期结果**：
- `sudo` 被强制为 `true`
- `retryCount` 被强制为 `1`
- `commandTimeout` 被强制为 `1800000`（30 分钟）
- 命令为 `sh -c 'rm -f /mnt/sdcard/log.zip; /mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip'`

### TC-UNIT-ROBOT-LOG-010: Mock 收集任务返回成功

**前置条件**：使用 `MockDataCollectionTask`

**测试步骤**：
1. 执行 `exec({ robotIp: "192.168.1.10", robotPort: 22 })`

**预期结果**：
- `done` / `success` 为 `true`
- `exitCode` 为 `0`
- 执行时间约 2 秒（Mock 延迟）

---

## 3. E2E 测试用例

测试执行命令：`npm run test:e2e`（在 `src/` 目录下执行）

### TC-E2E-ROBOT-LOG-001: 任务类型出现在创建模态框

**前置条件**：
- 已创建测试 Solution 并添加机器人
- 打开 Solution workspace

**测试步骤**：
1. 进入 Tasks 标签页
2. 点击 "Create your first task"
3. 在任务类型列表中查找 "Collect Logs with data_collection"

**预期结果**：
- 显示 "Collect Logs with data_collection"
- 显示 "Robot selection: Multiple robots"

### TC-E2E-ROBOT-LOG-002: 通过 API 创建 DAG flow

**前置条件**：后端运行中

**测试步骤**：
1. 调用 `POST /api/flows`，提交 `COLLECT_LOGS_WITH_DATA_COLLECTION_DAG`（collect + download + cleanup）及 input（含 `robotAlias`）

**预期结果**：
- HTTP 状态码 201
- 返回 `id`，`state` 为 `RUNNING`

### TC-E2E-ROBOT-LOG-003: 参数步骤显示本地目标目录

**前置条件**：已打开任务创建模态框

**测试步骤**：
1. 选择 "Collect Logs with data_collection"
2. 进入机器人选择步骤并选择机器人
3. 进入 Params 步骤

**预期结果**：
- 显示参数标签 "Local target directory"
- 输入框 `#param-localTargetDir` 默认值为 `/tmp`

### TC-E2E-ROBOT-LOG-004: 批量执行生成每台机器人独立任务

**前置条件**：
- Solution 中存在两个机器人
- Mock 模式运行

**测试步骤**：
1. 选择 "Collect Logs with data_collection"
2. 勾选 "Select all robots"
3. 保持默认参数并创建任务

**预期结果**：
- 任务列表中出现 2 条 "Collect Logs with data_collection" 记录
- 两条记录最终状态为 Success

### 既有用例更新

新增多机器人任务类型后，`task-management.spec.ts` 中所有
`Robot selection: Multiple robots` 的计数断言需从 `25` 更新为 `26`。

---

## 4. 测试数据

| 数据项 | 值 | 说明 |
|--------|-----|------|
| 测试机器人地址 | `192.168.1.10` / `192.168.1.11` | E2E 测试用虚拟地址 |
| 测试 Alias | `Robot-01`、`Alpha-7` | 用于校验文件名 |
| 远端日志收集脚本 | `/mnt/cosmos/boot/bin/data_collection.sh` | 机器人内置固定路径 |
| 远端日志压缩包 | `/mnt/sdcard/log.zip` | 固定值 |
| 目标目录 | `/tmp` | 默认下载目录 |
| Mock 延迟 | `2000ms`（收集）/ `5000ms`（下载）/ `1000ms`（清理） | Mock 模式模拟时间 |

---

## 5. 现场机器人验证（手动）

**验证机器人**：`10.10.20.34`（SSH 用户 `developer`）

**验证步骤**：
1. 在本机运行 RobotOps 后端，通过 API 或 UI 创建 `collect-logs-with-data-collection` 任务，`localTargetDir` 设为临时目录
2. 等待 collect 节点完成（实测约 4 分钟）
3. 等待 download 节点完成并校验 SHA-256
4. 等待 cleanup 节点完成

**预期结果**：
- 本机生成 `{localTargetDir}/{Alias}_log.zip`，`integrityVerified` 为 `true`
- 机器人上 `/mnt/sdcard/log.zip` 已被删除
- 机器人磁盘剩余空间恢复

---

## 6. 测试覆盖率目标

| 模块 | 目标覆盖率 | 说明 |
|------|-----------|------|
| `RobotLogDownloadTask` | 参数覆盖与文件名分支全覆盖 | `buildParams` / 文件名清洗 |
| `DeleteRobotLogTask` | 命令与参数验证 | `getSshCommand` / `buildParams` |
| `MockRobotLogDownloadTask` / `MockDeleteRobotLogTask` | 返回值验证 | `onExec` |
| DAG + Flow | 三节点端到端 | 收集 → 下载 → 清理 |
| 前端任务选择器 | UI 交互 | 任务类型、参数步骤、批量创建 |
