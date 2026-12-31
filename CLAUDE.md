# CLAUDE.md

## 1. Project Objectives

RobotOps Studio (Robot Commissioning & Operations Studio) is a field robot management and upgrade tool designed for FAE (Field Application Engineers).

### Core Objectives

- Manage multiple robots in the field through Wi-Fi connectivity
- View and modify robot basic information (SN, Model, firmware versions, etc.)
- Execute BSP and robot OS upgrades with progress tracking and rollback support
- Deploy application maps and program configurations
- Support reusable Project/Solution mechanism to reduce duplicate configuration
- Provide field diagnostic mode for health checks, real-time monitoring, and troubleshooting

### Target Users

- **Primary**: FAE personnel performing on-site robot deployment, upgrades, and diagnostics
- **Secondary**: Senior FAE / Technical Support sharing solutions and exporting logs
- **Optional**: Administrators maintaining upgrade packages and default configurations

### Supported Platforms

- Windows PC
- Linux PC
- Wi-Fi network environments

---

## 2. Technology Stack

### Frontend

- **Framework**: React (ES6 + TypeScript)
- **UI Library**: Carbon Design System (IBM Carbon)
- **Build Tool**: Vite or Webpack

### Backend

- **Runtime**: Node.js 18 (ES6 + TypeScript) for source builds and tests
- **Framework**: Express.js or similar (actually Hono)
- **Logging**: Pino (structured JSON logging, pino-pretty in development)
- **Architecture**: REST API service

### Project Structure

```
syrius-robotops/
├── src/                # npm workspace root
│   ├── frontend/       # React application (Vite + Carbon)
│   ├── backend/        # Node.js service (Hono)
│   └── e2e-test/       # Playwright E2E test suite
├── documents/          # Requirements and design docs
├── playground/         # Sandbox/testing code
└── CLAUDE.md           # This file
```

### Key Dependencies

- All dependencies must be installed via package managers only
- No system-level package installation (apt, pip, npm install -g)

---

## 3. Development Commands

### Common Commands

- Install dependencies: `npm install` (from `src/` directory)
- Install e2e browsers: `npm run test:e2e:install` (from `src/`)

### All-platform packaging

- Run `npm --prefix src run package:all` from the repository root.
- Keep exactly one current delivery in `release/robotops-studio/`. Replace the previous delivery in place after verification. Include Windows x64, macOS Intel, macOS Apple Silicon, Linux x64, Linux x64 static, Linux ARM64, the example configuration and the binary SHA-256 checksums.
- Use `release/.robotops-studio-build/` only for temporary pkg output. After a successful build, remove generated staging files and check that `release/` contains only `robotops-studio/`. Do not keep dated copies, platform directories, archives or old checksums alongside it. Preserve runtime configuration, logs, data and rollback files needed to recover a failed publish.
- Verify the delivered SHA-256 checksums. Launch a native executable from `release/robotops-studio/` and check the affected workflow in its embedded UI.

### Backend

- Development mode: `cd src/backend && npx tsx src/index.ts`
- Development with watch: `cd src/backend && npx tsx watch src/index.ts`
- Mock mode: `cd src/backend && npx tsx src/index.ts --mock`
- Unit/integration tests: `npm --workspace backend run test`
  - Tests close their timers and fixtures and exit normally on Node.js 18. Run a subset: `cd src/backend && npm exec -- tsx --test --test-name-pattern "SSE" src/test.ts`.

### Frontend

- Development mode: `cd src/frontend && npx vite`
- Production build: `npm run build:frontend` (from `src/`)

### E2E Testing

- Run all tests (auto-starts servers): `npm run test:e2e` (from `src/`)
- Run in headed mode: `npm run test:e2e:headed`
- Debug mode: `npm run test:e2e:debug`
- Against already-running servers: `cd src/e2e-test && npx playwright test --config=playwright.manual.config.ts`

E2E tests use mock backend (`--mock` flag) via `playwright.config.ts` webServer config. The backend runs on port 30002, frontend on port 5174, with `VITE_API_TARGET=http://localhost:30002` for API proxy.

---

## 4. Architecture Rules

### Package Management

- **FORBIDDEN**: Do NOT use `apt install`, `pip install`, `npm install -g`, or any system-level package installation
- **FORBIDDEN**: Do NOT pollute the system with global packages
- All dependencies must be installed locally within project directories using standard package managers

### Code Standards

- **TypeScript**: All code MUST be written in TypeScript, not plain JavaScript
- **Module System**: Use ES6 module syntax (`import`/`export`), not CommonJS (`require`/`module.exports`)

### Backend Logging

- **Framework**: Pino (src/backend/src/logger/index.ts)
- **FORBIDDEN**: Do NOT use `console.log`, `console.error`, `console.warn` in backend production code. All logging MUST go through the Pino logging framework.
- **Module-level loggers**: Use `createLogger("ModuleName")` from `src/logger/index.js` to create a child logger with the `module` field. Module name should use PascalCase matching the component.
- **Structured context**: Pass contextual data as the first argument object (e.g., `log.info({ robotSn, version }, 'Upgrading')`) instead of string interpolation. This enables structured log parsing and export.
- **Message convention**: Log messages should be brief descriptive phrases in English, not full sentences.
- **Levels**: `trace` (verbose debug), `debug` (development detail), `info` (normal operations), `warn` (recoverable issues), `error` (errors needing attention), `fatal` (unrecoverable).
- **Development**: pino-pretty is configured for development output. Production outputs raw JSON.
- **Sensitive data**: Never log passwords, tokens, or secrets in any log field.

- **FORBIDDEN**: All logs, comments MUST be in English only
- **FORBIDDEN**: Use of half-width characters in logs and comments is prohibited
- Use full-width characters only when required by UI localization, never in code/logs
- **FORBIDDEN**: Do NOT write code in plain JavaScript; all code must be TypeScript with ES6 module syntax
- **FORBIDDEN**: Do NOT use CommonJS (`require`/`module.exports`); use ES6 `import`/`export` instead

### Security

- **FORBIDDEN**: Do NOT commit secrets, API keys, or credentials to the repository
- **FORBIDDEN**: Do NOT log sensitive information (passwords, tokens, etc.)
- **FORBIDDEN**: Do NOT perform dangerous operations without explicit user confirmation

---

## 9. Agent Behavior Requirements

- When there are questions about requirements, the agent MUST confirm with the user first and clarify all ambiguities before proceeding. Do NOT start implementation when requirements are unclear.
- After modifying code, the agent MUST check whether requirements documents, design documents, UI/UX specifications, test case design documents, usage manuals, and README.md remain consistent with the code. If inconsistencies are found, the agent MUST update the documents to match the code.
- Use `tools/generate_ui_sketches.py` to generate or update UI/UX wireframe sketches. Re-run this script after any UI-related changes to keep the sketches in sync with the implementation.
- UI/UX wireframe sketches under `documents/ui-ux/` MUST be organized by module and sub-module hierarchy. Each module gets its own directory; sub-modules are nested as sub-directories reflecting the parent-child relationship (e.g., `solution-management/robots/`, `artifact-management/`).
- After writing code, check code formatting and eliminate warnings and unused imports.
- When creating, modifying, or deleting a backend task resolver (files under `src/backend/src/tasks/`, excluding mock tasks), you MUST update `documents/design/backend_task_design.md` to keep it consistent. Each task entry includes: functional overview, input parameters, output parameters, and notes.

### 9.1 Document Synchronization After Code Changes

After any non-trivial code change (feature addition, modification, deletion, refactoring), the agent MUST:

1. **Check for document consistency**: Review the following document categories against the changed code:
   - `documents/requirements/` — requirement specifications
   - `documents/design/` — software design documents
   - `documents/ui-ux/` — UI/UX wireframe sketches
   - `documents/test/` — test case design documents
   - `README.md` — project overview and usage manual

2. **Update inconsistent documents**: If any document is found to be out of sync with the code (e.g., describes removed functionality, lacks new features, has incorrect API specs, or references outdated behavior), the agent MUST update that document to reflect the current code state.

3. **Sync test code**: Ensure unit tests (`src/backend/src/test.ts` etc.) and E2E tests (`src/e2e-test/tests/`) cover the changed behavior. Add new tests for new functionality, update existing tests for changed behavior, and remove tests for removed functionality.

4. **E2E test update scope**: When test cases in `documents/test/` change, the corresponding E2E test specs in `src/e2e-test/tests/` MUST be updated to match. E2E test case IDs (e.g., `TC-E2E-SOL-001`) should map to documented test cases.

---

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues, managed via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — root `CONTEXT.md` + `docs/adr/`. See `docs/agents/domain.md`.
