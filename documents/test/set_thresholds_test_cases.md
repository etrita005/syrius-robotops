# Set Charging Thresholds — Test Case Design Document

## 1. Overview

This document defines test cases for the charging-threshold task type (`set-thresholds` / `Set Charging Thresholds`), covering:

- Backend unit tests for `SetThresholdsTask`, `MockSetThresholdsTask`, and the `set-thresholds` flow DAG (`TC-STH-001` ~ `TC-STH-006`).
- Frontend E2E tests for the Create Task Params-step validation and batch fan-out (`TC-E2E-STH-001` ~ `TC-E2E-STH-002`).
- A real-robot verification record against a physical robot.

The task type is created through the generic Create Task flow with `robotSelection.mode = "multiple"` and four required number params. It fans out one flow per selected robot; each flow runs a single `SetThresholdsTask` node that writes the thresholds over D-Bus, sleeps 5 s, and reads them back to verify.

---

## 2. Backend Unit Tests

Test execution command: `npm --workspace backend run test` (from `src/`)

### TC-STH-001: Command calls SetThresholds, sleeps, then GetThresholds

**Precondition**: None

**Test Steps**:
1. Create a `TestableSetThresholdsTask` instance
2. Call `getSshCommand({ threshold1: "24", threshold2: "15", threshold3: "80", threshold4: "98" })`

**Expected Result**:
- Command equals
  `dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.SetThresholds int32:24 int32:15 int32:80 int32:98 && sleep 5 && dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.chargingservice.GetThresholds`
- The order is Set → `sleep 5` → Get

### TC-STH-002: `buildParams` disables sudo, retries once, and extends the timeout

**Precondition**: None

**Test Steps**:
1. Call `buildParams` with valid robot and threshold params
2. Call `buildParams` again with an explicit `commandTimeout: 30000`

**Expected Result**:
- `sudo` is `false`
- `retryCount` is `1`
- `commandTimeout` defaults to `20000` and honors an explicit value
- `sshCommand` does not contain `sudo -S`

### TC-STH-003: Invalid thresholds are rejected before connecting

**Precondition**: None

**Test Steps**:
1. Call `getSshCommand` with `threshold1` missing
2. Call `getSshCommand` with `threshold1 = "24.5"`
3. Call `getSshCommand` with `threshold4 = "101"`
4. Call `getSshCommand` with `threshold2 = "30"` (greater than `threshold1 = 24`)
5. Call `getSshCommand` with `threshold2 = "24"` (equal to `threshold1 = 24`)
6. Call `getSshCommand` with `threshold3 = "98"` (equal to `threshold4 = 98`)

**Expected Result**:
- Case 1 throws an error mentioning `threshold1`
- Case 2 throws an integer error
- Case 3 throws a `between 0 and 100` error
- Case 4 throws an ordering error mentioning `threshold2 < threshold1`
- Case 5 throws an ordering error mentioning `threshold2 < threshold1` (equal values are not allowed)
- Case 6 throws an ordering error mentioning `threshold3 < threshold4` (equal values are not allowed)
- No SSH connection is attempted in any case

### TC-STH-004: GetThresholds output is parsed and verified against the requested values

**Precondition**: None

**Test Steps**:
1. Parse stdout containing `boolean true` and `array [ int32 24, int32 15, int32 80, int32 98 ]`
2. Call `verifyThresholds` with the matching expected values
3. Call `verifyThresholds` with a mismatched `threshold4`
4. Call `parseThresholdsOutput` on output containing only one `int32`

**Expected Result**:
- Step 1 parses `{ threshold1: 24, threshold2: 15, threshold3: 80, threshold4: 98 }`
- Step 2 passes without throwing
- Step 3 throws `verification failed for threshold4`
- Step 4 throws `expected 4 int32 values`

### TC-STH-005: `MockSetThresholdsTask` returns the requested thresholds

**Precondition**: None

**Test Steps**:
1. Create a `MockSetThresholdsTask` instance
2. Call `exec(validParams, { flowId: "test-thresholds" })`

**Expected Result**:
- `done` is `true`, `success` is `true`, `verified` is `true`
- `thresholds` equals the requested `{ threshold1: 24, threshold2: 15, threshold3: 80, threshold4: 98 }`

### TC-STH-006: `set-thresholds` DAG completes through the flow engine

**Precondition**: `ResolverRegistry` with `MockSetThresholdsTask` registered under `SetThresholdsTask`

**Test Steps**:
1. Create an `internal` flow with the single-node `setThresholds` DAG and input `{ robotIp, robotPort, threshold1~4 }`
2. Wait for completion

**Expected Result**:
- Flow state is `COMPLETED`
- `taskStates.setThresholds` is `COMPLETED`

---

## 3. E2E Test Cases

Test execution command: `npm run test:e2e` (from `src/`)

### TC-E2E-STH-001: Set Charging Thresholds validates the four thresholds

**Precondition**:
- Test solution "Threshold Task Solution" created with 2 robots via API
- Tasks tab open

**Test Steps**:
1. Open the Create Task modal and select "Set Charging Thresholds"
2. Select both robots and advance to the Params step
3. Enter `T1=24, T2=30, T3=80, T4=98` (order violation)
4. Enter `T2=24` (equal to `T1`, equality violation)
5. Enter `T2=15, T4=101` (out of range)
6. Enter valid values `24 / 15 / 80 / 98`

**Expected Result**:
- Step 1 shows "Set Charging Thresholds" with "Multiple robots" selection mode (the multi-robot task-type count is 22)
- Step 3 renders `#param-threshold1` ~ `#param-threshold4`
- Order violation shows `threshold-validation-error` containing `T2 < T1 < T3 < T4` and disables "Next"
- Equal values show the error containing `no equal values` and keep "Next" disabled
- Out-of-range shows the error containing `between 0 and 100` and keeps "Next" disabled
- Valid values clear the error and enable "Next"

### TC-E2E-STH-002: Set Charging Thresholds creates one flow per selected robot

**Precondition**:
- Test solution "Threshold Task Solution" with 2 robots
- Tasks tab open

**Test Steps**:
1. Open the Create Task modal, select "Set Charging Thresholds", select all 2 robots
2. Enter valid thresholds `24 / 15 / 80 / 98` and confirm
3. Click "Create"
4. Wait for the task rows to reach a terminal state

**Expected Result**:
- Two task rows titled "Set Charging Thresholds" are created (one flow per robot)
- A "Success" status is shown for the task rows

---

## 4. Real-Robot Verification

Verified on a physical robot at `10.10.21.167`:

1. Read the current thresholds with `GetThresholds`: `20 / 15 / 80 / 98`.
2. Temporarily changed `threshold3` to `81` through `SetThresholds`; `GetThresholds` read back `81`.
3. Restored `threshold3` to `80`.
4. Ran the exact command issued by `SetThresholdsTask` (Set → `sleep 5` → Get). Output contained `boolean true` for `SetThresholds` and the read-back `array [ int32 20, int32 15, int32 80, int32 98 ]`, matching the expected values.

---

## 5. Test Data

| Data Item | Value | Description |
|-----------|-------|-------------|
| Test robot IP | `192.168.1.10` | Virtual address for E2E tests |
| Test robot IP 2 | `192.168.1.11` | Second robot for multi-robot tests |
| D-Bus destination | `com.syriusrobotics.bootstrapper` | Bootstrapper service name |
| D-Bus object path | `/com/syriusrobotics/bootstrapper` | Bootstrapper object path |
| Charging interface | `com.syriusrobotics.bootstrapper.chargingservice` | Interface owning Set/GetThresholds |
| Set method | `...chargingservice.SetThresholds` | Writes four `int32` thresholds |
| Get method | `...chargingservice.GetThresholds` | Reads four `int32` thresholds back |
| Verify delay | `5` s | Sleep between Set and Get |
| Default command timeout | `20000` ms | `SetThresholdsTask` command timeout |
| Mock delay | `1000` ms | `MockSetThresholdsTask` simulation time |
| Valid thresholds | `24 / 15 / 80 / 98` | T1 / T2 / T3 / T4 used in tests |
| Physical robot | `10.10.21.167` | Real-robot verification target (20/15/80/98) |
| Task type | `set-thresholds` | Task Registry type |
| Expected result | `thresholds_set` | DAG expected result variable |
| Request path | `POST /api/flows` | One flow per selected robot |

---

## 6. Test Coverage

| Module | Coverage Target |
|--------|----------------|
| `SetThresholdsTask` | `getSshCommand()` command assembly, `buildParams()` (sudo false / retry 1 / timeout 20000), threshold validation (integer, 0~100, ordering), read-back parsing and verification, failure semantics |
| `MockSetThresholdsTask` | Return value structure (`thresholds`, `verified`) |
| `set-thresholds` DAG | Flow completion and task state |
| Create Task modal (Params step) | Four number inputs, required/range/order validation, error text, Next disabled/enabled |
| Batch fan-out | One flow per selected robot, task rows reach Success |
| Real robot | Set → sleep 5 → Get round trip and read-back consistency |
