# RobotOps Studio

Robot Commissioning & Operations Studio — a field robot management and upgrade tool designed for FAE (Field Application Engineers).

## Project Overview

RobotOps Studio provides a unified interface for managing multiple robots in the field through Wi-Fi connectivity. It supports solution lifecycle management, artifact (firmware, map, config) management with deduplication and reference counting, and cross-solution resource sharing.

### Core Modules

| Module | Description |
|--------|-------------|
| **Solution Management** | Top-level organizational unit. All sub-resources (robots, upgrades, maps, configs, diagnostics, logs) belong to a solution. CRUD, clone, export/import (ZIP), active solution context, recent solutions. Robots support CSV template import and full-list CSV export with available basic info and L4T/Movebase/GGR versions. |
| **Artifact Management** | Global shared resource store for immutable large files (firmware, maps, etc.). Upload with SHA-256 deduplication, reference counting, artifact selector for cross-module use. |
| **Task Flow Engine** | DAG-based task execution engine (powered by `flowed`). Create, pause, resume, stop task flows. Built-in resolvers: SshCommandTask, GetRobotBasicInfoTask, GetBlackboxDeviceInfoTask (blackbox device id resolution, supports manual device ids without SSH), CollectBlackboxLogTask (MQTT-based blackbox log collection). SSE real-time status updates. Persistence and crash recovery for user flows. |
| **Robot Visualization** | Read-only visualization WebSocket for maps, pose, paths, lasers, sensors, markers and images. Inspector supports live commissioning and simulated navigation on the same map. |
| **Robot Mapping** | Prepare and collect on Alpha2, inspect aligned SLAM layers, measure distances, verify a saved PNG and download the sketch ZIP. [Workflow and prerequisites](#robot-mapping) |

### Architecture

```
┌──────────────┐       ┌──────────────────────────┐
│   Frontend   │       │         Backend           │
│  React+Vite  │ REST  │  Hono/Node + ObjectStore  │
│  Carbon UI   │──────▶│  TypeScript (single proc) │
└──────────────┘       └──────────────────────────┘
   Port 5173                   Port 30001
```

The backend calls the Object Store layer directly in-process — no intermediate HTTP server or port allocation. All persistence uses the file-system based store module.

### Directory Structure

```
syrius-robotops/
├── src/
│   ├── backend/              # Node.js API service (Hono)
│   │   └── src/
│   │       ├── index.ts          # Server entry
│   │       ├── test.ts           # Integration test runner
│   │       ├── objectStore/      # File-system object store (in-process, no HTTP)
│   │       │   └── store.ts          # Core store logic (fs-based CRUD)
│   │       ├── routes/           # REST API route handlers
│   │       ├── services/         # Business logic (SolutionService, ArtifactService, etc.)
│   │       ├── types/            # TypeScript type definitions
│   │       └── errors/           # Custom error classes
│   ├── frontend/             # React application (Vite + Carbon Design)
│   │   └── src/
│   │       ├── main.tsx, App.tsx  # App entry & root component
│   │       ├── api/               # Backend API client layer
│   │       ├── state/             # Client-side state (ActiveSolutionManager, RecentSolutionsManager)
│   │       ├── hooks/             # React hooks (useActiveSolution, useSolutions, etc.)
│   │       ├── types/             # TypeScript type definitions
│   │       └── components/        # UI components (solution/, artifact/, common/)
│   └── e2e-test/              # Playwright end-to-end tests (mock backend + browser automation)
├── playground/                    # Standalone test/demo projects (not a dependency)
│   ├── object_store/              # Independent Object Store demo
│   └── task_flow/
├── documents/
│   ├── requirements/              # Requirements specifications
│   ├── design/                    # Software design documents
│   ├── ui-ux/                     # UI/UX mockups
│   └── test/                      # Test case documents
├── CLAUDE.md                      # Project conventions & rules
└── README.md
```

## Prerequisites

- **Node.js 18** for source development, builds, and tests
- **npm** >= 9
- OS: Windows / macOS / Linux

## Quick Start

### 1. Install Dependencies

Use the `src` workspace as the unified frontend/backend dependency entry:

```bash
cd src
npm ci --engine-strict
```

This installs dependencies for all workspaces:

- `src/frontend`
- `src/backend`
- `src/e2e-test`

Legacy per-package installs under `src/frontend` or `src/backend` are no longer recommended for product packaging.

### 2. Start the Backend API

```bash
cd src/backend
npm start
# → Backend API running at http://localhost:30001
# → Data directory: ./data
```

Options:

```bash
npm start -- --port 30001 --data-dir ./data
```

**Mock mode** (skip SSH, return mock data):

```bash
npm start -- --mock
# → Mock mode enabled: SSH tasks will return mock data
```

In mock mode, `GetRobotBasicInfoTask` sleeps 3 seconds and returns a hardcoded `RobotBasicInfo` object instead of connecting to a real robot via SSH. Useful for frontend development and integration testing without physical robots.

### 3. Start the Frontend (Dev Mode)

```bash
cd src/frontend
npm run dev
# → Frontend running at http://localhost:5173
# → Proxies /api/* requests to backend at http://localhost:30001
```

## Building and Packaging

RobotOps Studio supports a product packaging workflow from `src/package.json`. The workflow builds the Vite frontend, prepares the frontend static assets for backend embedding, compiles the TypeScript backend, and then invokes `pkg` to create platform binaries.

### Build Frontend and Backend

From the repository root:

```bash
npm --prefix src run build:frontend
npm --prefix src run prepare:assets
npm --prefix src run build:backend
```

Equivalent commands from `src/`:

```bash
cd src
npm run build:frontend
npm run prepare:assets
npm run build:backend
```

Build outputs:

```text
src/frontend/dist/          # Vite static output
src/backend/dist-static/    # frontend assets prepared for pkg embedding
src/backend/dist/           # backend TypeScript output
```

### Full Packaging Command

From the repository root:

```bash
npm --prefix src run package:all
```

Equivalent command from `src/`:

```bash
cd src
npm run package:all
```

The packaging pipeline runs:

1. `build:frontend` — build React/Vite static assets into `src/frontend/dist`.
2. `prepare:assets` — copy frontend `dist` into `src/backend/dist-static` and generate `asset-manifest.json`.
3. `build:backend` — compile backend TypeScript into `src/backend/dist`.
4. `package:pkg` builds six binaries in `release/.robotops-studio-build/`. Compression happens inside `pkg` before signing.
5. `verify` checks platform headers, macOS signature presence, the current frontend assets and the mapping toolkit. It runs `--health-check` on native targets and publishes the binaries with SHA-256 checksums in `release/robotops-studio/`. A failed file replacement triggers rollback. Run `npm --prefix src run test:packaging` to exercise the release checks.

Keep one current delivery under `release/`. Successful publication removes the raw pkg binaries and empty staging directory. The next build replaces the same files in place and preserves local configuration, logs and data. Keep dated copies, separate platform folders and archives out of `release/`.

```text
release/
└── robotops-studio/
    ├── robotops-studio-win.exe       # Windows x64
    ├── robotops-studio-macos         # macOS Intel
    ├── robotops-studio-macos-arm64   # macOS Apple Silicon
    ├── robotops-studio-linux         # Linux x64
    ├── robotops-studio-linuxstatic   # Linux x64 static
    ├── robotops-studio-linux-arm64   # Linux ARM64
    ├── config.example.json
    └── robotops-studio-binaries-SHA256SUMS.txt
```

### Packaging Notes

- The frontend is still built to `src/frontend/dist` first.
- Runtime delivery does not require `src/frontend/dist`; assets are embedded into the backend binary through `src/backend/dist-static` and `pkg` assets.
- External runtime configuration is provided by an optional `config.json` placed next to the executable. Use `config.example.json` as the template.
- The default local URL is `http://127.0.0.1:30001`.
- The six targets embed Node 24. The packaging command reads the Node.js base binaries for each operating system and architecture.
- The dynamic Linux x64 and ARM64 binaries require glibc >= 2.28 (for example Ubuntu 20.04+, Debian 10+).
- `robotops-studio-linuxstatic` is fully static and supports Ubuntu 18.04 (glibc 2.27) and other older-glibc distributions. It cannot load native addons, and `.local` mDNS names that depend on glibc NSS may not resolve; use IP addresses or add an application-level mDNS resolver.
- Put `codesign` on the build path on macOS or supply a local `ldid` on other hosts. The release check rejects unsigned macOS output. The ad-hoc signature does not include notarization.
- First-time `pkg` execution may take a long time if base binaries are not available in the local cache. In that case `pkg` may try to build Node.js from source. CI should pre-cache pkg base binaries or use platform-specific runners.
- `PACKAGE_COMPRESS=auto` uses the built-in GZip payload compression and retries a failed build uncompressed with a warning. Use `off` to disable compression or `on` to require it. The `compress` command rebuilds the staging files using the same setting.

### Ubuntu 18.04 Verification

Use `release/robotops-studio/robotops-studio-linuxstatic` on Ubuntu 18.04. Do not upgrade the system glibc; the static artifact does not depend on it.

```bash
cd release/robotops-studio
./robotops-studio-linuxstatic --health-check
./robotops-studio-linuxstatic --port 30001
```

`--health-check` should exit with code `0`, and the service should listen on `http://127.0.0.1:30001`. When testing robot connectivity, prefer IP addresses; `.local` mDNS resolution may be unavailable in the static runtime.

### Runtime Health Check

After building frontend assets and backend code, a lightweight runtime check can be executed without starting the HTTP server:

```bash
cd src/backend
node dist/index.js --health-check
```

The check validates configuration loading and embedded static asset availability.

### Running a Packaged Binary

Copy the platform binary to an empty directory. Optionally copy `config.example.json` to `config.json` and edit the port, data directory, log directory, or mock mode.

```bash
./robotops-studio
```

Then open:

```text
http://127.0.0.1:30001
```

Windows example:

```powershell
.\robotops-studio.exe
```

## Running Tests

### Backend Integration Tests

```bash
cd src/backend
npm test
```

The test runner starts a temporary embedded Object Store instance and API server automatically, runs all test cases, then cleans up. No external services required.

The backend test script runs `tsx --test src/test.ts` on Node.js 18. Test fixtures release timers and listeners so the process exits normally.

To run a subset, use `--test-name-pattern`:

```bash
cd src/backend
npm exec -- tsx --test --test-name-pattern "SSE" src/test.ts
```

### Frontend Unit and Component Tests

The visualization frontend tests migrated from the reference tool and the RobotOps connection/lifecycle tests run with Vitest:

```bash
cd src
npm --workspace frontend run test
```

This suite covers protocol decoders, rendering, connection management, state stores, the React page lifecycle, current-robot SSE handling, and API errors.

### End-to-End (E2E) Tests

E2E tests use **Playwright** for browser automation against the React frontend, with the backend running in **mock mode** (`--mock` flag). All 49 backend task resolvers use mock variants that return canned responses instead of connecting to real robots via SSH.

#### First-Time Setup

Install Chromium browser for Playwright:

```bash
cd src
npm run test:e2e:install
```

#### Running E2E Tests

All commands run from the `src/` workspace root:

```bash
cd src

npm run test:e2e           # Run all tests (auto-starts servers)
npm run test:e2e:headed    # Run with browser visible
npm run test:e2e:debug     # Run in debug mode (step-through)
```

The test runner (`playwright.config.ts`) automatically:
1. Starts the mock backend on port 30002 with `--mock` flag
2. Starts the Vite frontend dev server on port 5174 with `VITE_API_TARGET=http://127.0.0.1:30002`
3. Runs all test specs
4. Stops both servers on completion

#### Running Against Already-Running Servers

For debugging or iterative development, start servers manually then run tests:

```bash
# Terminal 1: Start mock backend
cd src/backend && npx tsx src/index.ts --port 30002 --mock

# Terminal 2: Start frontend with proxy to mock backend
cd src/frontend && VITE_API_TARGET=http://127.0.0.1:30002 npx vite --port 5174

# Terminal 3: Run E2E tests
cd src/e2e-test && npx playwright test --config=playwright.manual.config.ts
```

#### E2E Test Structure

Tests are organized by business module, mapping to `documents/test/` test cases:

| Test Suite | File | Tests | Test Case IDs |
|-----------|------|-------|--------------|
| Solution Management | `tests/solution-management.spec.ts` | 8 | TC-E2E-SOL-001 ~ 008, including ZIP download and re-import |
| Robot Management | `tests/robot-management.spec.ts` | 19 | TC-E2E-ROB-001 ~ 019, including power control, duplicate aliases, and automatic list recovery |
| Robot Diagnostics | `tests/robot-diagnostics.spec.ts` | 5 | TC-DIAG-001 ~ 008 |
| Robot Visualization | `tests/robot-visualization.spec.ts` | 10 | TC-E2E-RV-001 ~ 016, direct/tunnel sessions, reconnect, cleanup, concurrent tabs, Solution switching, mobile controls and live image enlargement |
| Robot Mapping | `tests/robot-mapping.spec.ts` | 17 | [TC-E2E-RM-001 ~ 017](documents/test/robot_mapping_test_cases.md), direct and tunneled monitoring, two runs, partial results, recovery and independent tasks |
| Navigation control | `tests/robot-navigation.spec.ts` | 44 | [TC-E2E-NAV-001 ~ 044](documents/test/robot_navigation_test.md), background tasks, restart recovery, retries, object management, docking, lifting and map matching |
| Task Management | `tests/task-management.spec.ts` | 75 | TC-E2E-TASK-001 ~ 022, TC-E2E-STH-001 ~ 002, TC-E2E-CRN-001 ~ 002, AE/GGR3/DB3/UAC/BBL suites |
| Artifact Management | `tests/artifact-management.spec.ts` | 5 | TC-E2E-ART-001 ~ 005 |
| System Logs | `tests/system-logs.spec.ts` | 7 | TC-E2E-SL-001 ~ 007 |
| Cross-Module | `tests/cross-module.spec.ts` | 6 | TC-E2E-CROSS-001 ~ 006 |

Shared fixtures and API utility helpers are in `fixtures/test-fixture.ts`.

### Test Coverage

| Module | Test Cases | Description |
|--------|-----------|-------------|
| Solution Management | TC-SOL-001 ~ TC-SOL-015 | CRUD, validation, clone, version auto-increment, filter/sort |
| Artifact Management | TC-ART-001 ~ TC-ART-015 | Upload, deduplication, refCount, delete protection, audit |
| Task Flow Engine | TC-TFE-001 ~ TC-TFE-035 | Flow lifecycle, SSE, persistence, recovery, resolver registry |
| Cross-Module | TC-CROSS-001 ~ TC-CROSS-005 | Solution delete → refCount decrement, clone → refCount increment |
| Blackbox Log Collection | TC-BBL-* | Protocol helpers, region config, task validation, mock result, flow integration, registration |
| Robot Power Control | TC-PWR-001 ~ TC-PWR-013 | Shutdown (D-Bus) and reboot commands, validation, failure tolerance (all failures ignored), `RobotPowerService`, REST endpoint, batch DAGs |
| Set Charging Thresholds | TC-STH-001 ~ TC-STH-006 | Four-threshold D-Bus set, 5 s sleep + GetThresholds read-back verification, validation before SSH, sudo-free single-retry execution, mock, flow integration |
| Configure Robot Network | TC-CRN-001 ~ TC-CRN-006, TC-UNIT-FE-CRN-001 ~ 003, TC-E2E-CRN-001 ~ 002 | `nmcli` Wi-Fi configuration for PSK/SAE/PEAP/Open, conditional credential fields (password masked), batch fan-out, new IP display and copy |
| Robot Diagnostics | [TC-DIAG-001 ~ 008](documents/test/robot_diagnostics_test_cases.md) | Model-specific instances, mocked WebSocket, range and intensity filters, raw sample counts, stop/retry/close |
| Robot Visualization | [TC-RV / TC-E2E-RV](documents/test/robot_visualization_test_cases.md) | SSH tunnel lifecycle, session API, page auto/manual connection, cleanup, reference protocol/render regression |
| Robot Mapping | [TC-RM / TC-E2E-RM](documents/test/robot_mapping_test_cases.md) | Device state, operation recovery, service baselines, file verification and geometry |
| Navigation control | [NAV-INT-01 ~ 44](documents/test/robot_navigation_test.md) | Plans, cancellation, recovery, shared map interactions and loopback Marie HTTP, VRS gRPC and SSH tests |
| E2E (Playwright) | TC-E2E-SOL/ROB/TASK/STH/ART/SL/CROSS/RV/RM/NAV | Browser-based tests against the mock backend |

Test case documents: `documents/test/solution_management_test_cases.md`, `documents/test/artifact_management_test_cases.md`, `documents/test/task_flow_engine_test_cases.md`, `documents/test/cross_module_test_cases.md`, `documents/test/blackbox_log_collection_test_cases.md`, `documents/test/robot_power_control_test_cases.md`, `documents/test/set_thresholds_test_cases.md`, `documents/test/configure_robot_network_test_cases.md`, `documents/test/robot_diagnostics_test_cases.md`, `documents/test/robot_visualization_test_cases.md`, `documents/test/robot_mapping_test_cases.md`

## Generating the User Manual

A Playwright-based script automatically generates a user manual with screenshots of implemented workflows. It captures real application screenshots and embeds them as base64 images directly in the markdown, producing a **single self-contained `.md` file** with no external dependencies.

### One-Click Generation

```bash
cd src
npm run manual:generate
```

This single command:
1. Starts the mock backend on port 30002
2. Starts the Vite frontend on port 5174
3. Navigates the application via headless Chromium, capturing ~36 screenshots
4. Generates `documents/user-manual/robotops-user-manual.md` with all images embedded
5. Stops both servers and cleans up

### Manual Content

The generated manual covers 7 chapters organized by module:

| Chapter | Module | Content |
|---------|--------|---------|
| 1 | Getting Started | Main interface, header navigation |
| 2 | Solution Management | Create, search, open, clone, export, import, delete, recent solutions, active banner |
| 3 | Robot Management | Grid/list views, add robot, detail modal, inline editing, search, power control (shutdown/reboot), diagnostics, batch/delete |
| 4 | Task Management | Task list, create wizard (4 steps), breadcrumbs, sidebar navigation |
| 5 | Artifact Management | Artifact table, filtering/sorting, detail modal, unreferenced artifacts, upload, delete |
| 6 | System Logs | Log viewer, file list, filters (time/level/module/keyword), download |
| 7 | Application Features | Theme toggle (dark/light mode) |

Each section includes a full-page screenshot with a descriptive caption explaining the interface and workflows.

### Robot Mapping

In **Robots**, use **Open robot mapping** beside visualization in the grid or list. Review the [requirements](documents/requirements/robot_mapping_requirements.md), [design](documents/design/robot_mapping_design.md), [screen guide](documents/ui-ux/solution-management/robots/robot-mapping/ui_ux_spec.md) and [acceptance tests](documents/test/robot_mapping_test_cases.md) before field use. Stationary tests cover an ARM64 robot with systemd 237. Moving scans and fault injection still need field verification.

**Before a live run** use a dedicated, stationary Alpha2 with no other operator or task. On a trusted robot network, Studio can connect without configuring SSH host fingerprints or OpenSSH `known_hosts`. Verify the ARM64 Cosmos image, `setsid --wait` support and at least 512 MiB free in each of the home directory, `/mnt/sdcard` and `/opt/cosmos`. Studio uses the built-in SSH account and supplies sudo authentication on standard input. The account needs permission to control VRS, check and recover perception and call Picasso. Studio checks permission to restart a specific mapping service only during recovery. No credential prompt, Linger, temporary systemd service or sudoers change is required on the tested image. The backend package includes `res/mapping-tools.zip`. Preparation checks the pinned package and deploys missing files through SFTP. Monitoring uses a direct read-only WebSocket for SSH port 22 and a leased loopback tunnel for other ports.

**SSH host verification** is optional. If `ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS` is unset or blank, Studio logs a warning on the first mapping SSH connection and continues with normal SSH authentication. To verify host identity, provide a JSON map of registered endpoints to trusted OpenSSH SHA256 fingerprints, for example `{"192.0.2.31:22":"SHA256:<verified fingerprint>"}`. A configured map requires an exact match for every SSH connection, including status checks, commands, SFTP transfers and monitoring tunnels. An empty map (`{}`) blocks them all.

**If Prepare mapping is disabled** with **SSH host key verification failed**, verify the registered address, SSH port and host fingerprint with the robot operator. Correct the launch environment and restart Studio when no operation is active. A direct monitoring WebSocket can connect even when SSH is blocked. Check **SSH connected** and the session status before continuing.

**If an older build shows Remote check failed on entry**, check the running executable against the checksums in `release/robotops-studio/`. When no operation is active, close old Studio processes, launch the current executable, reload the page and select **Check status**. **Last state 2** means Picasso previously finished mapping. The time is the most recent observation. Keep the mapping data directory for service recovery.

Both Robot mapping and Robot Visualization use **Back to Robots** in the top right. Leaving an active mapping session asks for confirmation and keeps the operation running.

**Other tasks stay available throughout mapping.** You can create or retry tasks such as Download Alpha2 Map without exiting mapping. Navigation, carrier commands, power actions and robot or solution management also remain available under their own rules. Studio does not check their activity before preparing a map. Coordinate these operations on site. Preparing a map stops VRS and can interrupt localization, and a reboot or an upgrade can interrupt collection or saving.

Save the results and restore services before changing the robot address or SSH port, deleting the robot or removing its solution. These changes discard the local mapping session and its recovery controls. Commands already sent may still complete on the original robot. Renaming the robot or closing the solution preserves the session. When the registered endpoint changes or the robot is removed, reopen mapping from the robot list. A re-added robot still collecting a map opens in view-only mode.

On the live map, drag with the left mouse button to pan and use the wheel to zoom. **Hold the right mouse button and drag horizontally** to rotate around the center of the view. Shift + left drag also works. Rotation keeps Follow active and preserves measurement points. **Reset orientation** restores the original axes. Screenshots include the current rotation. The saved map and its PNG preview keep their original orientation.

**Checking the map stream** starts with the WebSocket status. A non-22 SSH port automatically opens a tunnel to the robot's `127.0.0.1:10081`. Use **WS 10081 · SSH tunnel** to confirm a WebSocket connection. Hover over the status to see the local address. **SSH connected** alone only confirms control access. During collection, check the Local map and Global map update times separately. If the socket is connected but both layers are waiting, use **Check status** to verify active collection. Studio accepts live frames only while monitoring a confirmed run or a read-only collection. A pending operation or a status error can pause display. If the monitor disconnects, use **Reconnect** without starting another run.

**Reconnecting to a robot** uses the current Picasso and VRS states, short-lived operation locks and receipts. Studio ignores old `owner` files and does not read or store the Linux boot ID. When Picasso is idle and VRS is active, select **Check status** to clear a stale local session and prepare again. If the perception process changes, check the live state and prepare again before starting. Keep earlier files before starting. If collection is in progress without a matching local run, Studio shows **Mapping · View only**. End the run from the original session. Coordinate operators before preparing since independent workstations do not reserve the robot across actions.

1. **Prepare mapping** stops VRS, initializes devices as needed and releases old localization sessions over gRPC. Studio waits for Pivot and DaVinci to become idle and verifies that Picasso is free. A previous state of 2 or 3 can remain visible when **Start mapping** becomes available. The first preparation uploads verified tools. Further preparations reuse them. Preserve existing map files before confirming.
   If you see **Picasso exception** with **Last state 4**, confirm the robot is stationary and free of tasks before preparing again. This restarts Picasso after clearing localization. Studio restarts Pivot or DaVinci only when that service accepted a stop request and remains busy. Recovery can take several minutes. If a check fails, use **Copy diagnostics**, correct the reported condition and select **Check status**. This only reads the device. Further rounds reuse the prepared services.
2. **Start mapping** calls Picasso `StartMapping` directly over the robot's local D-Bus. The monitor opens after the robot confirms collection. If the device stays in state 2 after a failed start, recheck the previous run before exporting it. State 4 invalidates the live run. Local copies remain available. Use **Measure** to pick two points, **Clear** to reset and Esc to leave measurement. Check each layer's age. A missing monitor does not imply that collection has stopped.
3. Stop robot motion separately. Confirm **End mapping** once. Studio sends one `StopMapping` call and waits up to 15 minutes for its reply. You can hide progress or leave and reopen the page. If Studio shows **Waiting for device receipt**, keep the job running. If the outcome is unclear, use **Check status**. After an SSH disconnect or backend restart Studio checks the pending operation without sending another command. If the device has accepted a command but its state is still changing, wait for verification. If the device is still collecting or saving and the outcome is unclear, check it on site before continuing.
4. Inspect **Preview PNG** and use **Download map** for the sketch ZIP. Verify that the browser saved it before accepting a new run. Results can be partial. Studio rejects replaced files and files written before the save request. Retry a failed transfer after inspecting status.
5. When all rounds are complete, confirm **Exit & restore services**. Only VRS stopped by this session and originally active is restarted. Check the resulting service status. Leaving the page alone keeps the session open. If SSH disconnects during exit, select **Check status**. Studio checks VRS and perception before completing the exit. Retry the exit manually only if restoration is still needed. Verified results remain available after inspection. Preparing again after exit resets the round counter. Save any needed results first. A new run stays blocked until restoration succeeds.

For local verification run `npx playwright test tests/robot-mapping.spec.ts` from `src/e2e-test`. The suite supplies synthetic monitoring frames. The mock backend alone simulates control and saved files.

### Robot Visualization

In the Robots grid or list, click **Open robot visualization** next to Diagnostics. The page replaces the Robots workspace. Its title shows `robot_visualization`, robot alias, address, SSH port, WebSocket port `10081`, and ThingId once available. The read-only monitoring stream connects automatically. Disconnect closes the visualization WebSocket and clears the latest display data. Connect can reuse the existing SSH tunnel. Leaving or reloading the page closes the tunnel.

In **Imagery**, turn on **Camera**, **Top camera** or **Depth**. Once a frame appears, click the picture or focus it and press Enter or Space to [enlarge the live view](documents/ui-ux/solution-management/robots/robot-visualization/imagery/index.md). The viewer keeps the selected fps or Full setting. It shows the latest frame timestamp and measured refresh rate. Press Esc or click the close icon to return to the thumbnail. On mobile, open **Panels → Imagery**.

**Navigation continues after closing the browser.** Point to point, Loop and Random run on the Studio backend once accepted. Disconnecting the view, refreshing, closing the browser or switching solutions leaves the task running. Keep the backend running and the robot supervised. Return to the original solution and robot to see the phase, target, point and round, and use **Stop navigation** even when the Inspector is collapsed. A different registration for the same device can only observe the running task.

**If the event stream drops**, Studio blocks new navigation and keeps unresolved stop alerts visible. It reconnects automatically, including after an HTTP 500 or a stalled connection. The default heartbeat timeout is 15 seconds. Once Studio confirms a backend restart, it clears the previous navigation status, stop alerts and **Retry stop** controls, then loads the new backend's state. If a stop or revoke request fails, an empty list or an idle snapshot alone cannot clear the alert. Studio checks the original task or creation request before accepting a terminal result. Startup and reconnection send no motion or cancellation requests to the robot. On a live robot, verify on site that the robot is idle and any queued work has ended before starting a new task. Reopen the visualization to register a new live navigation session.

**Live robot commissioning** starts in normal mode. Run the executable without `--mock` and use the local Studio address. Enable Global Map and turn on Inspector → Navigation control. The latest `slam_pose.sketch_id` must match exactly one Marie vector's `sketch_ids`. The first valid pose triggers a retry if needed. If `MAP_UNVERIFIED` persists, check localization and the active map association before refreshing. Turning on the panel and selecting points do not send commands.

Use a dedicated, authorized test area. Verify robot identity, map alignment, localization and emergency stop access. Confirm that the robot is idle and that no other workstation, dispatcher or queued task can drive it. Keep control exclusive throughout the test. The inspected VRS implementation always returns an empty GetBehavior response, so Studio cannot certify remote ownership or a physical stop from that call. Never rely on the software stop in an emergency.

**Live robot** identifies a real device. Check your target, route and object associations before clicking **Start navigation**. The button submits immediately. The backend needs Marie HTTP 10039, VRS gRPC 10066 and visualization WS 10081. Navigation connects directly for SSH port `22`. For any other SSH port, including `10081`, the backend opens independent SSH tunnels as needed. A pose can take about five seconds to arrive. Studio checks the two-second freshness window from receipt on the backend, independently of the robot’s wall clock. After undocking, Studio requests a new pose to verify departure. If you see **Stop unconfirmed**, treat the robot as potentially moving and verify it on site. A queued request may still run after a refused cancellation.

**Navigation control** appears in the Inspector below Robot State. Click a name on the map or press Enter to select a row and switch to Point to point. Checked rows stay selected. The **Select all** checkbox includes points outside the visible list. A dash indicates partial selection. Click or press Space to select all, then repeat to clear. Shift-click to invert the selection. The adjacent **Show points on map** switch is on by default each time you open Robot Visualization. Turn it off to hide the navigation markers and labels while keeping the point list, selections and current task available. The **Simulation** badge identifies simulated points.

- **Point to point** uses the highlighted row. **Loop** follows checked points in list order for the specified number of rounds. Set rounds to 0 to continue until stopped. **Random** visits each checked point once. Loop and Random require at least two points.
- Click **Start navigation** to submit. Editing a selection changes the next plan. A replacement waits for confirmation that the previous task has ended. Set **Retries** from 0 to 10. The default of 3 allows four attempts per visit for recoverable navigation failures. Check the stage, last error and attempt history if execution fails.
- Closing Inspector keeps the task running. **Stop navigation** cancels the current task and any replacement. Actively switching Navigation control from On to Off stops the task and clears the selection. If a stop remains unconfirmed, check the robot on site and use **Retry stop** to verify the original task. The alert remains available after leaving the page.

**[Carriers & facilities](documents/ui-ux/solution-management/robots/robot-visualization/carriers-and-facilities/index.md)** opens with the arrow below Navigation control. Use **Add object** to enter a unique Name and select a Type. For Carrier, also choose **Type name** (cart, cubic or trailer), enter the **Install point** as a WKT POINT and the **Footprint** as a WKT POLYGON. Perception and Kinematics are optional. Paste only the inner JSON object into Kinematics. A trailer can be saved without it, but needs valid pivot and rear wheel coordinates before use. See the [trailer example](documents/design/navigation_vrs_and_carriers.md#表单到设备的字段映射). The library is shared across solutions. A lock marks built-in objects and a person marks custom objects. Use the eye icon to inspect the geometry and kinematic parameters of either kind without changing the selected carrier. Use the pencil to edit a custom object while keeping its point links. Active tasks, pending replacements and parameter writes protect objects in use. Use the trash icon to delete an unreferenced custom object. Manual **Set carrier** and **Clear carrier** require an idle, connected robot. VRS stages accepted parameters for the next relevant behavior. Check the observed shape separately.

- Choose an object on a point row. **None** removes the link. Gate, Elevator and Other store labels only. Editing a link changes future plans.
- For a carrier with perception data, Studio removes the last Marie route segment, navigates to the approach point, docks, lifts and sets the carrier. A carrier without perception uses the full route and a direct parameter write.
- **Empty** follows the full route. A previously accepted carrier with perception data is lowered, cleared and undocked in that order. With no such record, Studio only clears the parameters.
- A **Charger** uses a shortened route and charging dock action. If one route segment is available, direct docking requires a pose within 0.25 m of its start. Before navigation, Studio checks every linked charger on the map. At or within 1.0 m, it undocks and requires a new pose beyond 1.0 m before proceeding. This check uses distance alone and ignores charging status.
- For both carriers and chargers, each dock request includes the final Marie route segment to the original target. The robot uses it to adjust its position and heading before docking when needed.
- Docking and undocking each have three additional attempts independent of navigation retries. Lift, lower and carrier writes run once. An unconfirmed command requires verification on site.

From `src/e2e-test`, run `npx playwright test tests/robot-navigation.spec.ts` for the isolated simulator with synthetic WebSocket frames. Override `E2E_BACKEND_PORT` and `E2E_FRONTEND_PORT` if the default ports are busy. `--mock` alone does not generate a visualization stream. The non-mock integration suite uses local Marie, VRS and visualization fixtures. Physical validation is a separate step under NAV-HW-01 through NAV-HW-04. See the [navigation design](documents/design/robot_navigation_design.md) and [screens](documents/ui-ux/solution-management/robots/robot-visualization/navigation/index.md).

SSH port `22` robots connect directly to `ws://<address>:10081`. For other SSH ports the backend uses the configured robot SSH credentials to forward `127.0.0.1:<localPort>` to the robot's `127.0.0.1:10081`. It prefers local port `10081` and selects a free port when occupied. Open RobotOps on the backend's workstation using `localhost` or a loopback address. The page cancels its tunnel when it closes, including while SSH is starting; its 90-second heartbeat lease covers undelivered close requests. View switches do not reuse a previous robot, and camera streams start off on each entry. Saved Robots is intentionally removed.

Visualization, navigation and mapping share the SSH host verification setting. Set `ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS` to a JSON map from each registered `host:port` to its trusted OpenSSH `SHA256:` fingerprint. With a map configured, every tunnel requires a matching entry. An empty map (`{}`) blocks all SSH tunnels. If the variable is unset or blank, Studio logs a warning and opens tunnels without verifying the host key. Use this mode only on a trusted robot network. See the [visualization design](documents/design/robot_visualization_design.md) and [navigation design](documents/design/robot_navigation_design.md).

### Robot Diagnostics

The default minimum range is `0.1` m for LiDAR and `0.025` m for Line LiDAR. Intensity filtering is off by default for both. Leave both intensity limits blank to keep it off, or enter both limits to exclude points within the inclusive interval. `Samples Received` counts all incoming points before filtering (one sample per Sonar range message) and resets every acquisition period.

In the Robots list or grid, click the **Diagnostics** icon button (pulse icon) next to the power buttons. The dialog title shows the robot name (Alias), IP address or hostname, and ThingId when available. In **LiDAR / Sonar Obstacle Detection**, set the acquisition period (default: 1 second) and click **Start**. The window shows each instance's minimum and maximum Range in meters and the timestamp of the most recently received sensor frame, shown exactly as provided by the sensor with three decimal places (not converted to UTC). Click **Stop** to preserve the last displayed result; starting again clears it. The browser must be able to reach the robot's `ws://<host>:10081` on the trusted local network. HTTPS deployments usually block this insecure WebSocket connection.

### Viewing the Manual

The output is a standard markdown file that can be opened with any markdown viewer:

- **VS Code**: `Cmd/Ctrl+Shift+V` (preview mode)
- **GitHub**: Push and view rendered markdown
- **Typora / Mark Text**: Native rendering
- **Any browser**: Convert to HTML via `pandoc documents/user-manual/robotops-user-manual.md -o manual.html`

### Regenerating After UI Changes

After making frontend changes that affect the UI, regenerate the manual:

```bash
npm run manual:generate
```

This ensures the manual screenshots always reflect the current application state.

## API Reference

### Solution Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/solutions` | Create solution |
| `GET` | `/api/solutions` | List solutions (supports `filter[name]`, `filter[tags]`, `sort[field]`, `sort[order]`) |
| `GET` | `/api/solutions/:id` | Get solution detail |
| `PUT` | `/api/solutions/:id` | Update solution (auto version bump) |
| `DELETE` | `/api/solutions/:id` | Delete solution (cascades refCount) |
| `POST` | `/api/solutions/:id/clone` | Clone solution |
| `POST` | `/api/solutions/:id/export` | Export solution as ZIP |
| `POST` | `/api/solutions/import` | Import solution from ZIP |

### Artifact Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/artifacts/upload` | Upload artifact (deduplication by SHA-256) |
| `POST` | `/api/artifacts/upload-batch` | Batch upload |
| `GET` | `/api/artifacts` | List artifacts (supports filter, sort, pagination) |
| `GET` | `/api/artifacts/:id` | Get artifact detail |
| `PUT` | `/api/artifacts/:id` | Update artifact metadata (tags, metadata) |
| `DELETE` | `/api/artifacts/:id` | Delete artifact (refCount must be 0) |
| `POST` | `/api/artifacts/:id/download` | Download artifact file |
| `POST` | `/api/artifacts/:id/increment-ref` | Increment refCount |
| `POST` | `/api/artifacts/:id/decrement-ref` | Decrement refCount |
| `POST` | `/api/artifacts/audit/ref-count` | Run refCount consistency audit |

### Task Flow Engine

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/flows` | Create and start a task flow (body: `{ type, dag }`) |
| `GET` | `/api/flows` | List flows (query: `?type=internal\|user`) |
| `POST` | `/api/flows/:id/pause` | Pause a running flow |
| `POST` | `/api/flows/:id/resume` | Resume a paused flow |
| `POST` | `/api/flows/:id/stop` | Stop and delete a flow |
| `POST` | `/api/flows/batch/pause` | Batch pause (body: `{ ids: string[] }`) |
| `POST` | `/api/flows/batch/resume` | Batch resume (body: `{ ids: string[] }`) |
| `POST` | `/api/flows/batch/stop` | Batch stop and delete (body: `{ ids: string[] }`) |
| `GET` | `/api/sse` | Shared event stream for robots, task flows, mapping and navigation |

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Carbon Design System, Vite |
| Backend | Node.js, TypeScript, Hono |
| Object Store | Node.js, TypeScript, Hono (embedded, file-system based) |
