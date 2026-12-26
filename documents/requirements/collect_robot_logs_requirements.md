# 收集机器人日志 — 需求规格说明书

## 1. 概述

本功能允许 FAE 通过 RobotOps Studio 在目标机器人上执行机器人内置的日志收集脚本
`/mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip`，等待日志打包完成后，
通过 SSH/SFTP 将日志压缩包拉取到本机指定目录，并在下载成功后删除机器人上生成的日志文件。

**关键用例**：用户选择一台或多台机器人，指定本机保存目录，系统逐台机器人执行
"收集 → 下载校验 → 清理远端压缩包" 三步流程。

**现场实验数据（机器人 10.10.20.34）**：
- 收集脚本耗时约 242 秒，产物 `/mnt/sdcard/log.zip` 约 983 MB
- 产物权限 `-rw-r--r--`（root:root，644），SSH 用户 `developer` 可直接通过 SFTP 读取
- 机器人在 1 GB 文件上执行 `sha256sum` 约 8 秒
- 磁盘剩余空间约 1.7 GB，因此下载成功后必须删除机器人上的压缩包

---

## 2. 术语定义

| 术语 | 定义 |
|------|------|
| **日志收集脚本（data_collection.sh）** | 机器人内置脚本 `/mnt/cosmos/boot/bin/data_collection.sh`，`-p <zip路径>` 参数用于收集系统与业务日志并打包到指定 zip |
| **日志压缩包（Log Archive）** | 脚本在机器人上生成的 `/mnt/sdcard/log.zip` |
| **目标目录（Target Directory）** | 用户在本机指定的文件保存目录路径 |
| **收集任务（Collect Task）** | 通过 Task Flow Engine 执行的 "收集 + 下载 + 清理" 流程 |

---

## 3. 功能需求

### FR-01: 任务类型定义

系统应在任务选择器中提供 "Collect Logs with data_collection" 任务类型，内部 type 为 `collect-logs-with-data-collection`，名称为 "Collect Logs with data_collection"，
描述为 "Collect logs on the selected robots, download them to a local directory, then remove the log archive from the robots."

### FR-02: 机器人选择

- 任务支持**多机器人**模式（`robotSelection.mode: "multiple"`）
- 每台选中的机器人创建一个独立 flow
- 每台机器人独立执行：收集 → 下载 → 清理

### FR-03: 参数配置

任务需用户提供以下参数：

| 参数名 | 类型 | 必填 | 默认值 | 说明 |
|--------|------|------|--------|------|
| `localTargetDir` | `text` | 是 | `/tmp` | 本机保存目录的绝对路径 |

其他参数由系统自动指定：
- 远端压缩包路径：固定为 `/mnt/sdcard/log.zip`
- 日志收集脚本路径：固定为 `/mnt/cosmos/boot/bin/data_collection.sh`
- `sshUsername` / `sshPassword`：使用系统默认 SSH 凭据 `developer`
- `robotAlias`：由前端从机器人数据注入，用于拼装本地文件名

### FR-04: 日志收集（collect 节点）

- 由独立任务 `DataCollectionTask`（继承 `SshCommandTask`）实现，`buildParams` 中固定 `sudo = true`、`retryCount = 1`、`commandTimeout = 1800000`，`getSshCommand` 固定返回收集命令，前端 DAG 只需传入 `robotIp` / `robotPort`
- 以 `sudo` 在目标机器人上执行：
  `sh -c 'rm -f /mnt/sdcard/log.zip; /mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip'`
- 命令执行前先删除旧的 `/mnt/sdcard/log.zip`，避免 `zip` 向历史压缩包中追加内容
- 必须等待脚本完全结束（SSH 通道关闭且退出码为 0）后，才允许进入下载节点
- `commandTimeout` 设为 1800000 ms（30 分钟），以覆盖日志收集与压缩耗时
- `retryCount` 固定为 1，避免超时后重复执行耗时的收集脚本
- 退出码非 0 时任务失败，流程终止，不执行下载与清理

### FR-05: 日志下载（download 节点）

- 下载节点依赖 collect 节点完成
- 通过 SFTP 从 `/mnt/sdcard/log.zip` 下载到 `{localTargetDir}/{Alias}_log.zip`
- 本地文件名由 `robotAlias` 生成：`robotAlias` 中的 `[\\/:*?"<>|\s]+` 替换为 `_`，
  去除首尾 `_`；`robotAlias` 为空时回退为 `robotIp`；两者均为空时回退为 `robot`
- 使用 SHA-256 校验完整性：下载前在机器人端计算远端校验和，下载后计算本机校验和并比对
- 下载节点 `timeout` 设为 120000 ms，以覆盖大文件 `sha256sum` 计算耗时
- 支持传输进度日志记录与失败重试（默认 3 次，线性退避）

### FR-06: 远端清理（cleanup 节点）

- 清理节点依赖 download 节点完成，仅在下载并校验成功后执行
- 以 `sudo` 执行 `rm -f /mnt/sdcard/log.zip`
- 清理失败时任务失败，但本机已保存的日志文件不受影响
- 下载失败时不执行清理，保留机器人上的日志压缩包以便排查或手动拉取

### FR-07: 任务状态反馈

- 通过 SSE 实时推送任务状态变更（创建、运行中、完成、失败）
- 任务结果包含：传输字节数、本地文件路径、校验和比对结果

### FR-08: Mock 模式支持

- 在 `--mock` 模式下，收集、下载、清理节点均模拟执行（不实际连接机器人）
- Mock 延迟：收集 2000 ms（`MockDataCollectionTask`）、下载 5000 ms、清理 1000 ms
- Mock 下载返回带 Alias 的模拟本地文件路径

---

## 4. 非功能需求

### NFR-01: 代码规范

- 所有代码使用 TypeScript + ES6 模块语法
- 遵循项目现有 BaseTask 任务解析器架构
- 日志使用 Pino 框架（`this.log`），禁止使用 `console.log`
- 所有日志和注释使用英文

### NFR-02: 错误处理

- 日志收集脚本不存在或执行失败（退出码非 0） → 抛出 SSH 命令失败错误，包含退出码
- 日志收集超时（超过 1800 秒） → 抛出命令超时错误
- 远端 `/mnt/sdcard/log.zip` 不存在 → 抛出明确错误，包含路径信息
- 本机目录创建失败 → 抛出权限错误
- SSH 连接失败 → 重试后抛出最后错误
- SFTP 传输失败 → 重试后抛出最后错误
- 校验和不匹配 → 抛出完整性错误，包含 local 和 remote 值
- 远端清理失败 → 抛出 SSH 命令失败错误

### NFR-03: 安全性

- SSH 密码不记录到日志中
- 远端路径固定，不允许用户输入远端路径，避免命令注入
- 清理命令只删除固定路径 `/mnt/sdcard/log.zip`，`rm -f` 幂等

---

## 5. 约束条件

- 机器人需存在可执行的 `/mnt/cosmos/boot/bin/data_collection.sh`
- 需要机器人端 SSH 服务可用（端口 22），且 `developer` 用户可通过 `sudo` 执行脚本
- 需要本机有写入目标目录的权限，且本机磁盘空间能容纳日志压缩包（约 1 GB）
- 机器人磁盘空间需能临时容纳日志压缩包（下载成功后立即清理）
- 下载文件名固定为 `{Alias}_log.zip`，不支持重命名
- 日志收集耗时较长（实测约 4 分钟），任务运行期间需保持 SSH 连接不断开
