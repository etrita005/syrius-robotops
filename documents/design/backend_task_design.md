# Backend Task Resolver Technical Design

> **Update**: All task resolver classes now derive from `BaseTask` (directly or via secondary base classes such as `SshCommandTask` / `SshFileTransferTask`). `BaseTask` implements `ITaskResolver` from `flowed`, orchestrates the `onInitialize → onExec → onDestroy` lifecycle, owns `ignoreFailure` translation, and injects structured logging fields (`flowId`, `name`, `taskCode`, `flowPhase`). See:
> - Requirements: `documents/requirements/backend_base_task_requirements.md`
> - Design: `documents/design/backend_base_task_design.md`
> - Test cases: `documents/test/backend_base_task_test_cases.md`
>
> Per-task sections below describe each task's input / output / notes. The `ignoreFailure` parameter is owned by `BaseTask` for tasks whose failure is expressed by **throwing** (e.g. `SshCommandTask`, `SshFileTransferTask` and their derivatives); on such a thrown failure with `ignoreFailure: true`, BaseTask returns the standardized body `{ done: true, success: false, ignored: true, error }` rather than partial results. Tasks with an explicit internal **soft-failure return path** (e.g. `WaitSshConnectedTask` / `WaitSshReconnectTask`) keep their existing partial-result fields (`state`, `attempts`, `elapsedMs`, etc.) — see the per-task notes and `backend_base_task_design.md` §2.2.

All task resolver classes derive from `BaseTask`, which implements `ITaskResolver` from `flowed`:
```
exec(params: ValueMap, context?: ValueMap): Promise<ValueMap>
```
`ValueMap` is effectively `Record<string, unknown>`.

Shared SSH credentials (from `../../config.js`):
- `SSH_USERNAME = "developer"`
- `SSH_PASSWORD = "developer"`

---

## 1. SshCommandTask

Base class for all SSH command execution tasks.

### Overview

Executes a shell command on a remote robot via raw SSH (ssh2 library). Supports IP and mDNS host resolution, automatic sudo wrapping, retry with exponential backoff, and separate connection/command timeouts.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP address |
| `robotPort` | `number` | `22` | SSH port |
| `robotMdnsDomain` | `string \| undefined` | `undefined` | mDNS domain, takes precedence over IP |
| `timeout` | `number` | `10000` | General timeout (ms), fallback for connectTimeout/commandTimeout |
| `connectTimeout` | `number` | `10000` | SSH connection timeout (ms) |
| `commandTimeout` | `number` | `30000` | Command execution timeout (ms) |
| `retryCount` | `number` | `3` | Max retry attempts on failure |
| `sshUsername` | `string` | `SSH_USERNAME` | SSH login username |
| `sshPassword` | `string` | `SSH_PASSWORD` | SSH login password |
| `sshCommand` | `string` | (subclass-defined) | Shell command to execute |
| `sudo` | `boolean` | `false` | Whether to wrap command with sudo |
| `ignoreFailure` | `boolean` | `false` | Handled by `BaseTask`; see `backend_base_task_design.md` for the standardized failure result body |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `true` | Task success marker |
| `stdout` | `string` | Command standard output |
| `stderr` | `string` | Command standard error |
| `exitCode` | `number \| null` | Command exit code |

### Notes

- Host resolution: uses `robotMdnsDomain` if present, otherwise `robotIp`
- Sudo wrapping: prepends `echo "<password>" | sudo -S -p ''` to each `&&`-separated segment
- Retry uses exponential backoff: `sleep(1000 * attempt)` between attempts
- Throws if exit code != 0 after all retries; `ignoreFailure` is no longer handled here.
- On failure, `BaseTask` performs the `ignoreFailure` translation: when `ignoreFailure: true`, the standardized body `{ done: true, success: false, ignored: true, error }` is returned (no `stdout` / `stderr` / `exitCode`); when `ignoreFailure: false` or omitted, the original error is rethrown. See `backend_base_task_design.md` §2.2 for the migration-time output change.
- Subclass overrides: `getSshCommand()` defines the command, `buildParams()` customizes defaults

---

## 2. SshFileTransferTask

Base class for all SFTP file transfer tasks.

### Overview

Uploads a local file to a remote robot via SFTP (ssh2 library). Validates local file existence, optionally verifies integrity via checksum comparison (local vs remote), creates remote parent directories, and supports progress logging.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP address |
| `robotPort` | `number` | `22` | SSH port |
| `robotMdnsDomain` | `string \| undefined` | `undefined` | mDNS domain |
| `timeout` | `number` | `30000` | General timeout (ms) |
| `retryCount` | `number` | `3` | Max retry attempts |
| `sshUsername` | `string` | `SSH_USERNAME` | SSH login username |
| `sshPassword` | `string` | `SSH_PASSWORD` | SSH login password |
| `localFilePath` | `string` | (required) | Local file path to upload |
| `remoteFilePath` | `string` | (required) | Remote destination path |
| `sudo` | `boolean` | `false` | Whether to use sudo for mkdir |
| `verifyChecksum` | `boolean` | `true` | Whether to verify transfer integrity |
| `checksumAlgorithm` | `"sha256" \| "md5"` | `"sha256"` | Checksum algorithm |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `true` | Task success marker |
| `bytesTransferred` | `number` | Total bytes transferred |
| `localChecksum` | `string` | Local file checksum |
| `remoteChecksum` | `string` | Remote file checksum |
| `integrityVerified` | `boolean` | Whether checksums matched |

### Notes

- Validates local file exists via `stat()` before connecting
- Creates remote parent directories via `mkdir -p` (with sudo wrapping if enabled)
- Transfers via SFTP `fastPut` with progress logging every 2 seconds
- Remote checksum computed by running `sha256sum` or `md5sum` on the robot via SSH

---

## 3. GetRobotBasicInfoTask

### Overview

Reads robot hardware information from `/sys/robotInfo/*` and `/opt/cosmos/etc/secure/iot-gateway/device_id` via a shell script, parses the JSON output, and returns a structured `RobotBasicInfo` object.

### Input Parameters

Inherits all from `SshCommandTask`.

No additional parameters (command is hardcoded).

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `success` | `true` | Task success marker |
| `rawOutput` | `string` | Full stdout from the shell script |
| `robotInfo` | `RobotBasicInfo` | Parsed robot info object |
| `robotInfo.model` | `string` | Robot model |
| `robotInfo.robotSn` | `string` | Robot serial number |
| `robotInfo.thingsId` | `string` | IoT device ID |
| `robotInfo.vendorId` | `string` | Vendor ID |
| `robotInfo.productId` | `string` | Product ID |
| `robotInfo.mainBoardSn` | `string` | Main board serial number |
| `robotInfo.mainBoardId` | `string` | Main board ID |
| `robotInfo.mainSomSn` | `string` | SOM serial number |

### Notes

- Executes a multi-command shell script that reads from `cat`, `grep`, and `awk`
- Expects a JSON line in stdout; parses the first JSON line found
- Reads from `/sys/robotInfo/`, `/opt/cosmos/etc/secure/`, and `/sys/firmware/devicetree/base/`

---

## 3.1 GetBlackboxDeviceInfoTask

### Overview

Resolves the device id (a.k.a. `thingsId`) used by the `Collect BlackBox Logs` flow. It extends `GetRobotBasicInfoTask` and adds a manual override: when a `deviceId` is supplied, it is used directly and **no SSH connection is made**; otherwise the task falls back to the inherited SSH based robot basic info query.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `deviceId` | `string` | `""` | Manually provided blackbox device id. When non-empty, it is used as `robotInfo.thingsId` without any SSH query |
| `robotIp` | `string` | (required) | Target robot IP, only used when `deviceId` is empty (inherited) |
| `robotPort` | `number` | `22` | SSH port, only used when `deviceId` is empty (inherited) |

Inherits all remaining parameters from `GetRobotBasicInfoTask` / `SshCommandTask` (used only on the SSH fallback path).

### Output Parameters

Same shape as `GetRobotBasicInfoTask`:

| Field | Type | Description |
|-------|------|-------------|
| `success` | `true` | Task success marker |
| `source` | `"manual"` | Present only on the manual path; indicates the device id was supplied by the caller |
| `robotInfo` | `object` | On the manual path only `{ thingsId }` is populated; on the SSH path the full `RobotBasicInfo` object is returned |
| `rawOutput` | `string` | Full stdout (SSH path only) |
| `robotInfo.model` | `string` | Robot model (SSH path only) |
| `robotInfo.robotSn` | `string` | Robot serial number (SSH path only) |
| `robotInfo.thingsId` | `string` | IoT device ID (manual path: the supplied `deviceId`) |
| `robotInfo.vendorId` | `string` | Vendor ID (SSH path only) |
| `robotInfo.productId` | `string` | Product ID (SSH path only) |
| `robotInfo.mainBoardSn` | `string` | Main board serial number (SSH path only) |
| `robotInfo.mainBoardId` | `string` | Main board ID (SSH path only) |
| `robotInfo.mainSomSn` | `string` | SOM serial number (SSH path only) |

### Notes

- Direct subclass of `GetRobotBasicInfoTask`; only `onExec` is overridden to short-circuit on a non-empty `deviceId`.
- Manual path value is trimmed; whitespace-only input falls back to the SSH path.
- Used by the `Collect BlackBox Logs` DAG (`fetch_info`); the frontend collects manual device ids one per line and passes them through the flow `input.deviceId`.
- Mock variant (`MockGetBlackboxDeviceInfoTask`) mirrors the manual short-circuit and otherwise delegates to `MockGetRobotBasicInfoTask`.

---

## 4. UpdateRobotBasicInfoTask

### Overview

Writes robot basic info into the in-memory LRU cache (`MemStore`). No SSH or network operations.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `cacheKey` | `string` | (required) | Cache key for the robot |
| `cacheGeneration` | `string` | optional | Cache instance captured by the scheduled robot refresh before it reads the device |
| `robotInfo` | `RobotBasicInfo` | (required) | Robot info object to cache |

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `memStore` | `MemStore` | In-memory cache instance |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `success` | `true` | Task success marker |
| `updated` | `boolean` | True when the write was applied. False for a superseded entry or missing inputs. |

### Notes

- Only performs update if `cacheKey`, `robotInfo`, and `memStore` are all present
- Calls `memStore.updateCache(cacheKey, robotInfo, cacheGeneration)`. A late result for a deleted or replaced cache is skipped without publishing an SSE update.
- Basic info and software info are stored in separate cache entries (`{key}` and `{key}/sw`)

---

## 5. GetRobotSoftwareInfoTask

### Overview

Reads robot software version information from `/opt/cosmos/etc/ota/version`, `/mnt/cosmos/boot/etc/ota/minimal_system_version`, the GGR package via `adb shell dumpsys package com.syriusrobotics.platform.launcher`, and `/etc/l4t_jurassic_release` (falling back to `/etc/jurassic_release`) via a shell script, parses the JSON output, and returns a structured `RobotSoftwareInfo` object.

### Input Parameters

Inherits all from `SshCommandTask`.

No additional parameters (command is hardcoded).

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `success` | `true` | Task success marker |
| `rawOutput` | `string` | Full stdout from the shell script |
| `softwareInfo` | `RobotSoftwareInfo` | Parsed software info object |
| `softwareInfo.movebaseVersion` | `string` | Movebase version from `/opt/cosmos/etc/ota/version` |
| `softwareInfo.minimalSystemVersion` | `string` | Minimal system version from `/mnt/cosmos/boot/etc/ota/minimal_system_version` |
| `softwareInfo.ggrVersion` | `string` | GGR version from `adb shell dumpsys package com.syriusrobotics.platform.launcher` (first `versionName`) |
| `softwareInfo.l4tVersion` | `string` | L4T release version from `/etc/l4t_jurassic_release` (fallback `/etc/jurassic_release`) |

### Notes

- Executes a multi-command shell script that reads the version files with `cat` and queries the GGR Android package through `adb shell dumpsys`
- GGR version uses `grep versionName` and strips the `versionName=` prefix, keeping only the first match
- The robotService DAG chains this task after `GetRobotBasicInfoTask` (requires `robotInfo` for sequential execution)
- Expects a JSON line in stdout; parses the first JSON line found

---

## 6. UpdateRobotSoftwareInfoTask

### Overview

Writes robot software version info into a separate in-memory LRU cache entry (`MemStore`). No SSH or network operations.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `cacheKey` | `string` | (required) | Cache key for the robot software info (`{baseKey}/sw`) |
| `cacheGeneration` | `string` | optional | Cache instance captured by the scheduled robot refresh before it reads the device |
| `softwareInfo` | `RobotSoftwareInfo` | (required) | Robot software info object to cache |

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `memStore` | `MemStore` | In-memory cache instance |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `success` | `true` | Task success marker |
| `updated` | `boolean` | True when the write was applied. False for a superseded entry or missing inputs. |

### Notes

- Software info is stored in a separate cache entry from basic info (key suffixed with `/sw`). The software cache has its own generation, checked before the write. Late results cannot replace data fetched from a new endpoint.
- Only performs update if `cacheKey`, `softwareInfo`, and `memStore` are all present

---

## 7. DeleteRemotePathTask

### Overview

Deletes a specified path on the remote robot via `rm -rf` with sudo.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `targetPath` | `string` | (required) | Remote path to delete |

Inherits all from `SshCommandTask`. `sudo` is forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Refuses to delete root path `"/"` — throws an error
- Double-quote escapes the target path in the generated command
- Command format: `rm -rf -- "<escapedPath>"`

---

## 8. DeleteMovebaseTask

### Overview

Deletes the movebase offline OTA directory (`/mnt/sdcard/offlineota`) on the remote robot.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -rf /mnt/sdcard/offlineota`
- Used as the cleanup step in both movebase and BUP upgrade flows

---

## 9. TransferMovebaseTask

### Overview

Resolves the artifact storage path from the artifact service and uploads the artifact file to the robot via SFTP. No intermediate temp directory is used.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/mnt/sdcard/offlineota/alpha2_movebase_offline_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly

---

## 10. UpgradeMovebaseTask

### Overview

Executes the movebase offline upgrade script on the remote robot.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `900000` (15 min) | Override for long-running install |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 3-step command: (1) remove old extracted package, (2) unzip new package, (3) run `install_offline.sh`
- Default 15-minute timeout accommodates slow install scripts

---

## 11. RebootRobotTask

### Overview

Reboots the remote robot via `sudo reboot`. Tolerates expected connection-loss errors that occur when the robot goes down.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `bootWaitMs` | `number` | `0` | Wait duration before sending reboot command (ms), used to wait for async upgrade completion |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` forced to `1`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `reboot`
- Catches connection-loss errors (`timed out`, `connection lost`, `socket`, `econnreset`, `not connected`, `connection ended`) and treats them as success
- If `bootWaitMs > 0`, sleeps that duration before sending reboot command, allowing async upgrade scripts to complete on the robot
- BUP upgrade flow configures `bootWaitMs: 60000` (60s) in the DAG

---

## 12. MatchFileContentTask

### Overview

Reads a remote file via `cat` and compares its content (trimmed) against an expected string.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `filePath` | `string` | (required) | Full path to the remote file |
| `expectedContent` | `string` | (required) | Expected file content (exact match after trim) |

Inherits all from `SshCommandTask`. `sudo` forced to `false`, `retryCount` forced to `1`.

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| (inherited) | | All fields from `SshCommandTask` |
| `matched` | `true` | Content match confirmed |
| `filePath` | `string` | Path that was checked |
| `expectedContent` | `string` | Expected content |
| `actualContent` | `string` | Actual file content (trimmed) |

### Notes

- Generates SSH command: `cat "<filePath>"`
- Comparison is exact-match after trimming whitespace from both sides
- Throws with a detailed mismatch error if content differs

---

## 13. MatchMovebaseVersionTask

### Overview

Checks the robot's movebase version file against an expected version string. Used for post-upgrade verification.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `retryCount` | `number` | `10` | High retry count for post-reboot timing |
| `commandTimeout` | `number` | `30000` | Command timeout (ms) |
| `connectTimeout` | `number` | `10000` | Connection timeout (ms) |

Inherits `filePath` and `expectedContent` from `MatchFileContentTask`.

### Output Parameters

Same as `MatchFileContentTask`.

### Notes

- Hardcoded file path: `/opt/cosmos/etc/ota/version`
- Default 10 retries account for post-reboot boot-up time
- Inherits content comparison logic from `MatchFileContentTask`

---

## 14. TransferBUPTask

### Overview

Resolves the BUP artifact storage path from the artifact service and uploads the artifact file to the robot via SFTP. No intermediate temp directory is used.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

Same as `TransferMovebaseTask` (`artifactService`).

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/mnt/sdcard/bup_offlineota/bup_offline_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- Implementation mirrors `TransferMovebaseTask`

---

## 15. TransferBUPScriptTask

### Overview

Transfers the `upgrade_bup.sh` script from the backend `res/` directory to `/tmp/upgrade_bup.sh` on the remote robot via SFTP. Executed after the BUP artifact transfer, before the upgrade command.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| (none task-specific) | | | |

Inherits all from `SshFileTransferTask`. `localFilePath`, `remoteFilePath`, `sudo`, `verifyChecksum`, and `retryCount` are hardcoded.

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded local path: `res/upgrade_bup.sh` in the backend root, resolved through `resolveBackendPath` for source and pkg snapshot layouts on Node.js 18
- Hardcoded remote path: `/tmp/upgrade_bup.sh`
- `sudo` forced to `true`, `verifyChecksum` forced to `false`, `retryCount` forced to `1`
- The remote script is consumed by `UpgradeBUPTask` which runs it in the upgrade command chain

---

## 16. UpgradeBUPTask

### Overview

Executes the BUP firmware upgrade on the remote robot.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `900000` (15 min) | Override for long-running upgrade |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: (1) remove old extracted BUP package, (2) unzip new BUP package to `/mnt/sdcard/bup_offlineota`, (3) sync `/etc/l4t_jurassic_release` and `/etc/jurassic_release` (copy whichever file is missing from the existing one), (4) chmod both the package scripts and `/tmp/upgrade_bup.sh`, (5) run `/tmp/upgrade_bup.sh` (transferred by `TransferBUPScriptTask`)
- Default 15-minute timeout accommodates slow upgrade scripts
- Structure mirrors `UpgradeMovebaseTask`
- BUP working directory: `/mnt/sdcard/bup_offlineota`

---

## 17. MatchBUPVersionTask

### Overview

Checks the robot's BUP version file against an expected version string. Used for post-upgrade verification. The comparison uses suffix matching because robot BUP release strings may include a prefix while the frontend supplies only the version suffix.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `retryCount` | `number` | `10` | High retry count for post-reboot timing |
| `commandTimeout` | `number` | `30000` | Command timeout (ms) |
| `connectTimeout` | `number` | `10000` | Connection timeout (ms) |

Inherits `filePath` and `expectedContent` from `MatchFileContentTask`.

### Output Parameters

Same as `MatchFileContentTask`.

### Notes

- Hardcoded file path: `/etc/l4t_jurassic_release`
- Matches `actualContent.trim().endsWith(expectedContent.trim())`; for example, actual `xxx-1.1.945` matches expected `1.1.945`
- Keeps retry and timeout behavior aligned with post-reboot BUP verification

---

## 18. DeleteBUPTask

### Overview

Deletes the BUP offline OTA directory (`/mnt/sdcard/offlineota`) on the remote robot.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -rf /mnt/sdcard/offlineota`
- Used as the cleanup step in the BUP upgrade flow

---

## 19. TransferAppletEngineConfigTask

### Overview

Resolves the AppletEngine config artifact storage path from the artifact service, then uploads it to the robot via SFTP. Used as the first step of the `Deploy AppletEngine Config` flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to download |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/ae_config_package.zip`
- Resolves local path via `artifactService.getArtifactPath(artifactId)` (no temp directory created); falls through to parent `SshFileTransferTask.onExec` when no `artifactId`/`artifactService` is provided.
- If `artifactId` or `artifactService` is absent, falls through to `super.exec()` directly

---

## 20. DeployAppletEngineConfigTask

### Overview

Extracts the uploaded AppletEngine config zip directly into `/opt/cosmos/bin/applet-engine` on the robot, fixes ownership to `cosmos:cosmos`, removes the original zip on `/tmp`, and restarts `cosmos-applet-engine.service`.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `commandTimeout` defaults to `60000`, and `retryCount` is forced to `1` because the deploy command mutates remote state and must not be retried without rerunning transfer.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded multi-step command: verify `/opt/cosmos/bin/applet-engine` exists (fail with non-zero exit when missing), `unzip -o` the package directly into the deploy directory, `chown -R cosmos:cosmos`, remove the zip on `/tmp`, then run `systemctl restart cosmos-applet-engine.service`.
- Does **not** auto-create the deploy target directory. If `/opt/cosmos/bin/applet-engine` is missing, the first segment exits with code 1 and stderr `Deploy target not found: /opt/cosmos/bin/applet-engine`, causing the whole chain to fail.
- `unzip -o` overwrites same-named files inside the deploy directory without prompting and does NOT clear pre-existing files outside the zip's content set. No `/tmp/ae_config_extract` staging directory is used.
- Used as the `deploy` step of the Deploy AppletEngine Config DAG.

---

## 21. DeleteAppletEngineConfigTask

### Overview

Removes the transferred AppletEngine config zip on the robot at `/tmp/ae_config_package.zip`. Idempotent and safe to invoke from the Deploy AppletEngine Config errorDag.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/ae_config_package.zip`
- Implementation mirrors `DeleteMovebaseTask`

---

## 19. MovebaseDiskCleanupTask

### Overview

Runs the Alpha2 Movebase post-upgrade disk cleanup SOP on a remote robot through SSH. The task removes known upgrade residue with a compact `&&`-chained cleanup command.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `cleanUserHomes` | `boolean \| string` | `false` | When true, also cleans contents of `/home/developer` and `/home/factory`. Kept false by default because those locations can contain user-generated FAE or factory files. |
| `commandTimeout` | `number` | `10000` | Command execution timeout (ms) |
| `retryCount` | `number` | `1` | Max retry attempts |

Inherits all connection and credential parameters from `SshCommandTask`. `sudo` is forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Deletes `/etc/l4t_ota` when present.
- Deletes only `.deb` and `.apk` files under `/opt/cosmos/ota/recovery`.
- Deletes `/opt/cosmos/lib/vendor` when present.
- Cleans contents of `/mnt/cosmos/boot/lib/bootstrapper` when present.
- Cleans `/home/developer` and `/home/factory` contents only when `cleanUserHomes` is true.
- Does not automatically delete files under `/opt/cosmos/bin` to avoid removing executable programs.
- Uses a direct cleanup command chain joined by `&&`; it does not emit extra `echo`, `df -h`, or `du -sh` output.
- Missing optional directories are tolerated through `find ... 2>/dev/null || true` where needed.
- Mock variant returns a successful SSH-style result without connecting to a robot.

---

## 20. SleepTask

### Overview

Pauses the task flow for a configurable number of milliseconds. Used to wait between dependent tasks (e.g., waiting for robot reboot to complete).

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `sleepMs` | `number` | `0` | Duration to sleep in milliseconds |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `true` | Task success marker |

### Notes

- Does not require SSH connection or robot interaction
- Simply awaits `setTimeout` for the specified duration in milliseconds
- Mock variant returns immediately without sleeping
- BUP upgrade flow configures `sleepMs: 120000` (120s) in the DAG

---

## 21. WaitSshConnectedTask

### Overview

Waits until an SSH session can be established with the robot. The task only verifies connection readiness and closes the SSH session immediately after `ready`; it does not execute a remote command.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP address |
| `robotPort` | `number` | `22` | SSH port |
| `robotMdnsDomain` | `string \| undefined` | `undefined` | mDNS domain, takes precedence over IP |
| `sshUsername` | `string` | `SSH_USERNAME` | SSH login username |
| `sshPassword` | `string` | `SSH_PASSWORD` | SSH login password |
| `timeout` | `number \| undefined` | `undefined` | Total wait timeout in milliseconds; undefined means wait indefinitely |
| `ignoreFailure` | `boolean` | `false` | If true, on timeout this task returns a soft-failure result (`done:true, success:false, state, attempts, elapsedMs, error`) instead of throwing. Consumed by this task internally; `BaseTask`'s ignoreFailure translation does not apply to this soft-failure path. See `backend_base_task_design.md` 鎼?.2. |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `boolean` | Whether the target state was reached |
| `state` | `"connected" \| "disconnected" \| "unknown"` | Observed final SSH state |
| `attempts` | `number` | Number of SSH probes performed |
| `elapsedMs` | `number` | Total elapsed time in milliseconds |
| `error` | `string \| undefined` | Failure message in the soft-failure return path. Populated by this task itself, not by `BaseTask`. |

### Notes

- `ignoreFailure` is consumed by this task internally to choose between "throw on timeout" and "return soft-failure with partial fields"; `BaseTask`'s ignoreFailure translation does not apply to the soft-failure path. See `backend_base_task_design.md` §2.2.
- Uses `ssh2.Client` connection readiness as the probe signal.
- Uses `robotMdnsDomain` when present, otherwise `robotIp`.
- Does not log passwords or other sensitive credentials.
- Polls until connected or until `timeout` expires.
- Mock variant returns a successful connected state immediately.

---

## 22. WaitSshDisconnectedTask

### Overview

Waits until an SSH session can no longer be established with the robot. This is intended for reboot and upgrade flows where the current SSH service must drop before a later reconnect check.

### Input Parameters

Same as `WaitSshConnectedTask`.

### Output Parameters

Same as `WaitSshConnectedTask`; successful completion returns `state: "disconnected"`.

### Notes

- Uses the same shared SSH probe and wait helper as `WaitSshConnectedTask`.
- A failed SSH connection attempt is treated as the desired disconnected state.
- Polls until disconnected or until `timeout` expires.
- Mock variant returns a successful disconnected state immediately.

---

## 23. WaitSshReconnectTask

### Overview

Waits for a complete SSH reconnect cycle by first waiting for SSH disconnection and then waiting for SSH connection success. This task is a composition task for robot reboot and upgrade flows.

### Input Parameters

Same as `WaitSshConnectedTask`.

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `boolean` | Whether both disconnect and reconnect phases completed |
| `state` | `"connected" \| "disconnected" \| "unknown"` | Final observed SSH state |
| `disconnectResult` | `ValueMap \| undefined` | Result returned by `WaitSshDisconnectedTask` |
| `connectResult` | `ValueMap \| undefined` | Result returned by `WaitSshConnectedTask` |
| `elapsedMs` | `number` | Total elapsed time in milliseconds |
| `error` | `string \| undefined` | Failure message in the soft-failure return path. Populated by this task itself, not by `BaseTask`. See `backend_base_task_design.md` 鎼?.2. |

### Notes

- Must call `WaitSshDisconnectedTask` followed by `WaitSshConnectedTask`; it must not duplicate the SSH probe loop.
- A single `timeout` value is treated as the total budget for both phases. The reconnect phase receives the remaining timeout after the disconnect phase completes.
- Undefined `timeout` means both phases wait indefinitely.
- `ignoreFailure` is consumed by this task internally (delegating to the underlying wait phases). When true, a phase failure becomes a soft-failure return (`done:true, success:false, state, ...`) instead of a thrown error; `BaseTask`'s ignoreFailure translation does not apply to this soft-failure path. See `backend_base_task_design.md` §2.2.
- Mock variant composes the mock disconnected and connected tasks.

---

## 24. TransferAlpha2MapTask

### Overview

Resolves the Alpha2 map artifact storage path from the artifact service and uploads the artifact file to the robot via SFTP. No intermediate temp directory is used.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/alpha2_map_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferMovebaseTask`

---

## 25. ApplyAlpha2MapTask

### Overview

Executes the Alpha2 map application commands on the remote robot: clears existing map data, extracts the new map zip, updates directory ownership, removes existing SQLite database files, and restarts the marie service.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `60000` (1 min) | Override for map extraction |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 5-step command:
  1. `rm -rf /opt/cosmos/map/ws/*` — clear existing map data
  2. `unzip -o /tmp/alpha2_map_package.zip -d /opt/cosmos/map/ws` — extract new map package
  3. `chown -R pivot:pivot /opt/cosmos/map/` — update directory ownership
  4. `rm /opt/cosmos/map/sqlite/*` — delete existing SQLite database files
  5. `systemctl restart marie.service` — restart the marie service
- Commands are `&&`-chained; any step failure fails the entire task
- Default 60-second timeout accommodates map extraction
- The map package is expected at `/tmp/alpha2_map_package.zip` (transferred by `TransferAlpha2MapTask`)
- After successful application, marie detects the map directory change within ~20 seconds and loads the new map

---

## 26. DeleteAlpha2MapTask

### Overview

Deletes the transferred Alpha2 map package (`/tmp/alpha2_map_package.zip`) on the remote robot after successful map application.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -rf /tmp/alpha2_map_package.zip`
- Used as the cleanup step in the Alpha2 map application flow
- Implementation mirrors `DeleteMovebaseTask`

---

## 27. TransferIotGatewayConfigTask

### Overview

Transfers the local `update-iot-gateway-config.py` Python script to `/tmp/update-iot-gateway-config.py` on the remote robot.

### Input Parameters

Inherits all from `SshFileTransferTask`. The `localFilePath` and `remoteFilePath` are hardcoded:

- **localFilePath**: `src/backend/res/update-iot-gateway-config.py` (resolved through `resolveBackendPath` for source and pkg snapshot layouts on Node.js 18)
- **remoteFilePath**: `/tmp/update-iot-gateway-config.py`
- **verifyChecksum**: `false`
- **retryCount**: `1`

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Transfers a Python 3.6-compatible script, not the full YAML configuration file.
- The script uses only the Python standard library and hardcodes the replacement `public_key`.
- The script is placed in `/tmp/` before being executed and deleted by `UpdateIotGatewayConfigTask`.

---

## 28. UpdateIotGatewayConfigTask

### Overview

Executes a compound SSH command on the remote robot to:
1. Run `/tmp/update-iot-gateway-config.py` with `python3` to replace `megacosmosMirrorMockCredentials.public_key` in `/mnt/cosmos/boot/etc/iot-gateway/application-prod.yaml`
2. Remove the temporary Python script from `/tmp/`
3. Clean up APT cache and trusted GPG keys (optional — failures are ignored via `|| true`)
4. Restart `syrius-iot-gateway.service` and `cosmos-update-engine.service` (optional — failures are ignored via `|| true`)

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`. Default `commandTimeout`: 120000ms (2 minutes).

### Output Parameters

Same as `SshCommandTask`.

### Notes

- The task depends on `TransferIotGatewayConfigTask` to place `/tmp/update-iot-gateway-config.py` before execution.
- The task no longer replaces the full YAML file.
- Hardcoded command chain includes:
  1. `python3 /tmp/update-iot-gateway-config.py` — update the remote YAML content
  2. `rm -f /tmp/update-iot-gateway-config.py` — remove the temporary script
  3. `rm /opt/cosmos/var/cosmos_update_engine/apt/trusted.gpg* || true` — clean trusted GPG keys (optional)
  4. `rm /opt/cosmos/var/cosmos_update_engine/apt/nexus.asc || true` — clean Nexus GPG key (optional)
  5. `rm -rf /var/lib/apt/lists/* || true` — clean APT lists (optional)
  6. `apt clean || true` — clean APT cache (optional)
  7. `systemctl restart syrius-iot-gateway.service || true` — restart iot-gateway service (optional)
  8. `systemctl restart cosmos-update-engine.service || true` — restart update engine service (optional)
- Cleanup and restart steps use `|| true` to prevent individual cleanup/restart failures from failing the whole task.
- The Python script execution is critical; if it fails, the task fails.
- The service restarts take effect after the reboot step in the DAG flow.

---

## 29. SshFileDownloadTask

Base class for all SFTP file download tasks.

### Overview

Downloads a remote file from a robot to the local machine via SFTP (ssh2 library). Validates remote file existence via SFTP stat, optionally verifies integrity via checksum comparison (remote before download, local after download), and supports progress logging.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP address |
| `robotPort` | `number` | `22` | SSH port |
| `robotMdnsDomain` | `string \| undefined` | `undefined` | mDNS domain |
| `timeout` | `number` | `30000` | General timeout (ms) |
| `retryCount` | `number` | `3` | Max retry attempts |
| `sshUsername` | `string` | `SSH_USERNAME` | SSH login username |
| `sshPassword` | `string` | `SSH_PASSWORD` | SSH login password |
| `remoteFilePath` | `string` | (required) | Remote file path to download |
| `localTargetDir` | `string` | (required) | Local destination directory |
| `localFileName` | `string \| undefined` | `undefined` | Optional local file name; defaults to `basename(remoteFilePath)` |
| `verifyChecksum` | `boolean` | `true` | Whether to verify transfer integrity |
| `checksumAlgorithm` | `"sha256" \| "md5"` | `"sha256"` | Checksum algorithm |

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `true` | Task success marker |
| `bytesTransferred` | `number` | Total bytes transferred |
| `localFilePath` | `string` | Actual saved path (`targetDir/basename`) |
| `localChecksum` | `string` | Local file checksum |
| `remoteChecksum` | `string` | Remote file checksum |
| `integrityVerified` | `boolean` | Whether checksums matched |

### Notes

- Ensures local target directory exists via `mkdir -p` before download
- Verifies remote file exists via SFTP `stat()` before downloading
- Computes remote checksum first (via SSH `exec sha256sum`), then downloads via SFTP `fastGet`, then computes local checksum
- Downloads via SFTP `fastGet` with progress logging every 2 seconds
- File saved as `{localTargetDir}/{basename(remoteFilePath)}`, or `{localTargetDir}/{localFileName}` when `localFileName` is provided
- Used by the `download-alpha2-map` DAG with `remoteFilePath` hardcoded to `/opt/cosmos/map/preview/sketch.zip`

---

## 30. TransferGGR3ConfigTask

### Overview

Resolves the GGR3 config artifact storage path from the artifact service, then uploads it to the robot via SFTP. Used as the first step of the `Deploy GGR3 Config` flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to download |

Inherits all from `SshFileTransferTask`. `sudo` forced to `false` so the zip is uploaded by the SSH user (`developer`) and later removed by the same identity; `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/ggr3_config.zip`
- Resolves local path via `artifactService.getArtifactPath(artifactId)`; falls through to parent `SshFileTransferTask.onExec` when no `artifactId`/`artifactService` is provided.
- If `artifactId` or `artifactService` is absent, falls through to `super.exec()` directly.
- Mirrors `TransferAppletEngineConfigTask` pattern.

---

## 31. DeployGGR3ConfigTask

### Overview

Extracts the uploaded GGR3 config zip into `/tmp/ggr3_config` on the robot, uses `adb push` to transfer the extracted files to the Android device target directory, and removes the temporary files. The Android device adb state is checked first and the adb authorization is reset only when the device reports `unauthorized`.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `false` so every step runs as the SSH user (`developer`); the only privileged step is the adb key reset, wrapped with an explicit `echo "<password>" | sudo -S -p ''` prefix. `commandTimeout` defaults to `120000` (the adb authorization wait alone can take up to 60 seconds), and `retryCount` is forced to `1` because the deploy command mutates remote state and must not be retried without rerunning transfer.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded multi-step command:
  1. Verify `adb` exists on the robot (`command -v adb`), fail otherwise
  2. Probe the device: `ADB_STATE=$(adb shell echo ok 2>&1)`
  3. When the output contains `unauthorized`: `sudo rm -rf ~/.android`, `adb kill-server`, `adb start-server`, then poll every 5 seconds for up to 60 seconds. Continue as soon as the device is authorized, fail immediately when the re-probe reports any other state, and fail with `ADB device is still unauthorized after 60 seconds` when the timeout expires
  4. When the output already contains `ok`: continue directly to the deploy steps
  5. Any other output (for example `no devices/emulators found`): fail immediately and echo the original output
  6. Verify `/tmp/ggr3_config.zip` exists (fail with non-zero exit when missing)
  7. `mkdir -p /tmp/ggr3_config`
  8. `unzip -o /tmp/ggr3_config.zip -d /tmp/ggr3_config`
  9. `adb push /tmp/ggr3_config/. /sdcard/Android/data/com.syriusrobotics.platform.launcher/files/ae/`
  10. `rm -rf /tmp/ggr3_config /tmp/ggr3_config.zip`
- All steps run as `developer`, so the adb server and key live in `/home/developer/.android`; the `~` in the reset is expanded by the same user shell, so the pre-check, the push, and the key reset all use one adb identity.
- The reset is conditional: a device that already reports `ok` goes straight to the deploy steps without restarting the adb server.
- Uses `rm -rf` (not `rm -f`) because it removes a directory tree, and stays idempotent when the directory is absent.
- `adb push` with `/.` suffix automatically creates the target directory if missing.
- Used as the `deploy` step of the Deploy GGR3 Config DAG.
- Prerequisites: `adb` must be installed on the robot; Android device must be connected via USB and authorized.

---

## 32. DeleteGGR3ConfigTask

### Overview

Removes the extracted GGR3 config directory and the transferred zip on the robot. Idempotent and safe to invoke from the Deploy GGR3 Config errorDag.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -rf /tmp/ggr3_config /tmp/ggr3_config.zip`
- Uses `rm -rf` because it cleans up both a directory tree and the zip file.
- Mirrors `DeleteAppletEngineConfigTask` pattern.

---

## 33. TransferAppTask

### Overview

Resolves the APK artifact storage path from the artifact service and uploads it to the robot via SFTP. Used as the first step of the `Install App` flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/app_package.apk`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly (no temp directory created)
- Implementation mirrors `TransferBUPTask`

---

## 34. InstallAppTask

### Overview

Performs the complete APK installation workflow on the remote robot in a single SSH command: ADB auth fix (only when needed), stop kuaye service, install APK via `adb install -d -r`, restart kuaye service, and cleanup.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `300000` (5 min) | Override for long-running install |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Combined command is wrapped in `sh -c '...'` and executed with `sudo`.
- At runtime it checks `adb devices` for an already-authorized device (`\s+device$`):
  - **Authorized path**: stop kuaye service, install APK, restart kuaye service.
  - **Unauthorized path**: reset ADB auth directory and ADB server, fix `~/.android/` ownership to `developer:developer`, wait 3 seconds, stop kuaye service, install APK, restart kuaye service.
- ADB reset steps run only when no authorized device is detected, avoiding unnecessary re-authorization prompts on robots that auto-authorize.
- Uses `-d` (downgrade) and `-r` (replace/overwrite) flags
- The final `rm -f /tmp/app_package.apk || true` cleanup runs in both branches

---

## 35. CleanupAppTask

### Overview

Deletes the transferred APK file (`/tmp/app_package.apk`) on the remote robot. Used as the error DAG cleanup step when installation fails.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/app_package.apk`
- Uses `-f` (force) to silently ignore missing files

---

## 36. TransferDragonball3Task

### Overview

Resolves the dragonball3 firmware artifact storage path from the artifact service and uploads it to the robot via SFTP. Used as the `transfer` step of the Install Dragonball3 firmware flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID of the dragonball3 `.deb` package |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/dragonball3_package.deb`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferBUPTask` / `TransferAppTask`

---

## 37. InstallDragonball3Task

### Overview

Installs the dragonball3 firmware package on the remote robot via `dpkg -i`. Used as the `install` step of the Install Dragonball3 firmware flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `300000` (5 min) | Override for long-running install |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `FORCE_UPDATE=1 dpkg -i /tmp/dragonball3_package.deb`
- Default 5-minute timeout accommodates dpkg execution duration
- Does not clean up the `.deb` file itself; cleanup happens via `DeleteDragonball3Task` in the errorDag when installation fails. On success, the subsequent `RebootRobotTask` discards the file via reboot.

---

## 38. DeleteDragonball3Task

### Overview

Deletes the transferred dragonball3 `.deb` file (`/tmp/dragonball3_package.deb`) on the remote robot. Used as the error DAG cleanup step when dragonball3 installation fails.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/dragonball3_package.deb`
- Uses `-f` (force) to silently ignore missing files

---

## 39. TransferAlgorithmConfigTask

### Overview

Resolves the algorithm config artifact storage path from the artifact service and uploads the zip to the robot via SFTP. Used as the `transfer` step of the Update Algorithm Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/algorithm_config_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferAlpha2MapTask`

---

## 40. UpdateAlgorithmConfigTask

### Overview

Extracts the uploaded algorithm config zip into `/opt/cosmos/etc/rdconf` so that the archive's top-level `config_tree` folder is deployed to `/opt/cosmos/etc/rdconf/config_tree`, then fixes directory ownership to `cosmos:cosmos`. Used as the `update_config` step of the Update Algorithm Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `60000` (1 min) | Override for config extraction |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` is forced to `1` because the command mutates remote state and must not be retried without rerunning transfer.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 2-step command joined by `&&`:
  1. `unzip -o /tmp/algorithm_config_package.zip -d /opt/cosmos/etc/rdconf` — the zip root contains the `config_tree` folder, so the extraction root is the parent `rdconf` directory (extracting directly into `config_tree` would create `config_tree/config_tree`); same-named files are overwritten
  2. `chown -R cosmos:cosmos /opt/cosmos/etc/rdconf/config_tree` — fix user and group ownership
- Does **not** clear the target directory first: files outside the zip's content set remain untouched
- Does **not** include any `systemctl restart` / `reboot`: no service is restarted by this task
- The temporary zip is removed by `DeleteAlgorithmConfigTask` after a successful update (or by the errorDag on failure)
- Mock variant returns a successful SSH-style result without connecting to a robot

---

## 41. DeleteAlgorithmConfigTask

### Overview

Deletes the transferred algorithm config zip (`/tmp/algorithm_config_package.zip`) on the remote robot. Used as the success-flow cleanup step and the errorDag cleanup step of the Update Algorithm Config flow.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/algorithm_config_package.zip`
- Uses `-f` (force) to silently ignore a missing file, keeping the cleanup idempotent
- Implementation mirrors `DeleteAppletEngineConfigTask`

---

## 42. CollectBlackboxLogTask

### Overview

Triggers Alpha2 Movebase blackbox log collection for a robot by publishing an MQTT request to the robot's AWS IoT topics (matching the standalone `collect.py` protocol) and waiting for the `taskFinished` response. Produces the S3 download URL and `aws s3` ls/cp commands. The robot uploads the collected log zip to S3 itself; this task never downloads it.

The robot's DeviceID (`--did`) is resolved automatically from the robot's `thingsId`, which is produced by the upstream `GetBlackboxDeviceInfoTask` (the DAG chains `fetch_info → collect_logs`). That upstream task reads `thingsId` over SSH from a selected robot, or uses a manually entered device id directly without SSH.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotInfo` | `object` | (required) | Result of `GetRobotBasicInfoTask`; must carry `thingsId` used as the MQTT DeviceID |
| `region` | `string` | `"cn"` | Cloud region: `cn` (AWS IoT cn-northwest-1) or `ap` (AWS IoT ap-northeast-1) |
| `procList` | `string \| string[]` | (required) | Process names to collect, comma-separated string or array; empty is rejected |

### Context Parameters

None.

### Output Parameters

| Field | Type | Description |
|-------|------|-------------|
| `done` | `true` | Flow completion marker |
| `success` | `true` | Task success marker |
| `deviceId` | `string` | Robot DeviceID used for the MQTT topics |
| `region` | `"cn" \| "ap"` | Resolved region |
| `processNames` | `string[]` | Normalized process list actually requested |
| `cloudTaskID` | `string` | Cloud task ID (`YYYY-MMDD-HHMM`) |
| `blackBoxTaskID` | `string` | Task ID reported by the robot in the `taskFinished` response |
| `s3Url` | `string` | S3 download URL: `{bucket}{blackBoxTaskID first `_` replaced by `/{deviceId}/`}.zip` |
| `s3LsCommand` | `string` | `aws s3 --profile {profile} ls {s3Url}` |
| `s3CpCommand` | `string` | `aws s3 --profile {profile} cp {s3Url} .` |

### Notes

- Direct `BaseTask` subclass (not an SSH/SFTP task); talks to AWS IoT via MQTT over TLS port 8883 using client certificates under `res/blackbox/{cn,ap}` (per-region certs/keys are versioned in this repository for internal distribution).
- Uses the `mqtt` npm package through `src/backend/src/services/blackbox/blackboxClient.ts`; pure protocol helpers live in `blackboxProtocol.ts`; region constants in `blackboxConfig.ts`.
- Topics and payload follow `collect.py`: `snapshot/blackbox/{deviceId}/{keepalive|request|response}` with payload `{ cloudTaskID, action: "createTask", processList: [{ name, contextTypes: [{ name: "log" }] }] }`.
- Waits up to `timeoutMs` (default 6,000,000 ms, i.e. 6000 s, matching the script) for `msg == "taskFinished"`; ignores other response messages after logging.
- Connect failures retry up to 3 attempts with exponential backoff inside `blackboxClient`.
- Throws on missing `thingsId`, empty process list, unsupported region, missing cert files, or timeout; `BaseTask` translates the thrown failure when `ignoreFailure` is set.
- Mock variant (`MockCollectBlackboxLogTask`) simulates success (~1.5 s) and returns a deterministic S3 URL/profile command so flows and E2E can run without a broker.

---

## 43. TransferBoosterTask

### Overview

Resolves the Booster zip artifact storage path from the artifact service and uploads it to the robot via SFTP. Used as the `transfer` step of the Install Minimal System (Booster) flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID of the Booster zip package |

Inherits all from `SshFileTransferTask`. `sudo` forced to `false`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/booster.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferDragonball3Task`

---

## 44. InstallBoosterTask

### Overview

Installs the Booster minimal system on the remote robot: stops `cosmos-update-engine.service`, waits 6 seconds, cleans `/tmp/ota`, unzips the uploaded package into it and runs the bundled `install_booster.sh` with sudo. Used as the `install` step of the Install Minimal System (Booster) flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `900000` (15 min) | Override for long-running installation |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `systemctl stop cosmos-update-engine.service && sleep 6 && rm -rf /tmp/ota && unzip -o /tmp/booster.zip -d /tmp/ota && sh -c 'cd /tmp/ota; ./install_booster.sh'`
- `cosmos-update-engine.service` is stopped and installation waits 6 seconds before touching `/tmp/ota` so the update engine releases the package files
- `cd` stays inside `sh -c` because `SshCommandTask` prefixes every `&&` segment with sudo, and `sudo cd` is invalid; the inner separator is `;` so the command is not split into a separate sudo segment
- 15-minute default timeout accommodates the minimal system installation
- Does not clean up `/tmp/booster.zip` or `/tmp/ota` on success so that on-site troubleshooting remains possible; reruns are idempotent because `/tmp/ota` is removed first

---

## 45. RobotPowerTask

### Overview

Powers a robot off by invoking the Syrius bootstrapper D-Bus `Shutdown` method, or restarts it with `sudo reboot`; both run over SSH. The same resolver backs both the robot list power buttons (executed directly by `RobotPowerService`, without a flow) and the batch `Shutdown Robots` / `Reboot Robots` task types, so both paths issue identical commands.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `powerAction` | `"shutdown" \| "reboot"` | (required) | Bootstrapper method to invoke; any other value throws |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` forced to `1`, `commandTimeout` defaults to `30000`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Command:
  - `shutdown`: `dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.system.Shutdown`
  - `reboot`: `reboot` (elevated to `sudo reboot` by `SshCommandTask`)
- Neither command contains `&&`, so `SshCommandTask` sudo-wrapping prefixes it exactly once.
- Power actions are fire-and-forget: `onExec` ignores every failure and always returns `{ done: true, success: true, stdout: "", stderr: "", exitCode: 0 }`, logging the underlying error as a warning. The outcome can never be confirmed reliably because the host powers off or restarts as soon as the command is delivered: for `shutdown` the `--print-reply` return is usually lost (the host goes down first, yielding `org.freedesktop.DBus.Error.NoReply`, exit code 1), and in both cases the SSH session then drops. This covers both the direct robot-list action and the batch `shutdown-robots` / `reboot-robots` flows.
- `powerAction` is required and validated; a missing or unknown value throws before any SSH connection is opened.
- Batch DAGs pass the action as a literal (`params: { powerAction: { value: "shutdown" } }`), so the task types require no user parameters.
- Mock variant (`MockRobotPowerTask`) logs the requested action, sleeps ~1 s, and returns success so flows, direct power actions, and E2E can run without a robot.

---

## 46. TransferAlpha19MovebaseTask

### Overview

Resolves the Alpha1.9 Movebase offline package artifact and uploads it to the robot via SFTP. No intermediate temp directory is used.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |
| `timeout` | `number` | `120000` (2 min) | SSH connect/mkdir/checksum timeout; raised for the large package checksum |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/mnt/sdcard/offlineota/alpha1_9_movebase_offline_package.zip`
- Uses a different remote filename from `TransferMovebaseTask` so the Alpha1.9 and Alpha2 packages cannot overwrite each other
- The Alpha1.9 package is about 856 MB (125 files); the remote SHA-256 calculation during integrity verification can exceed the generic 30 s timeout, so `timeout` defaults to 120 s
- Checksum verification stays enabled; the default retry count (3) is unchanged
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferMovebaseTask`

---

## 47. UpgradeAlpha19MovebaseTask

### Overview

Extracts the Alpha1.9 Movebase offline package on the remote robot and runs its bundled `install_offline.sh` installer.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `1800000` (30 min) | Override for the long-running offline installation |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 3-step command:
  1. `rm -rf /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package-*` — remove the previously extracted package
  2. `unzip -o /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package.zip -d /mnt/sdcard/offlineota` — extract the package (top-level directory is `alpha1_9_movebase_offline_package-5.3.2148`)
  3. `bash /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package-*/install_offline.sh` — run the bundled installer
- The bundled `install_offline.sh` needs no modification for RobotOps Studio:
  - It is a Bash script (`set -euo pipefail`, `local`) and must be started with `bash`; invoking it explicitly also avoids depending on the executable bit restored by `unzip`
  - It resolves its own directory through `BASH_SOURCE`, so no `cd` is needed (unlike `InstallBoosterTask`, which must keep `cd` inside `sh -c` to avoid `sudo cd`)
  - It calls `sudo` internally; because the task already runs under sudo, those nested calls execute as root and never prompt for a password
  - It installs `cosmos-manifests` and `update-bionic` version `5.3.2148`, which writes `/opt/cosmos/etc/ota/version`; `MatchMovebaseVersionTask` can therefore verify the result with expected version `5.3.2148`
- The command is `&&`-chained; any step failure fails the entire task
- The 30-minute timeout accommodates installing 125 deb packages, including large navigation and perception packages
- Cleanup after a successful upgrade is handled by `DeleteMovebaseTask`, which removes the whole `/mnt/sdcard/offlineota` directory

---

## 48. TransferDebPackageTask

### Overview

Resolves a `.deb` artifact path from the artifact service and uploads it to the robot via SFTP. Used as the `transfer` step of the Install Deb Package flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID of the `.deb` package |
| `timeout` | `number` | `120000` | SSH/mkdir/checksum timeout; raised to cover checksum of larger `.deb` files |

Inherits all from `SshFileTransferTask`. `sudo` forced to `false`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve the local artifact path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/install_deb_package.deb`.
- The fixed remote filename only affects the temporary path; the installed package name is determined by the `.deb` `Package` control field and is not changed by the transfer filename.
- `sudo` stays `false` to avoid `SshFileTransferTask.ensureRemoteParentDir` running `chown -R developer:developer /tmp`.
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly.
- Logs `artifactId` and `localFilePath`; the original artifact filename is retained for diagnostics only.
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly.
- Implementation mirrors `TransferBoosterTask` / `TransferDragonball3Task`.

---

## 49. InstallDebPackageTask

### Overview

Installs or upgrades the transferred `.deb` package on the remote robot. It resolves the Debian package name from the `.deb` control metadata, marks it manual before installation, runs `dpkg -i --force-confold`, marks it manual again after a successful install, and removes the temporary package file.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `300000` (5 min) | Override for the installation command |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` forced to `1`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- The command is one `sh -c '...'` script so the whole sequence runs in a single root shell.
- The script must not contain `&&`: `SshCommandTask` splits commands on `&&`, prefixes each segment with sudo, and shell variables cannot persist across those segments.
- Script behavior:
  1. `PACKAGE_NAME=$(dpkg-deb -f /tmp/install_deb_package.deb Package) || exit 1` — read the real package name; fail if the artifact has no readable `Package` field.
  2. `apt-mark manual "$PACKAGE_NAME" || true` — best-effort manual mark before installation; failure is tolerated because a new package may not be in the apt index yet.
  3. `DEBIAN_FRONTEND=noninteractive dpkg -i --force-confold /tmp/install_deb_package.deb` — install or upgrade; `--force-confold` keeps existing configuration on conffile conflicts.
  4. Capture `$?`; on success, run `apt-mark manual "$PACKAGE_NAME" || true` again to guarantee the manual mark.
  5. `rm -f /tmp/install_deb_package.deb` — cleanup that cannot override the dpkg exit code.
  6. `exit "$INSTALL_RC"` — propagate the dpkg result.
- `dpkg -i` failures (for example missing dependencies or a dpkg lock) are fatal; the flow enters its errorDag.
- Does not stop `cosmos-update-engine`, does not remove `/var/lib/dpkg/lock*`, and does not reboot the robot.

---

## 50. CleanupDebPackageTask

### Overview

Deletes the transferred `.deb` file (`/tmp/install_deb_package.deb`) on the remote robot. Used as the errorDag cleanup step when transfer or installation fails.

### Input Parameters

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` forced to `1`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/install_deb_package.deb`.
- Uses `-f` (force) so a missing file is silently ignored.
- Idempotent and safe to run after the install script has already removed the file.

---

## 51. BackupCalibrationResultTask

### Overview

Downloads the calibration result archive `/tmp/formal_zone_backup.zip` (produced by the preceding `SshCommandTask` compress step) from the robot to the local machine via SFTP. Saves the file as `{localTargetDir}/{Alias}_formal_zone.zip` so that batch executions are easy to tell apart.

### Input Parameters

Inherits all from `SshFileDownloadTask`, and additionally reads:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotAlias` | `string \| undefined` | `undefined` | Robot alias used as the local file name prefix |

`buildParams` always overrides `remoteFilePath` to `/tmp/formal_zone_backup.zip` and sets `localFileName`:

- Alias is trimmed, `[\\/:*?"<>|\s]+` is replaced with `_`, and leading/trailing `_` are removed
- Empty alias falls back to `robotIp`; when both are empty the prefix is `robot`

### Output Parameters

Same as `SshFileDownloadTask` (`localFilePath` points to the alias-based file name).

### Notes

- Used by the `backup-calibration-result` DAG, whose first node compresses
  `/opt/cosmos/etc/calib/calibration_result/formal_zone` into `/tmp/formal_zone_backup.zip` via `SshCommandTask` with `sudo: true`
- The compress command is wrapped in `sh -c '...'` and separated with `;` because `SshCommandTask` splits sudo commands on `&&`
- `commandTimeout` of the compress node is raised to 60s to tolerate large calibration directories
- Mock counterpart: `MockBackupCalibrationResultTask` reuses `MockSshFileDownloadTask` execution and the same `buildParams` overrides

---

## 52. SetThresholdsTask

### Overview

Sets the four charging thresholds on a robot through the Syrius bootstrapper D-Bus charging service, then waits 5 seconds and reads the values back through `GetThresholds` to verify they were persisted. Runs over SSH without sudo. Backs the `set-thresholds` task type.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `threshold1` | `number \| numeric string` | (required) | Request-charging threshold; integer 0~100 |
| `threshold2` | `number \| numeric string` | (required) | Battery-too-low threshold; integer 0~100 |
| `threshold3` | `number \| numeric string` | (required) | Charging-sufficient threshold; integer 0~100 |
| `threshold4` | `number \| numeric string` | (required) | Fully-charged threshold; integer 0~100 |

Inherits all from `SshCommandTask`. `buildParams` forces `sudo = false`, `retryCount = 1`, and `commandTimeout` defaults to `20000` (explicit values are honored).

Ordering must be strictly increasing: `threshold2 < threshold1 < threshold3 < threshold4` (no two thresholds may be equal).

### Output Parameters

Same as `SshCommandTask`, plus:

| Parameter | Type | Description |
|-----------|------|-------------|
| `thresholds` | `{ threshold1, threshold2, threshold3, threshold4 }` | Values read back from `GetThresholds` |
| `verified` | `true` | Set only after the read-back matches the requested values |

### Notes

- Command (one SSH command, chained with `&&`):
  `dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.SetThresholds int32:<t1> int32:<t2> int32:<t3> int32:<t4> && sleep 5 && dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.GetThresholds`
- `sudo = false`, `retryCount = 1`, `commandTimeout` defaults to `20000` ms (covers the 5 s sleep plus two D-Bus round trips).
- Validation: every threshold must be an integer in 0~100 and the four values must be strictly increasing, satisfying `threshold2 < threshold1 < threshold3 < threshold4` (no two thresholds may be equal). Validation runs in `getSshCommand`/`onExec` before any SSH connection is opened, so invalid parameters fail fast without touching the robot.
- Read-back semantics: `onExec` runs the base `SshCommandTask` execution, then inspects stdout:
  - `boolean false` → throws "SetThresholds was rejected by the charging service."
  - missing `boolean true` → throws an acknowledgement-missing error
  - fewer than four `int32` values → throws a parse error
  - read-back values differing from the requested ones → throws a verification error naming the mismatched keys
  On success it returns `{ ...baseResult, thresholds: <readBack>, verified: true }`. Any throw marks the flow `FAILED`.
- Batch DAG: the `set-thresholds` task type fans out one flow per selected robot. Its single `setThresholds` node maps `robotIp`, `robotPort`, `threshold1`~`threshold4` from flow input and exposes `thresholds_set` as the expected result.
- Mock variant (`MockSetThresholdsTask`) validates the parameters, logs them, sleeps ~1 s, and returns success with the requested `thresholds` and `verified: true` so flows and E2E can run without a robot.

---

## 53. TransferCalibrationResultTask

### Overview

Uploads the calibration result package (selected artifact) to the target robot via SCP using the inherited `SshFileTransferTask`.

### Input Parameters

Inherits all from `SshFileTransferTask`:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP |
| `robotPort` | `number \| string` | `22` | SSH port |
| `artifactId` | `string` | (required) | Artifact ID of the calibration result package |

`buildParams` always sets `sudo = true` and overrides `remoteFilePath` to `/tmp/formal_zone_package.zip`.

`onExec` resolves the local artifact path through `context.artifactService.getArtifactPath(artifactId)` and passes it as `localFilePath` to the parent implementation. If `artifactId` or `artifactService` is absent, the original params are passed through unchanged.

### Output Parameters

Same as `SshFileTransferTask` (`done`, `success`, `bytesTransferred`, `localChecksum`, `remoteChecksum`, `integrityVerified`).

### Notes

- Mock counterpart: `MockTransferCalibrationResultTask` logs the artifact ID, sleeps ~3 s, and returns success.

---

## 54. DeployCalibrationResultTask

### Overview

Extracts the uploaded calibration result package and replaces the formal_zone calibration files on the robot.

### Input Parameters

Inherits all from `SshCommandTask`:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotIp` | `string` | (required) | Target robot IP |
| `robotPort` | `number \| string` | `22` | SSH port |

`buildParams` forces `sudo = true`, `retryCount = 1`, and `commandTimeout` defaults to `60000` (explicit values are honored).

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Command (single SSH command, chained with `&&`, run via `sudo`):
  1. Verify `/tmp/formal_zone_package.zip` exists
  2. Verify deploy target `/opt/cosmos/etc/calib/calibration_result/formal_zone` exists
  3. Remove stale `/tmp/formal_zone` and extract the package into `/tmp` (`unzip -o ... -d /tmp`)
  4. Verify `/tmp/formal_zone` was extracted
  5. Clear the target directory contents: `find /opt/cosmos/etc/calib/calibration_result/formal_zone -mindepth 1 -delete`
  6. Copy extracted files: `cp -a /tmp/formal_zone/. /opt/cosmos/etc/calib/calibration_result/formal_zone/`
  7. Restore ownership: `chown -R kalibr-data:kalibr-data /opt/cosmos/etc/calib/calibration_result/formal_zone`
  8. Remove temporary files: `rm -rf /tmp/formal_zone /tmp/formal_zone_package.zip`
- Each guard clause uses `|| { echo ... >&2; exit 1; }`, which stays inside a single `&&` segment so `SshCommandTask`'s sudo wrapping continues to work.
- Mock counterpart: `MockDeployCalibrationResultTask` logs, sleeps ~5 s, and returns success.

---

## 55. DeleteCalibrationResultTask

### Overview

Cleanup task used by the `deploy-calibration-result` error DAG to remove temporary files left on the robot.

### Input Parameters

Inherits all from `SshCommandTask` (`robotIp`, `robotPort`).

`buildParams` forces `sudo = true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Command: `rm -rf /tmp/formal_zone_package.zip /tmp/formal_zone`
- Mock counterpart: `MockDeleteCalibrationResultTask` logs, sleeps ~1 s, and returns success.

---

## 56. TransferVrsConfigTask

### Overview

Resolves the VRS config artifact storage path from the artifact service and uploads the zip to the robot's `/tmp` directory via SFTP. Used as the `transfer` step of the Update VRS Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/vrs_config_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferAlgorithmConfigTask`
- Mock variant (`MockTransferVrsConfigTask`) sleeps ~3 s and returns a successful transfer result without connecting to a robot

---

## 57. UpdateVrsConfigTask

### Overview

Extracts the uploaded VRS config zip into `/opt/cosmos/usr` so that the archive's top-level `vrs` folder is deployed to `/opt/cosmos/usr/vrs`, then fixes ownership per subdirectory to match the robot's original layout. Used as the `update_config` step of the Update VRS Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `60000` (1 min) | Override for config extraction + ownership fix |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` is forced to `1` because the command mutates remote state, so it must not be retried without rerunning transfer.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 4-step command joined by `&&`:
  1. `unzip -o /tmp/vrs_config_package.zip -d /opt/cosmos/usr` — the zip root contains the `vrs` folder, so the extraction root is the parent `/opt/cosmos/usr` directory; same-named files are overwritten
  2. `chown root:root /opt/cosmos/usr/vrs` — non-recursive; only the top-level `vrs` directory stays `root:root`
  3. `chown -R cosmos:cosmos /opt/cosmos/usr/vrs/behavior` — the VRS systemd unit runs with `User=cosmos`, so `behavior` and its XML files must remain readable by `cosmos`
  4. `chown -R root:root /opt/cosmos/usr/vrs/device` — `device` stays `root:root`
- **Must NOT** run `chown -R root:root /opt/cosmos/usr/vrs`: recursively changing `behavior` to `root:root` makes it unreadable for the `cosmos` service user (mode `750`), causing VRS to abort on startup (`BT::RuntimeError: Error parsing the XML ... active_safety_disable.xml`) and crash-loop.
- Does **not** restart the service itself; `RestartVrsServiceTask` handles `systemctl restart cosmos-vrs.service` in a separate DAG node with a longer timeout.
- Does **not** clear `/opt/cosmos/usr/vrs` first: files outside the zip's content set remain untouched
- Does **not** reboot the robot
- The temporary zip is removed by `DeleteVrsConfigTask` after a successful update (or by the errorDag on failure)
- Mock variant (`MockUpdateVrsConfigTask`) logs, sleeps ~5 s, and returns a successful SSH-style result without connecting to a robot

---

## 58. RestartVrsServiceTask

### Overview

Restarts `cosmos-vrs.service` on the robot and verifies the service is active afterwards. Used as the dedicated `restart_service` step of the Update VRS Config flow, between `update_config` and `delete_package`.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `180000` (3 min) | Override for service restart + liveness probe |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` is forced to `1` to avoid triggering repeated restarts of a stateful robot service.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command joined by `&&`:
  `systemctl restart cosmos-vrs.service && sleep 2 && systemctl is-active --quiet cosmos-vrs.service`
- The default `180000` ms timeout covers systemd's stop timeout (`TimeoutStopUSec=1min 30s`) when VRS does not exit gracefully, plus the subsequent start. With the previous `60000` ms shared timeout, `systemctl restart` was killed by the task timeout while systemd was still stopping the old VRS process.
- `systemctl is-active --quiet` verifies VRS is actually active after the restart; an inactive/crash-looping service fails the task instead of reporting success.
- Mock variant (`MockRestartVrsServiceTask`) logs, sleeps ~1 s, and returns a successful SSH-style result without connecting to a robot

---

## 59. DeleteVrsConfigTask

### Overview

Deletes the transferred VRS config zip (`/tmp/vrs_config_package.zip`) on the remote robot. Used as the success-flow cleanup step and the errorDag cleanup step of the Update VRS Config flow.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/vrs_config_package.zip`
- Uses `-f` (force) to silently ignore a missing file, keeping the cleanup idempotent
- Implementation mirrors `DeleteAlgorithmConfigTask`
- Mock variant (`MockDeleteVrsConfigTask`) sleeps ~1 s and returns success

---

## 60. TransferFlagfileConfigTask

### Overview

Resolves the flagfile config artifact storage path from the artifact service and uploads the zip to the robot's `/tmp` directory via SFTP. Used as the `transfer` step of the Update Flagfile Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `artifactId` | `string` | (optional) | Artifact ID to resolve and transfer |

Inherits all from `SshFileTransferTask`. `sudo` forced to `true`, `remoteFilePath` hardcoded.

### Context Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `artifactService` | `{ getArtifactPath(id): Promise<string> }` | Service to resolve artifact storage path |

### Output Parameters

Same as `SshFileTransferTask`.

### Notes

- Hardcoded remote path: `/tmp/flagfile_config_package.zip`
- Uses `artifactService.getArtifactPath(artifactId)` to resolve the local file path directly
- If `artifactId` or `artifactService` is absent, falls through to `super.onExec()` directly
- Implementation mirrors `TransferAlgorithmConfigTask`
- Mock variant (`MockTransferFlagfileConfigTask`) sleeps ~3 s and returns a successful transfer result without connecting to a robot

---

## 61. UpdateFlagfileConfigTask

### Overview

Extracts the uploaded flagfile config zip into `/opt/cosmos/etc/rdconf` so that the archive's top-level `destiny_box` folder is deployed to `/opt/cosmos/etc/rdconf/destiny_box`, then fixes directory ownership to `cosmos:cosmos`. Extraction is staged in `/tmp/flagfile_config_extract`, symlinks present in the source package are deleted from staging so they are ignored, and the remaining files and folders are copied with `cp -R` so existing symlinks under `destiny_box` are preserved and their targets are updated through the links, instead of being replaced by regular files. Used as the `update_config` step of the Update Flagfile Config flow.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `60000` (1 min) | Override for config extraction + ownership fix |

Inherits all from `SshCommandTask`. `sudo` forced to `true`, `retryCount` is forced to `1` because the command mutates remote state, so it must not be retried without rerunning transfer.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command joined by `&&`:
  1. `rm -rf /tmp/flagfile_config_extract && mkdir -p /tmp/flagfile_config_extract` — recreate a clean staging directory
  2. `unzip -o /tmp/flagfile_config_package.zip -d /tmp/flagfile_config_extract` — extract into staging first; extracting directly into `/opt/cosmos/etc/rdconf` would let `unzip -o` replace existing symlinks under `destiny_box` with regular files when the zip contains same-named regular entries
  3. `find /tmp/flagfile_config_extract -type l -delete` — remove any symlinks contained in the source package from staging so only regular files and folders are copied, and source symlinks are ignored
  4. `cp -R /tmp/flagfile_config_extract/. /opt/cosmos/etc/rdconf/` — copy the remaining files and folders into the config root; the zip root contains the `destiny_box` folder, and `cp -R` writes through existing destination symlinks so they remain symlinks while their target files are updated
  5. `rm -rf /tmp/flagfile_config_extract` — remove staging directory
  6. `chown -R cosmos:cosmos /opt/cosmos/etc/rdconf/destiny_box` — fix user and group ownership to `cosmos`
- Does **not** clear the target directory first: files outside the zip's content set remain untouched
- Does **not** include any `systemctl restart` / `reboot`: no service is restarted by this task
- The temporary zip is removed by `DeleteFlagfileConfigTask` after a successful update (or by the errorDag on failure)
- Mock variant (`MockUpdateFlagfileConfigTask`) logs, sleeps ~5 s, and returns a successful SSH-style result without connecting to a robot

---

## 62. DeleteFlagfileConfigTask

### Overview

Deletes the transferred flagfile config zip (`/tmp/flagfile_config_package.zip`) on the remote robot. Used as the success-flow cleanup step and the errorDag cleanup step of the Update Flagfile Config flow.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /tmp/flagfile_config_package.zip`
- Uses `-f` (force) to silently ignore a missing file, keeping the cleanup idempotent
- Implementation mirrors `DeleteAlgorithmConfigTask`
- Mock variant (`MockDeleteFlagfileConfigTask`) logs, sleeps ~1 s, and returns a successful SSH-style result without connecting to a robot

---

## 63. RobotLogDownloadTask

### Overview

Downloads the robot log archive `/mnt/sdcard/log.zip` (produced on the robot by `/mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip` in the preceding `DataCollectionTask` collect step) from the robot to the local machine via SFTP. Saves the file as `{localTargetDir}/{Alias}_log.zip` so that batch executions are easy to tell apart.

### Input Parameters

Inherits all from `SshFileDownloadTask`, and additionally reads:

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `robotAlias` | `string \| undefined` | `undefined` | Robot alias used as the local file name prefix |

`buildParams` always overrides `remoteFilePath` to `/mnt/sdcard/log.zip` and sets `localFileName`:

- Alias is trimmed, `[\\/:*?"<>|\s]+` is replaced with `_`, and leading/trailing `_` are removed
- Empty alias falls back to `robotIp`; when both are empty the prefix is `robot`
- Local helper `buildRobotLogFileName(alias, robotIp)` in `robotLogDownloadTask.ts` builds `{prefix}_log.zip` using the same alias sanitize rule as `BackupCalibrationResultTask`

### Output Parameters

Same as `SshFileDownloadTask` (`localFilePath` points to the alias-based file name).

### Notes

- Used by the `collect-logs-with-data-collection` DAG, whose first node is `DataCollectionTask`
- Mock counterpart: `MockRobotLogDownloadTask` reuses `MockSshFileDownloadTask` execution and the same `buildParams` overrides

---

## 64. DeleteRobotLogTask

### Overview

Deletes the robot log archive `/mnt/sdcard/log.zip` on the remote robot. Used as the final cleanup step of the "Collect Logs with data_collection" flow, executed only after the download node succeeds.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `sudo` forced to `true` and `retryCount` forced to `1`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command: `rm -f /mnt/sdcard/log.zip`
- Uses `-f` (force) to silently ignore a missing file, keeping the cleanup idempotent
- Implementation mirrors `DeleteCalibrationResultTask`
- Mock variant (`MockDeleteRobotLogTask`) logs, sleeps ~1 s, and returns a successful SSH-style result without connecting to a robot

---

## 65. DataCollectionTask

### Overview

Runs the robot built-in log collection script `/mnt/cosmos/boot/bin/data_collection.sh` on the remote robot to produce `/mnt/sdcard/log.zip`. Used as the first (collect) step of the "Collect Logs with data_collection" flow.

### Input Parameters

Inherits all from `SshCommandTask`. No additional parameters. `buildParams` forces `sudo = true`, `retryCount = 1`, and `commandTimeout = 1800000` (30 minutes; caller-provided values are overridden).

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded command (`DATA_COLLECTION_COMMAND`): `sh -c 'rm -f /mnt/sdcard/log.zip; /mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip'`
- Removes any stale `/mnt/sdcard/log.zip` first so the script creates a fresh archive instead of appending to an old one
- Wrapped in `sh -c '...'` with `;` separators because `SshCommandTask`'s sudo wrapping splits on `&&`
- `retryCount` is forced to `1` because the script is long-running and writes remote state
- Mock variant (`MockDataCollectionTask`) logs, sleeps ~2 s, and returns a successful SSH-style result without connecting to a robot

---

## 66. ConfigureRobotNetworkTask

### Overview

Configures a Linux robot to connect to a specified Wi-Fi SSID through NetworkManager (`nmcli`) and reads back the newly assigned IPv4 address. Runs over the existing SSH connection (typically wired, so the session survives the Wi-Fi switch). Backs the `configure-robot-network` task type.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `securityType` | `string` | (required) | One of `wpa-psk`, `wpa3-sae`, `wpa-eap`, `open` |
| `ssid` | `string` | (required) | Target SSID (non-empty) |
| `username` | `string` | conditional | Required only for `wpa-eap` |
| `password` | `string` | conditional | Required for `wpa-psk`, `wpa3-sae`, `wpa-eap`; ignored for `open` |

Inherits all from `SshCommandTask`. `buildParams` forces `sudo = true`, `retryCount = 1`, and `commandTimeout` defaults to `120000` ms (explicit values are honored).

### Output Parameters

Same as `SshCommandTask`, plus:

| Parameter | Type | Description |
|-----------|------|-------------|
| `wifiIp` | `string` | Newly assigned IPv4 address on the Wi-Fi interface |
| `wifiInterface` | `string` | Detected Wi-Fi interface name (e.g. `wlan0`) |
| `ssid` | `string` | SSID that was configured |
| `securityType` | `string` | Security type that was used |

### Notes

- Constants: `WIFI_CONNECTION_NAME = "robotops-wifi"`, `WIFI_CONNECT_WAIT_SECONDS = 60`, `WIFI_IP_POLL_ATTEMPTS = 15`, `WIFI_COMMAND_TIMEOUT_MS = 120000`, result markers `ROBOTOPS_WIFI_IFACE=` / `ROBOTOPS_WIFI_IP=`.
- Validation runs in `parseRobotNetworkConfig` before any SSH connection is attempted. Invalid security types, empty SSID, missing password for `wpa-psk`/`wpa3-sae`, or missing username/password for `wpa-eap` throw immediately; `open` requires only `ssid`.
- Command assembly: `buildConfigureNetworkScript(config)` generates a POSIX shell script with every user value shell-quoted; the script is base64-encoded and wrapped as `sh -c 'echo <base64> | base64 -d | sh'`, which contains no `&&`, no plaintext credentials, and no shell metacharacters. `SshCommandTask`'s sudo wrapper executes this single command as root.
- Script behaviour:
  1. Find the first `wifi` device via `nmcli -t -f DEVICE,TYPE device`.
  2. Enable Wi-Fi radio, trigger a fresh scan (`nmcli device wifi rescan ifname <iface>`, ignoring rescan throttling errors and waiting 2 seconds), then delete any previous `robotops-wifi` connection profile.
  3. Create the profile (`nmcli connection add type wifi con-name robotops-wifi ifname <iface> ssid <ssid>`) and apply security settings:
     - `wpa-psk`: `wifi-sec.key-mgmt wpa-psk` + `wifi-sec.psk`
     - `wpa3-sae`: `wifi-sec.key-mgmt sae` + `wifi-sec.psk`
     - `wpa-eap`: `wifi-sec.key-mgmt wpa-eap` + `802-1x.eap peap` + `802-1x.identity` + `802-1x.password` + `802-1x.phase2-auth mschapv2`
     - `open`: no security properties
  4. Connect with `nmcli -w 60 connection up robotops-wifi`.
  5. Verify the active connection is `robotops-wifi` and its SSID (`802-11-wireless.ssid` of the active connection, unescaped from nmcli terse output) exactly matches the task `ssid`; exit non-zero on mismatch.
  6. Poll the interface for a global IPv4 address (`ip -4 -o addr show dev <iface> scope global`, falling back to `nmcli -g IP4.ADDRESS`) up to 15 seconds; print markers or exit non-zero.
- `onExec` calls the base `SshCommandTask` execution, then `parseConfigureNetworkOutput(stdout)` extracts `wifiInterface` and validates `wifiIp` as IPv4; missing/invalid output throws. Secrets are never included in the returned result or logs.
- SSH command logging: `SshCommandTask` calls the overridable hook `sanitizeCommandForLog(command)` before logging failed commands; `ConfigureRobotNetworkTask` overrides it to return a redacted placeholder so even the base64 payload is not written to logs.
- Batch DAG: the `configure-robot-network` task type fans out one flow per selected robot. Its single `configureNetwork` node maps `robotIp`, `robotPort`, `securityType`, `ssid`, `username`, `password` from flow input and exposes `network_configured` and `wifi_ip`.
- Mock variant (`MockConfigureRobotNetworkTask`) validates parameters, logs only non-sensitive fields, sleeps ~1 s, and returns `wifiIp: "192.168.1.50"`, `wifiInterface: "wlan0"`, plus the echoed `ssid`/`securityType`.

---

## 67. UpgradeMovebaseAeFixTask

### Overview

Specialized Movebase upgrade task for robots whose `cosmos-applet-engine` (AE) version mismatches the installed Movebase metadata. Before running the offline installer, it clears the stale AE manual/hold marker and removes the old `update-bionic` + `movebase.meta` chain so `apt` is no longer in a broken dependency state, then executes the bundled `install_offline.sh`.

### Input Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `commandTimeout` | `number` | `900000` (15 min) | Override for long-running offline installation |

Inherits all from `SshCommandTask`. `sudo` forced to `true`.

### Output Parameters

Same as `SshCommandTask`.

### Notes

- Hardcoded 4-step command:
  1. `rm -rf /mnt/sdcard/offlineota/alpha2_movebase_offline_package-*` — remove the previously extracted package
  2. `unzip -o /mnt/sdcard/offlineota/alpha2_movebase_offline_package.zip -d /mnt/sdcard/offlineota` — extract the package
  3. `sh -c 'apt-mark unhold cosmos-applet-engine || true; apt-mark auto cosmos-applet-engine || true; apt-get remove -y update-bionic movebase.meta || true'` — AE-fix pre-clean commands
  4. `/mnt/sdcard/offlineota/alpha2_movebase_offline_package-*/install_offline.sh` — run the bundled installer
- The AE pre-clean steps are grouped in a single `sh -c` segment with no `&&`, because `SshCommandTask` splits the raw command on `&&` and prefixes each segment with `sudo`.
- `apt-mark auto cosmos-applet-engine` allows the installer's `apt autoremove` to remove the mismatched AE version; `apt-get remove -y update-bionic movebase.meta` removes both old meta packages together so apt can clear the broken dependency without requiring a valid `movebase.meta` dependency chain.
- Each pre-clean command ends with `|| true` so missing packages/hold markers do not abort the cleanup; failures in the subsequent extract/install steps still fail the task through the `&&` chain.
- The 15-minute timeout mirrors `UpgradeMovebaseTask`; cleanup after a successful upgrade is handled by `DeleteMovebaseTask` in the shared `UPGRADE_MOVEBASE_ERROR_DAG`/cleanup node.
- `MockUpgradeMovebaseAeFixTask` sleeps ~5 s and returns simulated success (`done`, `success`, `exitCode: 0`).
