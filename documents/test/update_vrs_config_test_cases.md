# 更新 VRS 配置 — 测试用例设计文档

## 1. 测试策略

### 1.1 测试范围

- **后端单元/集成测试**（`src/backend/src/test.ts`）：覆盖四个新增任务的命令拼装、属主策略、重启超时与存活探测、参数继承、artifact 路径解析与传输联动、清理幂等性、mock 行为与模块导出。
- **E2E 测试**（`src/e2e-test/tests/task-management.spec.ts`）：覆盖前端 CreateTaskModal 中 `Update VRS Config` 任务类型的可见性、多机器人选择、制品参数渲染、既有任务类型回归以及 mock 模式完整执行成功。
- **mock 模式 E2E**：使用 `MockTransferVrsConfigTask` / `MockUpdateVrsConfigTask` / `MockRestartVrsServiceTask` / `MockDeleteVrsConfigTask`，无需真实机器人。

### 1.2 测试框架

- 后端：`node:test` + `node:assert`，入口 `src/backend/src/test.ts`。
- E2E：Playwright，`playwright.config.ts` 自动启动 mock 后端（30002）与 Vite 前端（5174）。

### 1.3 测试用例 ID 命名

- 后端：`TC-VRS-NNN`
- E2E：`TC-E2E-VRS-NNN`

### 1.4 关联用例维护

合并 `Deploy Calibration Result`、`Update VRS Config` 与 `Update Flagfile Config` 三个新增多机器人任务类型后，多机器人任务类型总数为 25。E2E 用例中所有 `Robot selection: Multiple robots` 的计数断言统一为 `toHaveCount(25)`，包括 `TC-E2E-TASK-007`、`TC-E2E-TASK-012`、`TC-E2E-TASK-019`、`TC-E2E-A19MB-001`、`TC-E2E-DB3-002`、`TC-E2E-DEB-002`、`TC-E2E-UAC-001`、`TC-E2E-BBL-001`、`TC-E2E-TASK-022`、`TC-E2E-STH-001`、`TC-E2E-BACKUP-CALIB-001`、`TC-E2E-DEPLOY-CALIB-001`、新增的 `TC-E2E-VRS-001` 和 `TC-E2E-FFC-001`。

---

## 2. 后端用例

### TC-VRS-001：UpdateVrsConfigTask 命令拼装（启用 sudo）

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `UpdateVrsConfigTask`（测试子类暴露 `getSshCommand`/`buildParams`），参数仅含 `robotIp` |
| 输入 | 调用 `getSshCommand({})` 与 `buildParams({ robotIp })` |
| 预期 | `sshCommand` 包含按顺序出现的关键片段：`unzip -o /tmp/vrs_config_package.zip -d /opt/cosmos/usr`、`chown root:root /opt/cosmos/usr/vrs`、`chown -R cosmos:cosmos /opt/cosmos/usr/vrs/behavior`、`chown -R root:root /opt/cosmos/usr/vrs/device`；按 ` && ` 拆分后的片段中**不**包含 `chown -R root:root /opt/cosmos/usr/vrs`（不得对整个 vrs 递归改 root，否则 cosmos 用户无法读取 behavior），命令中**不**包含 `systemctl restart`（重启由独立节点负责），**不**包含 `-d /opt/cosmos/usr/vrs`（制品 zip 根目录已含 `vrs` 顶层目录），**不**包含 `rm -rf /opt/cosmos/usr`（不预先清空目标目录），**不**包含 ` reboot`（不重启整机）；`buildParams` 返回的 `sudo === true`，`commandTimeout === 60000`，`retryCount === 1`。 |

### TC-VRS-002：DeleteVrsConfigTask 命令拼装

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `DeleteVrsConfigTask` |
| 输入 | `getSshCommand({})` |
| 预期 | 返回 `rm -f /tmp/vrs_config_package.zip`；`buildParams` 返回的 `sudo === true`。 |

### TC-VRS-003：TransferVrsConfigTask 远程路径覆盖

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `TransferVrsConfigTask` |
| 输入 | `buildParams({ robotIp, robotPort, localFilePath: "/tmp/x.zip" })` |
| 预期 | 返回的 `remoteFilePath === "/tmp/vrs_config_package.zip"`，`sudo === true`。 |

### TC-VRS-004：TransferVrsConfigTask 通过 artifactService.getArtifactPath 解析本地路径并传输

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 注入 mock `artifactService`，其中 `getArtifactPath(artifactId)` 返回本地虚拟路径；stub 父类 `super.onExec` 仅断言收到的 `params.localFilePath`。 |
| 输入 | `exec({ robotIp, artifactId: "art-vrs-1" }, { artifactService })` |
| 预期 | `artifactService.getArtifactPath` 被调用一次（参数为传入的 `artifactId`）；父类 `onExec` 收到的 `localFilePath` 等于 `getArtifactPath` 的返回值。 |

### TC-VRS-005：TransferVrsConfigTask 缺失 artifactId 时直通父类

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 不传 `artifactId`，提供 `localFilePath` 现有文件 |
| 输入 | `exec({ robotIp, localFilePath })` |
| 预期 | 不调用 `artifactService.getArtifactPath`；父类 `onExec` 收到的 `localFilePath` 等于传入值，行为与 `SshFileTransferTask` 一致。 |

### TC-VRS-006：mock 任务返回成功

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 实例化 `MockTransferVrsConfigTask`、`MockUpdateVrsConfigTask`、`MockRestartVrsServiceTask`、`MockDeleteVrsConfigTask` |
| 输入 | 各自调用 `exec({ robotIp, artifactId: "a" })` |
| 预期 | 四者均在合理时间内 resolve，返回 `{ done: true, success: true, ... }`。 |

### TC-VRS-007：tasks/index.ts 导出八个新增任务

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | `import { TransferVrsConfigTask, UpdateVrsConfigTask, RestartVrsServiceTask, DeleteVrsConfigTask, MockTransferVrsConfigTask, MockUpdateVrsConfigTask, MockRestartVrsServiceTask, MockDeleteVrsConfigTask } from "./tasks/index.js"` |
| 输入 | 直接读取 import 后的引用 |
| 预期 | 全部为构造函数（`typeof === "function"`）。 |

### TC-VRS-008：RestartVrsServiceTask 命令、超时与存活探测

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 实例化 `RestartVrsServiceTask`（测试子类暴露 `getSshCommand`/`buildParams`） |
| 输入 | `getSshCommand({})`、`buildParams({ robotIp })`、`buildParams({ robotIp, commandTimeout: 240000 })` |
| 预期 | 命令严格等于 `systemctl restart cosmos-vrs.service && sleep 2 && systemctl is-active --quiet cosmos-vrs.service`；默认 `sudo === true`、`commandTimeout === 180000`、`retryCount === 1`；显式传入 `commandTimeout: 240000` 时返回 `240000`。 |

---

## 3. 前端 / E2E 用例

### TC-E2E-VRS-001：Update VRS Config 任务类型可见

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 解决方案中至少有 2 台机器人；进入「Tasks → Create」 |
| 步骤 | 打开 CreateTaskModal，留在 Type 步骤 |
| 预期 | 看到任务卡片 `Update VRS Config`，卡片显示 `Robot selection: Multiple robots`，且多机器人任务计数为 25。 |

### TC-E2E-VRS-002：Update VRS Config 走到 Robots 步骤

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 同 TC-E2E-VRS-001 |
| 步骤 | 选中 `Update VRS Config` 卡片 → Next |
| 预期 | 进入 Robots 步骤，可见 `Select all robots` 复选框与机器人列表。 |

### TC-E2E-VRS-003：Update VRS Config 参数步骤渲染制品选择器

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 解决方案中至少 1 台机器人 |
| 步骤 | 选 `Update VRS Config` → Robots 选 1 台 → Next |
| 预期 | Params 步骤显示 `VRS config package` 字段，且为制品选择器。 |

### TC-E2E-VRS-004：既有任务类型与 Update VRS Config 共存

| 项 | 值 |
|----|-----|
| 优先级 | 中 |
| 前置条件 | 同 TC-E2E-VRS-001 |
| 步骤 | 打开 CreateTaskModal，留在 Type 步骤 |
| 预期 | `Update VRS Config` 与既有任务类型（Upgrade BUP / Movebase Disk Cleanup / Upgrade Movebase / Apply Alpha2 Map / Update IoT Gateway Config / Download Alpha2 Map / Deploy AppletEngine Config / Install App / Install Deb Package / Deploy GGR3 Config / Update Algorithm Config）均可见。 |

### TC-E2E-VRS-005：Update VRS Config mock 流程执行成功

| 项 | 值 |
|----|-----|
| 优先级 | 高 |
| 前置条件 | 已在 Artifact Manager 上传 `e2e-vrs-config-<uuid>.zip`；mock 后端运行中 |
| 步骤 | 创建任务：Type 选 `Update VRS Config` → Robots 选 `192.168.1.10` → Params 选择该制品 → Confirm → Create |
| 预期 | Tasks 列表新增 1 条 `Update VRS Config` 任务，最终状态显示 `Success`。 |

---

## 4. 验收映射

| 验收项（需求） | 覆盖用例 |
|----------------|----------|
| AC-VRS-001：Create Task 中可见 `Update VRS Config` 并支持多机器人选择 | TC-E2E-VRS-001、TC-E2E-VRS-002、TC-E2E-VRS-004 |
| AC-VRS-002：支持通过 Artifact 选择 VRS 配置 zip 包 | TC-E2E-VRS-003 |
| AC-VRS-003：将 zip 上传到机器人 `/tmp/vrs_config_package.zip` | TC-VRS-003、TC-VRS-004、TC-VRS-005 |
| AC-VRS-004：解压到 `/opt/cosmos/usr`（zip 顶层 `vrs/` 落位 `/opt/cosmos/usr/vrs`） | TC-VRS-001（unzip 片段与不清空断言） |
| AC-VRS-005：属主按目录区分：`vrs` 顶层 `root:root`、`behavior` 为 `cosmos:cosmos`、`device` 为 `root:root`，不得递归改整个 vrs 为 root | TC-VRS-001（chown 片段与无递归断言） |
| AC-VRS-006：通过独立 `restart_service` 节点重启 `cosmos-vrs.service` 并校验存活，超时 180s | TC-VRS-001（不含 systemctl）、TC-VRS-008 |
| AC-VRS-007：执行完成后清理 `/tmp/vrs_config_package.zip`，失败时 errorDag 同样清理 | TC-VRS-001（命令本身不含清理）、TC-VRS-002 |
| AC-VRS-008：mock 模式可完整跑通并显示成功 | TC-VRS-006、TC-E2E-VRS-005 |
