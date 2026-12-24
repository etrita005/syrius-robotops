# 更新 Flagfile 配置 — 测试用例设计文档

## 1. 测试策略

### 1.1 测试范围

- **后端单元/集成测试**（`src/backend/src/test.ts`）：覆盖三个新增任务的命令拼装、属主修改、参数继承、artifact 路径解析与传输联动、清理幂等性、mock 行为与模块导出。
- **E2E 测试**（`src/e2e-test/tests/task-management.spec.ts`）：覆盖前端 CreateTaskModal 中 `Update Flagfile Config` 任务类型的可见性、多机器人选择、制品参数渲染、既有任务类型回归以及 mock 模式完整执行成功。
- **mock 模式 E2E**：使用 `MockTransferFlagfileConfigTask` / `MockUpdateFlagfileConfigTask` / `MockDeleteFlagfileConfigTask`，无需真实机器人。

### 1.2 测试框架

- 后端：`node:test` + `node:assert`，入口 `src/backend/src/test.ts`。
- E2E：Playwright，`playwright.config.ts` 自动启动 mock 后端（30002）与 Vite 前端（5174）。

### 1.3 测试用例 ID 命名

- 后端：`TC-FFC-NNN`
- E2E：`TC-E2E-FFC-NNN`

### 1.4 关联用例维护

在已包含 `Deploy Calibration Result` 与 `Update VRS Config` 的 main 基础上新增 `Update Flagfile Config` 多机器人任务类型后，多机器人任务类型总数由 24 增至 25。E2E 用例中所有 `Robot selection: Multiple robots` 的计数断言（共 14 处）统一为 `toHaveCount(25)`，涉及 `TC-E2E-TASK-007`、`TC-E2E-TASK-012`、`TC-E2E-TASK-019`、`TC-E2E-A19MB-001`、`TC-E2E-DB3-002`、`TC-E2E-DEB-002`、`TC-E2E-UAC-001`、`TC-E2E-BBL-001`、`TC-E2E-TASK-022`、`TC-E2E-STH-001`、`TC-E2E-BACKUP-CALIB-001`、`TC-E2E-DEPLOY-CALIB-001`、`TC-E2E-VRS-001` 以及新增用例 `TC-E2E-FFC-001`。

---

## 2. 后端用例

### TC-FFC-001：UpdateFlagfileConfigTask 命令拼装（启用 sudo）

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `UpdateFlagfileConfigTask`（测试子类暴露 `getSshCommand`/`buildParams`），参数仅含 `robotIp` |
| 输入 | 调用 `getSshCommand({})` 与 `buildParams({ robotIp })` |
| 预期 | `sshCommand` 包含按顺序出现的关键片段：`rm -rf /tmp/flagfile_config_extract`、`mkdir -p /tmp/flagfile_config_extract`、`unzip -o /tmp/flagfile_config_package.zip -d /tmp/flagfile_config_extract`、`find /tmp/flagfile_config_extract -type l -delete`、`cp -R /tmp/flagfile_config_extract/. /opt/cosmos/etc/rdconf/`、`rm -rf /tmp/flagfile_config_extract`、`chown -R cosmos:cosmos /opt/cosmos/etc/rdconf/destiny_box`；命令字符串中**不**包含 `unzip -o /tmp/flagfile_config_package.zip -d /opt/cosmos/etc/rdconf`（直接解压会用普通文件覆盖 `destiny_box` 下已有软链接），**不**包含 `-d /opt/cosmos/etc/rdconf/destiny_box`（制品 zip 根目录已含 `destiny_box` 顶层目录，直接解压到该目录会多套一层），**不**包含 `rm -rf /opt/cosmos/etc/rdconf`（不预先清空目标目录），**不**包含 `systemctl`（不重启服务），**不**包含 ` reboot`（不重启整机）；`buildParams` 返回的 `sudo === true`，`commandTimeout === 60000`，`retryCount === 1`。 |

### TC-FFC-002：DeleteFlagfileConfigTask 命令拼装

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `DeleteFlagfileConfigTask` |
| 输入 | `getSshCommand({})` |
| 预期 | 返回 `rm -f /tmp/flagfile_config_package.zip`；`buildParams` 返回的 `sudo === true`。 |

### TC-FFC-003：TransferFlagfileConfigTask 远程路径覆盖

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `TransferFlagfileConfigTask` |
| 输入 | `buildParams({ robotIp, robotPort, localFilePath: "/tmp/x.zip" })` |
| 预期 | 返回的 `remoteFilePath === "/tmp/flagfile_config_package.zip"`，`sudo === true`。 |

### TC-FFC-004：TransferFlagfileConfigTask 通过 artifactService.getArtifactPath 解析本地路径并传输

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 注入 mock `artifactService`，其中 `getArtifactPath(artifactId)` 返回本地虚拟路径；stub 父类 `super.onExec` 仅断言收到的 `params.localFilePath`。 |
| 输入 | `exec({ robotIp, artifactId: "art-ffc-1" }, { artifactService })` |
| 预期 | `artifactService.getArtifactPath` 被调用一次（参数为传入的 `artifactId`）；父类 `onExec` 收到的 `localFilePath` 等于 `getArtifactPath` 的返回值。 |

### TC-FFC-005：TransferFlagfileConfigTask 缺失 artifactId 时直通父类

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 不传 `artifactId`，提供 `localFilePath` 现有文件 |
| 输入 | `exec({ robotIp, localFilePath })` |
| 预期 | 不调用 `artifactService.getArtifactPath`；父类 `onExec` 收到的 `localFilePath` 等于传入值，行为与 `SshFileTransferTask` 一致。 |

### TC-FFC-006：mock 任务返回成功

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 实例化 `MockTransferFlagfileConfigTask`、`MockUpdateFlagfileConfigTask`、`MockDeleteFlagfileConfigTask` |
| 输入 | 各自调用 `exec({ robotIp, artifactId: "a" })` |
| 预期 | 三者均在合理时间内 resolve，返回 `{ done: true, success: true, ... }`。 |

### TC-FFC-007：tasks/index.ts 导出六个新增任务

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | `import { TransferFlagfileConfigTask, UpdateFlagfileConfigTask, DeleteFlagfileConfigTask, MockTransferFlagfileConfigTask, MockUpdateFlagfileConfigTask, MockDeleteFlagfileConfigTask } from "./tasks/index.js"` |
| 输入 | 直接读取 import 后的引用 |
| 预期 | 全部为构造函数（`typeof === "function"`）。 |

---

## 3. 前端 / E2E 用例

### TC-E2E-FFC-001：Update Flagfile Config 任务类型可见

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 解决方案中至少有 2 台机器人；进入「Tasks → Create」 |
| 步骤 | 打开 CreateTaskModal，留在 Type 步骤 |
| 预期 | 看到任务卡片 `Update Flagfile Config`，卡片显示 `Robot selection: Multiple robots`，且多机器人任务计数为 25。 |

### TC-E2E-FFC-002：Update Flagfile Config 走到 Robots 步骤

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 同 TC-E2E-FFC-001 |
| 步骤 | 选中 `Update Flagfile Config` 卡片 → Next |
| 预期 | 进入 Robots 步骤，可见 `Select all robots` 复选框与机器人列表。 |

### TC-E2E-FFC-003：Update Flagfile Config 参数步骤渲染制品选择器

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 解决方案中至少 1 台机器人 |
| 步骤 | 选 `Update Flagfile Config` → Robots 选 1 台 → Next |
| 预期 | Params 步骤显示 `Flagfile config package` 字段，且为制品选择器。 |

### TC-E2E-FFC-004：既有任务类型与 Update Flagfile Config 共存

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 同 TC-E2E-FFC-001 |
| 步骤 | 打开 CreateTaskModal，留在 Type 步骤 |
| 预期 | `Update Flagfile Config` 与既有任务类型（Upgrade BUP / Movebase Disk Cleanup / Upgrade Movebase / Apply Alpha2 Map / Update IoT Gateway Config / Download Alpha2 Map / Deploy AppletEngine Config / Install App / Install Deb Package / Deploy GGR3 Config / Update Algorithm Config）均可见。 |

### TC-E2E-FFC-005：Update Flagfile Config mock 流程执行成功

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 已在 Artifact Manager 上传 `e2e-flagfile-config-<uuid>.zip`；mock 后端运行中 |
| 步骤 | 创建任务：Type 选 `Update Flagfile Config` → Robots 选 `192.168.1.10` → Params 选择该制品 → Confirm → Create |
| 预期 | Tasks 列表新增 1 条 `Update Flagfile Config` 任务，最终状态显示 `Success`。 |

---

## 4. 验收映射

| 验收项（需求） | 覆盖用例 |
|----------------|----------|
| AC-FFC-001：Create Task 中可见 `Update Flagfile Config` 并支持多机器人选择 | TC-E2E-FFC-001、TC-E2E-FFC-002、TC-E2E-FFC-004 |
| AC-FFC-002：支持通过 Artifact 选择 Flagfile 配置 zip 包 | TC-E2E-FFC-003 |
| AC-FFC-003：将 zip 上传到机器人 `/tmp/flagfile_config_package.zip` | TC-FFC-003、TC-FFC-004、TC-FFC-005 |
| AC-FFC-004：解压到 `/opt/cosmos/etc/rdconf`（zip 顶层 `destiny_box/` 落位 `/opt/cosmos/etc/rdconf/destiny_box`），忽略源包中的软链接，并保留 `destiny_box` 下已有软链接 | TC-FFC-001（临时目录解压、删除源包软链接 + `cp -R` 片段、禁止直接 unzip 与不清空断言） |
| AC-FFC-005：将 `/opt/cosmos/etc/rdconf/destiny_box` 用户和组修改为 `cosmos:cosmos` | TC-FFC-001（chown 片段） |
| AC-FFC-006：执行完成后清理 `/tmp/flagfile_config_package.zip`，失败时 errorDag 同样清理 | TC-FFC-001（命令本身不含清理）、TC-FFC-002 |
| AC-FFC-007：mock 模式可完整跑通并显示成功 | TC-FFC-006、TC-E2E-FFC-005 |
