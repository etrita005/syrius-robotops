# Configure Robot Network（配置机器人网络）— Test Case Design Document

## 1. Overview

This document defines test cases for the "Configure Robot Network" task type (`configure-robot-network`), covering:

- Backend unit tests for `ConfigureRobotNetworkTask`, `MockConfigureRobotNetworkTask`, script generation, parameter validation, output parsing, and the `configure-robot-network` flow DAG (`TC-CRN-001` ~ `TC-CRN-006`).
- Frontend unit tests for the task registry metadata and Create Task Params-step conditional rendering (`TC-UNIT-FE-CRN-001` ~ `TC-UNIT-FE-CRN-003`).
- E2E tests for conditional username/password visibility, validation, password masking, batch fan-out, and new-IP display (`TC-E2E-CRN-001` ~ `TC-E2E-CRN-002`).

The task is created through the generic Create Task flow with `robotSelection.mode = "multiple"`. It fans out one flow per selected robot; each flow runs a single `ConfigureRobotNetworkTask` node that configures Wi-Fi through `nmcli` over SSH and reads back the new IPv4 address.

---

## 2. Backend Unit Tests

Test execution command: `npm --workspace backend run test` (from `src/`)

### TC-CRN-001: Script generation supports all four SSID security types

**Precondition**: None

**Test Steps**:
1. Build the shell script for `securityType = "wpa-psk"`, `"wpa3-sae"`, `"wpa-eap"`, and `"open"`.
2. Inspect the generated script content.

**Expected Result**:
- `wpa-psk` script contains `wifi-sec.key-mgmt wpa-psk` and `wifi-sec.psk` and does not contain `802-1x.`.
- `wpa3-sae` script contains `wifi-sec.key-mgmt sae`.
- `wpa-eap` script contains `wifi-sec.key-mgmt wpa-eap`, `802-1x.eap peap`, `802-1x.identity`, `802-1x.password`, and `802-1x.phase2-auth mschapv2`.
- `open` script contains no `wifi-sec.` or `802-1x.` properties.
- All scripts detect the Wi-Fi interface via `nmcli`, enable the radio, rescan Wi-Fi (`nmcli device wifi rescan ifname "$IFACE"` followed by `sleep 2`) before creating the profile, delete old `robotops-wifi`, create the profile with the SSID, run `nmcli -w 60 connection up robotops-wifi`, verify the active connection is `robotops-wifi` and its `802-11-wireless.ssid` matches the task SSID (failing before IP lookup on mismatch), poll IPv4, and print `ROBOTOPS_WIFI_IFACE=` / `ROBOTOPS_WIFI_IP=`.
- Values containing single quotes, `$()`, `&&`, and spaces are safely shell-quoted.

### TC-CRN-002: Invalid parameters are rejected before connecting

**Precondition**: None

**Test Steps**:
1. Call `getSshCommand` with missing `ssid`.
2. Call `getSshCommand` with an unsupported `securityType`.
3. Call `getSshCommand` with `securityType = "wpa-psk"` and missing password.
4. Call `getSshCommand` with `securityType = "wpa3-sae"` and missing password.
5. Call `getSshCommand` with `securityType = "wpa-eap"` and missing username.
6. Call `getSshCommand` with `securityType = "wpa-eap"` and missing password.
7. Call `getSshCommand` with `securityType = "open"` and no username/password.

**Expected Result**:
- Cases 1–6 throw a descriptive validation error before any SSH connection is attempted.
- Case 7 succeeds and generates an open-network script.

### TC-CRN-003: Command transport, sudo wrapping, timeout, and log redaction

**Precondition**: None

**Test Steps**:
1. Call `buildParams` with valid PSK parameters and inspect the resulting `sshCommand`.
2. Call `buildParams` with an explicit `commandTimeout`.
3. Call the overridable `sanitizeCommandForLog` hook with the generated command.

**Expected Result**:
- `sudo` is `true`, `retryCount` is `1`, `commandTimeout` defaults to `120000` and honors an explicit value.
- `sshCommand` runs a single `sudo -S -p '' sh -c 'echo <base64> | base64 -d | sh'` command.
- `sshCommand` contains neither the plaintext password nor any `&&` inside the script wrapper.
- Decoding the base64 payload reproduces the generated shell script.
- `sanitizeCommandForLog` returns a placeholder that contains neither the base64 payload nor credentials.

### TC-CRN-004: Command output parsing

**Precondition**: None

**Test Steps**:
1. Parse output containing `ROBOTOPS_WIFI_IFACE=wlan0` and `ROBOTOPS_WIFI_IP=192.168.50.23`.
2. Parse output missing the IP marker.
3. Parse output with an invalid IP value.

**Expected Result**:
- Step 1 returns `{ wifiInterface: "wlan0", wifiIp: "192.168.50.23" }`.
- Steps 2 and 3 throw parse errors.

### TC-CRN-005: `MockConfigureRobotNetworkTask` returns the new IP

**Precondition**: None

**Test Steps**:
1. Create a `MockConfigureRobotNetworkTask` instance.
2. Call `exec(validParams, { flowId: "test-robot-network" })`.
3. Call `exec` with PSK parameters missing password.

**Expected Result**:
- Step 2 returns `done: true`, `success: true`, `wifiIp: "192.168.1.50"`, `wifiInterface: "wlan0"`, plus the requested `ssid` and `securityType`.
- Step 3 rejects with a validation error.

### TC-CRN-006: `configure-robot-network` DAG completes through the flow engine

**Precondition**: `ResolverRegistry` with `MockConfigureRobotNetworkTask` registered under `ConfigureRobotNetworkTask`

**Test Steps**:
1. Create an `internal` flow with the single-node `configureNetwork` DAG and input `{ robotIp, robotPort, securityType, ssid, username, password }`.
2. Wait for completion.
3. Inspect flow results and `taskResults.configureNetwork`.

**Expected Result**:
- Flow state is `COMPLETED` and `taskStates.configureNetwork` is `COMPLETED`.
- `taskResults.configureNetwork.wifiIp` equals `192.168.1.50`.
- `results.wifi_ip` equals `192.168.1.50`.

---

## 3. Frontend Unit Tests

Test execution command: `npm --workspace frontend run test` (from `src/`)

### TC-UNIT-FE-CRN-001: Task registry registers Configure Robot Network

**Precondition**: None

**Test Steps**:
1. Look up `configure-robot-network` in `TASK_REGISTRY.taskTypes`.

**Expected Result**:
- `name` is `"Configure Robot Network"`, `robotSelection.mode` is `"multiple"`, `manualDeviceIdInput` is not enabled.
- `expectedResults` is `["network_configured", "wifi_ip"]`.
- `securityType` options use label/value pairs for the four supported types; `ssid` is required; `username` is visible only for `wpa-eap`; `password` is a `password` param visible for `wpa-psk`, `wpa3-sae`, `wpa-eap`.
- DAG `configureNetwork` maps all six params to `ConfigureRobotNetworkTask`, exposes `network_configured` and `wifi_ip`, and has no error DAG.

### TC-UNIT-FE-CRN-002: Create Task modal adjusts username/password visibility by security type

**Precondition**: Rendered `CreateTaskModal` on the Params step with the Configure Robot Network task selected

**Test Steps**:
1. Observe the initial Params step before choosing a security type.
2. Choose `wpa-psk`.
3. Change to `wpa3-sae`.
4. Change to `wpa-eap`.
5. Change to `open`.

**Expected Result**:
- Initially only `securityType` and `ssid` are rendered; username and password are absent.
- `wpa-psk` and `wpa3-sae`: password is rendered as a masked input (`type="password"`), username is absent.
- `wpa-eap`: both username and password are rendered and required.
- `open`: neither username nor password is rendered; only `ssid` is required.
- Switching `securityType` clears its dependent `username`/`password` fields (hidden fields stay empty).

### TC-UNIT-FE-CRN-003: Result extraction displays a copyable IPv4 address

**Precondition**: None

**Test Steps**:
1. Call `extractWifiIpResult` with a task whose `taskResults.configureNetwork.wifiIp` is `"192.168.1.50"`.
2. Call it with a task whose `results` contain `"10.0.0.8"`.
3. Call it with a task that has no `wifiIp` field or a non-IPv4 value.

**Expected Result**:
- Steps 1 and 2 return the respective IP strings.
- Step 3 returns `null`.
- `isCopyable("192.168.1.50")` is `true`.

---

## 4. E2E Test Cases

Test execution command: `npm run test:e2e` (from `src/`)

### TC-E2E-CRN-001: Configure Robot Network conditionally renders credentials and validates them

**Precondition**:
- Test solution "Robot Network Task Solution" created with 2 robots via API
- Tasks tab open

**Test Steps**:
1. Open the Create Task modal and select "Configure Robot Network".
2. Select both robots and advance to the Params step.
3. Verify initial fields.
4. Select `Open (No encryption)`, fill SSID only, and observe "Next".
5. Change to `WPA/WPA2-Personal (PSK)`, fill SSID and password, then advance to Confirm.
6. Change to `WPA/WPA2-Enterprise (PEAP)` and verify username/password become visible and required.

**Expected Result**:
- Step 1 shows "Configure Robot Network" with "Multiple robots" selection mode (the multi-robot task-type count is 27).
- Initially only Security Type and SSID are visible (username/password absent).
- Open: Next is enabled after filling SSID; username/password remain absent.
- PSK: only password appears (masked `type="password"`); Next stays disabled until SSID and password are filled.
- Confirm step shows password as `••••••••`, never the plaintext.
- PEAP: username and password both appear; Next is disabled until SSID, username, and password are filled.

### TC-E2E-CRN-002: Configure Robot Network creates one flow per robot and displays the new IP

**Precondition**:
- Test solution "Robot Network Task Solution" with 2 robots
- Tasks tab open

**Test Steps**:
1. Open the Create Task modal, select "Configure Robot Network", select all 2 robots.
2. Select `WPA/WPA2-Personal (PSK)`, enter SSID and password, confirm and click "Create".
3. Wait for the task rows to reach a terminal state.

**Expected Result**:
- Two task rows titled "Configure Robot Network" are created (one flow per robot).
- Each row shows "Success" and displays the new IP `192.168.1.50` as a copyable blue underlined link in the Result column.
- Opening task details shows `wifiIp` with a Copy button.

---

## 5. Real-Robot Verification

Physical-robot verification requires a Linux robot with NetworkManager (`nmcli`) and an SSH session over a separate wired link so the session survives the Wi-Fi switch. This document covers the mock/unit/E2E test suite; a real-robot checklist is:

1. Ensure the robot is reachable over Ethernet/SSH and `nmcli` is installed.
2. Run the task for each supported security type against a test AP.
3. Confirm `nmcli connection show robotops-wifi` exists, the active Wi-Fi connection on the interface uses the task SSID, the robot obtains a new IPv4 address, and the task Result column shows the same IP.
4. Optionally simulate an SSID mismatch and confirm the task fails with an SSID mismatch error instead of returning an IP.

---

## 6. Test Data

| Data Item | Value | Description |
|-----------|-------|-------------|
| Task type | `configure-robot-network` | Task Registry type |
| Task name | `Configure Robot Network` | Display name (Chinese: 配置机器人网络) |
| Expected results | `network_configured`, `wifi_ip` | DAG expected result variables |
| Security types | `wpa-psk`, `wpa3-sae`, `wpa-eap`, `open` | Supported values |
| Mock SSID | `RobotOpsTestWiFi` | SSID used in unit/E2E tests |
| Mock password | `TestPassw0rd!` | Password used in unit/E2E tests (masked in UI) |
| Mock new IP | `192.168.1.50` | IP returned by mock task |
| Mock interface | `wlan0` | Interface reported by mock task |
| Connection name | `robotops-wifi` | NetworkManager profile name |
| Default command timeout | `120000` ms | Covers `nmcli` activation wait and IP polling |
| Request path | `POST /api/flows` | One flow per selected robot |

---

## 7. Test Coverage

| Module | Coverage Target |
|--------|----------------|
| `ConfigureRobotNetworkTask` | Parameter validation, script generation for four security types, shell quoting, sudo/retry/timeout transport, base64 command, log redaction, output parsing |
| `MockConfigureRobotNetworkTask` | Parameter validation and result structure (`wifiIp`, `wifiInterface`, `ssid`, `securityType`) |
| `configure-robot-network` DAG | Flow completion, expected results, taskResults extraction |
| Task registry (frontend) | Task metadata, param descriptors, conditional visibility, DAG wiring |
| Create Task modal | Conditional username/password visibility, password masking, required validation, submit payload |
| Tasks list/detail | Copyable new-IP display in Result column and task details |
| Batch fan-out / E2E | One flow per selected robot, Success rows, IP display |
