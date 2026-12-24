# Deploy Calibration Result — 测试用例设计文档

## 1. 概述

本文档定义 "Deploy Calibration Result" 功能的测试用例，覆盖后端单元测试、DAG 集成测试、前端单元测试与前端 E2E 测试。

功能流程：
1. 通过 SCP 将标定文件压缩包上传至机器人 `/tmp/formal_zone_package.zip`
2. 将压缩包解压到 `/tmp`，得到 `/tmp/formal_zone` 目录
3. 清空 `/opt/cosmos/etc/calib/calibration_result/formal_zone` 目录下的文件
4. 将 `/tmp/formal_zone` 内的标定文件内容复制到目标目录
5. 执行 `chown -R kalibr-data:kalibr-data /opt/cosmos/etc/calib/calibration_result/formal_zone`
6. 清理 `/tmp/formal_zone` 与 `/tmp/formal_zone_package.zip`
7. 任一步骤失败时由错误 DAG 执行 `DeleteCalibrationResultTask` 清理临时文件

---

## 2. 后端单元测试

测试执行命令：`npm --workspace backend run test`（在 `src/` 目录下执行）

### TC-UNIT-DEPLOY-CALIB-001: Deploy 任务构建参数

**前置条件**：无

**测试步骤**：
1. 创建 `DeployCalibrationResultTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1", robotPort: 22 })`

**预期结果**：
- `sudo` 为 `true`
- `commandTimeout` 默认为 `60000`
- `retryCount` 为 `1`

### TC-UNIT-DEPLOY-CALIB-002: Deploy 任务命令内容与顺序

**前置条件**：无

**测试步骤**：
1. 调用 `getSshCommand({})`

**预期结果**：
- 校验压缩包存在：`[ -f /tmp/formal_zone_package.zip ] || { ...; exit 1; }`
- 校验目标目录存在：`[ -d /opt/cosmos/etc/calib/calibration_result/formal_zone ] || { ...; exit 1; }`
- 清理旧的解压目录并解压：`rm -rf /tmp/formal_zone && unzip -o /tmp/formal_zone_package.zip -d /tmp`
- 校验解压结果：`[ -d /tmp/formal_zone ] || { ...; exit 1; }`
- 清空目标目录内容：`find /opt/cosmos/etc/calib/calibration_result/formal_zone -mindepth 1 -delete`
- 复制内容：`cp -a /tmp/formal_zone/. /opt/cosmos/etc/calib/calibration_result/formal_zone/`
- 修改属主属组：`chown -R kalibr-data:kalibr-data /opt/cosmos/etc/calib/calibration_result/formal_zone`
- 清理临时目录与压缩包：`rm -rf /tmp/formal_zone /tmp/formal_zone_package.zip`
- 各步骤通过 `&&` 串联，失败即中止

### TC-UNIT-DEPLOY-CALIB-003: Delete 任务清理命令

**前置条件**：无

**测试步骤**：
1. 创建 `DeleteCalibrationResultTask` 实例
2. 调用 `buildParams` 与 `getSshCommand`

**预期结果**：
- `sudo` 为 `true`
- 命令为 `rm -rf /tmp/formal_zone_package.zip /tmp/formal_zone`

### TC-UNIT-DEPLOY-CALIB-004: Transfer 任务固定远端路径

**前置条件**：无

**测试步骤**：
1. 创建 `TransferCalibrationResultTask` 实例
2. 调用 `buildParams({ robotIp: "10.0.0.1", robotPort: 22, artifactId: "artifact-1" })`

**预期结果**：
- `remoteFilePath` 为 `/tmp/formal_zone_package.zip`
- `sudo` 为 `true`
- `robotIp` / `robotPort` 保持不变

### TC-UNIT-DEPLOY-CALIB-005: Transfer 任务解析 artifact 路径

**前置条件**：stub `SshFileTransferTask.prototype.exec` 捕获传入参数

**测试步骤**：
1. 构造 `context.artifactService.getArtifactPath` 返回 `/data/artifacts/formal_zone_package.zip`
2. 执行 `TransferCalibrationResultTask.exec({ robotIp: "10.0.0.1", robotPort: 22, artifactId: "artifact-1" }, { artifactService })`

**预期结果**：
- `getArtifactPath` 以 `artifact-1` 调用
- `SshFileTransferTask.exec` 收到 `localFilePath` 为 `/data/artifacts/formal_zone_package.zip`

### TC-UNIT-DEPLOY-CALIB-006: Transfer 任务无 artifact 上下文时透传

**前置条件**：stub `SshFileTransferTask.prototype.exec`

**测试步骤**：
1. 执行 `TransferCalibrationResultTask.exec({ robotIp: "10.0.0.1", robotPort: 22, localFilePath: "/tmp/local.zip" })`

**预期结果**：
- `SshFileTransferTask.exec` 收到原始 `localFilePath` 为 `/tmp/local.zip`
- 不抛出异常

### TC-UNIT-DEPLOY-CALIB-007: Mock 任务返回成功结果

**前置条件**：使用 `MockTransferCalibrationResultTask`、`MockDeployCalibrationResultTask`、`MockDeleteCalibrationResultTask`

**测试步骤**：
1. 分别执行三个 Mock 任务的 `exec`

**预期结果**：
- Transfer Mock：`done`/`success`/`integrityVerified` 为 `true`
- Deploy Mock：`done`/`success` 为 `true`，`exitCode` 为 `0`
- Delete Mock：`done`/`success` 为 `true`，`exitCode` 为 `0`

### TC-UNIT-DEPLOY-CALIB-008: tasks/index.ts 导出全部六个任务类

**前置条件**：无

**测试步骤**：
1. 导入 `TransferCalibrationResultTask`、`DeployCalibrationResultTask`、`DeleteCalibrationResultTask` 及对应三个 Mock 类

**预期结果**：六个导出均为 `function`

### TC-UNIT-DEPLOY-CALIB-009: DAG 集成 — 上传后部署并完成

**前置条件**：注册快速 Mock 版 `TransferCalibrationResultTask` 与 `DeployCalibrationResultTask`

**测试步骤**：
1. 使用与 `DEPLOY_CALIBRATION_RESULT_DAG` 相同的 DAG 创建 flow
2. input 包含 `{ robotIp: "192.168.1.10", robotPort: 22, artifactId: "artifact-1" }`
3. 等待 flow 完成
4. 检查 taskResults

**预期结果**：
- flow 状态为 `COMPLETED`
- `transfer` 与 `deploy` 两个任务均为 `COMPLETED`
- `deploy` 结果 `done` 为 `true`

---

## 3. 前端单元测试

测试执行命令：`npm --workspace frontend run test`（在 `src/` 目录下执行）

### TC-UNIT-FE-DEPLOY-CALIB-001: 任务注册信息

**前置条件**：无

**测试步骤**：
1. 在 `TASK_REGISTRY.taskTypes` 中查找 `type === "deploy-calibration-result"`

**预期结果**：
- `name` 为 `Deploy Calibration Result`
- `robotSelection.mode` 为 `multiple`
- `params.artifactId` 为 `{ type: "artifact", label: "Calibration result package", required: true }`
- `expectedResults` 为 `["deploy_done"]`

### TC-UNIT-FE-DEPLOY-CALIB-002: DAG 与错误清理 DAG 连线

**前置条件**：无

**测试步骤**：
1. 检查 `deploy-calibration-result` 的 `dag.tasks` 与 `errorDag.tasks`

**预期结果**：
- 主 DAG 包含 `transfer` 与 `deploy`，且 `deploy` 依赖 `transfer_done`
- `transfer` 的解析器为 `TransferCalibrationResultTask`，参数包含 `artifactId`
- `deploy` 的解析器为 `DeployCalibrationResultTask`
- 错误 DAG 包含 `error_cleanup`，解析器为 `DeleteCalibrationResultTask`

### TC-UNIT-FE-DEPLOY-CALIB-003: 任务类型标识唯一

**前置条件**：无

**测试步骤**：
1. 收集 `TASK_REGISTRY.taskTypes` 中全部 `type`

**预期结果**：不存在重复的任务类型标识

---

## 4. E2E 测试用例

测试执行命令：`npm run test:e2e`（在 `src/` 目录下执行）

### TC-E2E-DEPLOY-CALIB-001: 任务类型出现在创建模态框

**前置条件**：
- 已创建测试 Solution 并添加机器人
- 打开 Solution workspace

**测试步骤**：
1. 进入 Tasks 标签页
2. 点击 "Create your first task"
3. 在任务类型列表中查找 "Deploy Calibration Result"

**预期结果**：
- 显示 "Deploy Calibration Result"
- 显示 "Robot selection: Multiple robots"
- 多机器人任务类型总数为 `23`

### TC-E2E-DEPLOY-CALIB-002: 通过 API 创建 DAG flow

**前置条件**：后端运行中

**测试步骤**：
1. 调用 `POST /api/flows`，提交 transfer + deploy 的 DAG 及 input（含 `artifactId`）

**预期结果**：
- HTTP 状态码 201
- 返回 `id`，`state` 为 `RUNNING`

### TC-E2E-DEPLOY-CALIB-003: 参数步骤显示标定包选择项

**前置条件**：已打开任务创建模态框

**测试步骤**：
1. 选择 "Deploy Calibration Result"
2. 进入机器人选择步骤并选择机器人
3. 进入 Params 步骤

**预期结果**：
- 显示参数标签 "Calibration result package"
- 显示 artifact 选择控件 `#artifact-search-artifactId`（占位符 `Search artifacts...`）

### TC-E2E-DEPLOY-CALIB-004: 批量执行生成每台机器人独立任务

**前置条件**：
- Solution 中存在两个机器人
- 已通过 API 上传测试 artifact
- Mock 模式运行

**测试步骤**：
1. 选择 "Deploy Calibration Result"
2. 勾选 "Select all robots"
3. 在 Params 步骤选择已上传的 artifact 并创建任务

**预期结果**：
- 任务列表中出现 2 条 "Deploy Calibration Result" 记录
- 两条记录最终状态为 Success

### 既有用例更新

新增多机器人任务类型后，`task-management.spec.ts` 中所有
`Robot selection: Multiple robots` 的计数断言需从 `22` 更新为 `23`（共 11 处）。

---

## 5. 测试数据

| 数据项 | 值 | 说明 |
|--------|-----|------|
| 测试机器人地址 | `192.168.1.10` / `192.168.1.11` | E2E 测试用虚拟地址 |
| 远端标定目录 | `/opt/cosmos/etc/calib/calibration_result/formal_zone` | 固定值 |
| 远端临时包 | `/tmp/formal_zone_package.zip` | 固定值 |
| 解压目录 | `/tmp/formal_zone` | 固定值 |
| 目标属主 | `kalibr-data:kalibr-data` | 固定值 |
| Mock 延迟 | `3000ms`（传输）/ `5000ms`（部署）/ `1000ms`（清理） | Mock 模式模拟时间 |

---

## 6. 测试覆盖率目标

| 模块 | 目标覆盖率 | 说明 |
|------|-----------|------|
| `DeployCalibrationResultTask` | 参数与命令全量断言 | `buildParams` / `getSshCommand` |
| `DeleteCalibrationResultTask` | 清理命令断言 | `getSshCommand` |
| `TransferCalibrationResultTask` | 路径、artifact 解析与透传 | `buildParams` / `onExec` |
| Mock 任务 | 返回值验证 | `onExec` |
| DAG + Flow | 两节点端到端 | 上传 → 部署 |
| 前端任务注册表 | 定义与 DAG 连线断言 | `taskRegistry.test.ts` |
| 前端任务选择器 | UI 交互 | 任务类型、参数步骤、批量创建 |
