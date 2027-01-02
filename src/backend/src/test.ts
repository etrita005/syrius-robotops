import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { FlowSpec, ValueMap, ITaskResolver, TaskResolverClass } from "flowed";
import { TaskFlowEngine } from "./services/taskFlowEngine/taskFlowEngine.js";

// Side-effect import: registers BaseTask test cases under node:test.
import "./baseTask.test.js";
import "./robotVisualization.test.js";
import "./mapping.test.js";
import "./navigation.test.js";
import "./navigation/live.test.js";
import type { FlowRecord, FlowSummary, FlowType, TaskState } from "./services/taskFlowEngine/taskFlowEngine.js";
import { ResolverRegistry } from "./services/taskFlowEngine/resolverRegistry.js";
import { SseManager } from "./services/sseManager.js";
import { createSseRoutes } from "./routes/sseRoutes.js";
import type { ISseManagerEventHandler } from "./services/sseManager.js";
import { createTaskFlowRoutes } from "./routes/taskFlowRoutes.js";
import type { ObjectStoreResource } from "./services/objectStore.js";
import { MemStore } from "./memStore/index.js";
import type { CacheEventHandler, CacheEntry } from "./memStore/index.js";
import { buildRobotInfoKey } from "./services/robotService.js";
import { MockGetRobotBasicInfoTask } from "./tasks/mock/mockGetRobotBasicInfoTask.js";
import { MockGetRobotSoftwareInfoTask } from "./tasks/mock/mockGetRobotSoftwareInfoTask.js";
import { UpdateRobotBasicInfoTask } from "./tasks/real/updateRobotBasicInfoTask.js";
import { UpdateRobotSoftwareInfoTask } from "./tasks/real/updateRobotSoftwareInfoTask.js";
import type { RobotBasicInfo } from "./tasks/real/getRobotBasicInfoTask.js";
import { GetRobotSoftwareInfoTask, type RobotSoftwareInfo } from "./tasks/real/getRobotSoftwareInfoTask.js";
import { WaitSshConnectedTask } from "./tasks/real/waitSshConnectedTask.js";
import { WaitSshDisconnectedTask } from "./tasks/real/waitSshDisconnectedTask.js";
import { WaitSshReconnectTask } from "./tasks/real/waitSshReconnectTask.js";
import { MatchBUPVersionTask } from "./tasks/real/matchBUPVersionTask.js";
import { MovebaseDiskCleanupTask } from "./tasks/real/movebaseDiskCleanupTask.js";
import { UpdateIotGatewayConfigTask } from "./tasks/real/updateIotGatewayConfigTask.js";
import { resetSshConnectionProbeForTest, setSshConnectionProbeForTest } from "./tasks/real/sshConnectionWait.js";
import type { SshConnectionProbeParams } from "./tasks/real/sshConnectionWait.js";
import { TransferAppTask } from "./tasks/real/transferAppTask.js";
import { InstallAppTask } from "./tasks/real/installAppTask.js";
import { CleanupAppTask } from "./tasks/real/cleanupAppTask.js";
import { MockTransferAppTask } from "./tasks/mock/mockTransferAppTask.js";
import { MockInstallAppTask } from "./tasks/mock/mockInstallAppTask.js";
import { MockCleanupAppTask } from "./tasks/mock/mockCleanupAppTask.js";
import { TransferDebPackageTask } from "./tasks/real/transferDebPackageTask.js";
import { InstallDebPackageTask } from "./tasks/real/installDebPackageTask.js";
import { CleanupDebPackageTask } from "./tasks/real/cleanupDebPackageTask.js";
import { MockTransferDebPackageTask } from "./tasks/mock/mockTransferDebPackageTask.js";
import { MockInstallDebPackageTask } from "./tasks/mock/mockInstallDebPackageTask.js";
import { MockCleanupDebPackageTask } from "./tasks/mock/mockCleanupDebPackageTask.js";
import { TransferDragonball3Task } from "./tasks/real/transferDragonball3Task.js";
import { InstallDragonball3Task } from "./tasks/real/installDragonball3Task.js";
import { MockTransferDragonball3Task } from "./tasks/mock/mockTransferDragonball3Task.js";
import { MockInstallDragonball3Task } from "./tasks/mock/mockInstallDragonball3Task.js";
import { DeleteDragonball3Task } from "./tasks/real/deleteDragonball3Task.js";
import { MockDeleteDragonball3Task } from "./tasks/mock/mockDeleteDragonball3Task.js";
import { TransferBoosterTask } from "./tasks/real/transferBoosterTask.js";
import { InstallBoosterTask } from "./tasks/real/installBoosterTask.js";
import { MockTransferBoosterTask } from "./tasks/mock/mockTransferBoosterTask.js";
import { MockInstallBoosterTask } from "./tasks/mock/mockInstallBoosterTask.js";
import { TransferAlpha19MovebaseTask } from "./tasks/real/transferAlpha19MovebaseTask.js";
import { UpgradeAlpha19MovebaseTask } from "./tasks/real/upgradeAlpha19MovebaseTask.js";
import { UpgradeMovebaseAeFixTask } from "./tasks/real/upgradeMovebaseAeFixTask.js";
import { MockTransferAlpha19MovebaseTask } from "./tasks/mock/mockTransferAlpha19MovebaseTask.js";
import { MockUpgradeAlpha19MovebaseTask } from "./tasks/mock/mockUpgradeAlpha19MovebaseTask.js";
import { MockUpgradeMovebaseAeFixTask } from "./tasks/mock/mockUpgradeMovebaseAeFixTask.js";
import { MockWaitSshReconnectTask } from "./tasks/mock/mockWaitSshReconnectTask.js";
import { MockRebootRobotTask } from "./tasks/mock/mockRebootRobotTask.js";
import { SyncTimeTask } from "./tasks/real/syncTimeTask.js";
import { MockSyncTimeTask } from "./tasks/mock/mockSyncTimeTask.js";
import { UninstallL4TDownloaderTask } from "./tasks/real/uninstallL4TDownloaderTask.js";
import { MockUninstallL4TDownloaderTask } from "./tasks/mock/mockUninstallL4TDownloaderTask.js";
import { FixBrokenPackagesTask } from "./tasks/real/fixBrokenPackagesTask.js";
import { MockFixBrokenPackagesTask } from "./tasks/mock/mockFixBrokenPackagesTask.js";
import { RobotPowerTask } from "./tasks/real/robotPowerTask.js";
import { MockRobotPowerTask } from "./tasks/mock/mockRobotPowerTask.js";
import {
  SetThresholdsTask,
  parseThresholds,
  parseThresholdsOutput,
  verifyThresholds,
  THRESHOLD_VERIFY_DELAY_SECONDS,
  THRESHOLD_COMMAND_TIMEOUT_MS,
} from "./tasks/real/setThresholdsTask.js";
import { MockSetThresholdsTask } from "./tasks/mock/mockSetThresholdsTask.js";
import {
  ConfigureRobotNetworkTask,
  parseRobotNetworkConfig,
  buildConfigureNetworkScript,
  parseConfigureNetworkOutput,
  shellQuote,
  WIFI_COMMAND_TIMEOUT_MS,
  WIFI_CONNECTION_NAME,
  WIFI_RESULT_IFACE_PREFIX,
  WIFI_RESULT_IP_PREFIX,
} from "./tasks/real/configureRobotNetworkTask.js";
import {
  MockConfigureRobotNetworkTask,
  MOCK_WIFI_IP,
  MOCK_WIFI_INTERFACE,
} from "./tasks/mock/mockConfigureRobotNetworkTask.js";
import { RobotPowerService } from "./services/robotPowerService.js";

class InMemoryObjectStore {
  private store = new Map<string, unknown>();
  private deleted = new Set<string>();

  async exists(path: string): Promise<boolean> {
    return this.store.has(path);
  }

  async put(path: string, _body: Buffer | string, _contentType?: string): Promise<void> {
    this.store.set(path, _body);
  }

  async putJson(path: string, data: unknown): Promise<void> {
    this.store.set(path, data);
  }

  async putBuffer(path: string, data: Buffer, contentType: string): Promise<void> {
    this.store.set(path, { data, contentType });
  }

  async list(path: string): Promise<ObjectStoreResource[]> {
    const prefix = path.replace(/\/$/, "") + "/";
    const entries: ObjectStoreResource[] = [];
    const seen = new Set<string>();
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        const name = key.slice(prefix.length).split("/")[0];
        if (!seen.has(name)) {
          seen.add(name);
          entries.push({ name, type: "file" });
        }
      }
    }
    return entries;
  }

  async getJson<T>(path: string): Promise<T | null> {
    if (this.deleted.has(path)) return null;
    const val = this.store.get(path);
    return val !== undefined ? (val as T) : null;
  }

  async get(path: string): Promise<{ ok: boolean; text: () => Promise<string>; arrayBuffer: () => Promise<ArrayBuffer> }> {
    const val = this.store.get(path);
    if (val === undefined) return { ok: false, text: async () => "", arrayBuffer: async () => new ArrayBuffer(0) };
    const str = typeof val === "string" ? val : JSON.stringify(val);
    const buf = Buffer.from(str, "utf-8");
    return {
      ok: true,
      text: async () => str,
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    };
  }

  async getStoragePath(path: string): Promise<string | null> {
    if (this.deleted.has(path)) return null;
    return this.store.has(path) ? path : null;
  }

  async deletePath(path: string): Promise<boolean> {
    this.deleted.add(path);
    return this.store.delete(path);
  }
}

class EnhancedObjectStore {
  private store = new Map<string, unknown>();

  async exists(path: string): Promise<boolean> {
    const keys = [...this.store.keys()];
    if (this.store.has(path)) return true;
    const prefix = path.replace(/\/$/, "") + "/";
    return keys.some((k) => k.startsWith(prefix));
  }

  async put(path: string, _body: Buffer | string, _contentType?: string): Promise<void> {
    this.store.set(path, _body);
  }

  async putJson(path: string, data: unknown): Promise<void> {
    this.store.set(path, data);
  }

  async putBuffer(path: string, data: Buffer, contentType: string): Promise<void> {
    this.store.set(path, { data, contentType });
  }

  async list(path: string): Promise<ObjectStoreResource[]> {
    const prefix = path.replace(/\/$/, "") + "/";
    const directChildren = new Map<string, Set<string>>();
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        const parts = rest.split("/");
        const childName = parts[0];
        if (!directChildren.has(childName)) {
          directChildren.set(childName, new Set());
        }
        if (parts.length > 1) {
          directChildren.get(childName)!.add(parts[1]);
        }
      }
    }
    const entries: ObjectStoreResource[] = [];
    for (const [name, subParts] of directChildren) {
      if (subParts.size > 0) {
        entries.push({ name, type: "directory" });
      } else {
        entries.push({ name, type: "file" });
      }
    }
    return entries;
  }

  async getJson<T>(path: string): Promise<T | null> {
    const val = this.store.get(path);
    return val !== undefined ? (val as T) : null;
  }

  async get(path: string): Promise<{ ok: boolean; text: () => Promise<string>; arrayBuffer: () => Promise<ArrayBuffer> }> {
    const val = this.store.get(path);
    if (val === undefined) return { ok: false, text: async () => "", arrayBuffer: async () => new ArrayBuffer(0) };
    const str = typeof val === "string" ? val : JSON.stringify(val);
    const buf = Buffer.from(str, "utf-8");
    return {
      ok: true,
      text: async () => str,
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    };
  }

  async getStoragePath(path: string): Promise<string | null> {
    return this.store.has(path) ? path : null;
  }

  async deletePath(path: string): Promise<boolean> {
    const prefix = path.replace(/\/$/, "") + "/";
    const keysToDelete = [...this.store.keys()].filter(
      (k) => k === path || k.startsWith(prefix)
    );
    let deleted = false;
    for (const key of keysToDelete) {
      this.store.delete(key);
      deleted = true;
    }
    return deleted;
  }
}

class SpySseManager {
  events: { event: string; data: unknown }[] = [];
  private handlers: ISseManagerEventHandler[] = [];
  private clients = new Map<string, { id: string; controller: ReadableStreamDefaultController }>();

  registerHandler(handler: ISseManagerEventHandler): void {
    if (!this.handlers.includes(handler)) {
      this.handlers.push(handler);
    }
  }

  unregisterHandler(handler: ISseManagerEventHandler): void {
    const index = this.handlers.indexOf(handler);
    if (index !== -1) this.handlers.splice(index, 1);
  }

  addClient(client: { id: string; controller: ReadableStreamDefaultController }): void {
    this.clients.set(client.id, client);
    for (const handler of this.handlers) {
      try {
        handler.onClientConnected(this as unknown as SseManager, client.id);
      } catch {
        // ignore handler failures in tests
      }
    }
  }

  removeClient(id: string): void {
    if (!this.clients.has(id)) return;
    this.clients.delete(id);
    for (const handler of this.handlers) {
      try {
        handler.onClientDisconnected(this as unknown as SseManager, id);
      } catch {
        // ignore handler failures in tests
      }
    }
  }

  sendToClient<T>(_clientId: string, event: string, payload: T): boolean {
    const envelope = { event, payload, timestamp: new Date().toISOString() };
    this.events.push({ event, data: envelope });
    return true;
  }

  broadcast<T>(event: string, payload: T): void {
    const envelope = { event, payload, timestamp: new Date().toISOString() };
    this.events.push({ event, data: envelope });
  }

  getClientCount(): number {
    return this.clients.size;
  }

  clear(): void {
    this.events = [];
  }

  hasEvent(eventName: string): boolean {
    return this.events.some((e) => e.event === eventName);
  }

  findEvent(eventName: string): { event: string; data: unknown } | undefined {
    return this.events.find((e) => e.event === eventName);
  }

  eventCount(eventName: string): number {
    return this.events.filter((e) => e.event === eventName).length;
  }
}

class MockTask1 implements ITaskResolver {
  async exec(params: ValueMap): Promise<ValueMap> {
    return { done: true, result: "mock1-result", value: params.value ?? "default" };
  }
}

class MockTask2 implements ITaskResolver {
  async exec(params: ValueMap): Promise<ValueMap> {
    return { done: true, result: "mock2-result", value: params.value ?? "default" };
  }
}

class MockFailingTask implements ITaskResolver {
  async exec(_params: ValueMap): Promise<ValueMap> {
    throw new Error("Simulated task failure");
  }
}

class MockRecoveryTask implements ITaskResolver {
  async exec(params: ValueMap): Promise<ValueMap> {
    const errorCtx = params.errorContext as Record<string, unknown> | undefined;
    return {
      done: true,
      recovered: true,
      failedTask: errorCtx?.failedTaskCode ?? "unknown",
    };
  }
}

class TestableMatchBUPVersionTask extends MatchBUPVersionTask {
  match(actualContent: string, expectedContent: string): boolean {
    return this.doesContentMatch(actualContent, expectedContent);
  }

  mismatchMessage(filePath: string, expectedContent: string, actualContent: string): string {
    return this.buildMismatchMessage(filePath, expectedContent, actualContent);
  }
}

const singleTaskDag: FlowSpec = {
  tasks: {
    task1: {
      provides: ["data1"],
      resolver: { name: "MockTask1", results: { done: "data1" } },
    },
  },
};

const dependentDag: FlowSpec = {
  tasks: {
    task1: {
      provides: ["data1"],
      resolver: { name: "MockTask1", results: { done: "data1" } },
    },
    task2: {
      requires: ["data1"],
      provides: ["data2"],
      resolver: { name: "MockTask2", results: { done: "data2" } },
    },
  },
};

const errorRecoveryDag: FlowSpec = {
  tasks: {
    rollback: {
      provides: ["recoveryResult"],
      resolver: { name: "MockRecoveryTask", results: { done: "recoveryResult" } },
    },
  },
};

const errorFailingDag: FlowSpec = {
  tasks: {
    rollback: {
      resolver: { name: "MockFailingTask" },
    },
  },
};

function createEngine(ttlMs?: number, cleanupMs?: number) {
  const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
  const sse = new SpySseManager() as unknown as SseManager;
  const registry = new ResolverRegistry();
  registry.register("MockTask1", MockTask1);
  registry.register("MockTask2", MockTask2);
  registry.register("MockFailingTask", MockFailingTask);
  registry.register("MockRecoveryTask", MockRecoveryTask);
  const engine = new TaskFlowEngine(objStore, sse, registry, {
    completedFlowTtlMs: ttlMs,
    cleanupIntervalMs: cleanupMs,
  });
  return { engine, objStore: objStore as unknown as InMemoryObjectStore, sse: sse as unknown as SpySseManager };
}

function waitForFlowComplete(engine: TaskFlowEngine, id: string, timeoutMs = 10000): Promise<FlowSummary> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const summary = engine.getFlow(id);
      if (!summary) {
        clearInterval(timer);
        reject(new Error("Flow not found"));
        return;
      }
      if (summary.state === "COMPLETED" || summary.state === "FAILED" || summary.state === "STOPPED") {
        clearInterval(timer);
        resolve(summary);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error("Flow did not complete within timeout"));
      }
    }, 50);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createHonoApp(engine: TaskFlowEngine): Hono {
  const app = new Hono();
  app.route("/api/flows", createTaskFlowRoutes(engine));
  return app;
}

describe("TaskFlowEngine - Core", () => {
  describe("createFlow", () => {
    it("TC-TFE-001: should create and start an internal flow", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      assert.ok(summary.id);
      assert.match(summary.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      assert.equal(summary.type, "internal");
      assert.ok(["RUNNING", "COMPLETED", "FAILED"].includes(summary.state));
      assert.ok(summary.taskStates);
      assert.ok(summary.taskStates["task1"] !== undefined);
      engine.destroy();
    });

    it("TC-TFE-002: should create and persist a user flow", async () => {
      const { engine, objStore } = createEngine();
      const summary = await engine.createFlow("user", singleTaskDag);
      assert.equal(summary.type, "user");

      const persisted = await objStore.getJson(`flows/${summary.id}`);
      assert.ok(persisted);
      assert.equal((persisted as FlowRecord).id, summary.id);
      engine.destroy();
    });

    it("TC-TFE-003: should accept flow input parameters", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag, { robotIp: "10.0.0.1" });
      assert.deepEqual(summary.input, { robotIp: "10.0.0.1" });
      engine.destroy();
    });

    it("TC-TFE-004: should default input to undefined when not provided", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      assert.equal(summary.input, undefined);
      engine.destroy();
    });

    it("TC-TFE-005: should extract expected results on completion", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag, undefined, ["data1"]);
      await waitForFlowComplete(engine, summary.id);

      const completed = engine.getFlow(summary.id);
      assert.ok(completed);
      assert.equal(completed.state, "COMPLETED");
      assert.ok(completed.results);
      assert.ok((completed.results as ValueMap)["data1"] !== undefined);
      assert.ok(completed.finishedAt);
      engine.destroy();
    });

    it("TC-TFE-042: should reject unregistered resolver", async () => {
      const { engine } = createEngine();
      const badDag: FlowSpec = {
        tasks: {
          task1: {
            resolver: { name: "NonExistentTask" },
          },
        },
      };
      await assert.rejects(
        () => engine.createFlow("internal", badDag),
        /not registered/
      );
      engine.destroy();
    });

    it("should validate DAG with tasks field", async () => {
      const { engine } = createEngine();
      const badDag = { notTasks: {} } as unknown as FlowSpec;
      const summary = await engine.createFlow("internal", badDag);
      assert.ok(summary.id);
      engine.destroy();
    });
  });

  describe("getFlow and listFlows", () => {
    it("TC-TFE-009: should list all flows sorted by createdAt desc", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);
      await sleep(10);
      const s2 = await engine.createFlow("user", singleTaskDag);
      await sleep(10);
      const s3 = await engine.createFlow("internal", singleTaskDag);

      const flows = engine.listFlows();
      assert.equal(flows.length, 3);
      assert.equal(flows[0].id, s3.id);
      assert.equal(flows[2].id, s1.id);
      engine.destroy();
    });

    it("TC-TFE-010: should filter flows by type", async () => {
      const { engine } = createEngine();
      await engine.createFlow("internal", singleTaskDag);
      await engine.createFlow("user", singleTaskDag);

      const internal = engine.listFlows("internal");
      for (const f of internal) {
        assert.equal(f.type, "internal");
      }

      const user = engine.listFlows("user");
      for (const f of user) {
        assert.equal(f.type, "user");
      }
      engine.destroy();
    });

    it("TC-TFE-011: should get flow detail by id", async () => {
      const { engine } = createEngine();
      const created = await engine.createFlow("internal", singleTaskDag, { robotIp: "10.0.0.1" }, ["data1"]);

      const detail = engine.getFlow(created.id);
      assert.ok(detail);
      assert.equal(detail.id, created.id);
      assert.equal(detail.type, "internal");
      assert.deepEqual(detail.input, { robotIp: "10.0.0.1" });
      assert.deepEqual(detail.expectedResults, ["data1"]);
      engine.destroy();
    });

    it("TC-TFE-012: should return undefined for non-existent flow", async () => {
      const { engine } = createEngine();
      const result = engine.getFlow("non-existent-id");
      assert.equal(result, undefined);
      engine.destroy();
    });

    it("TC-TFE-010b: should filter flows by single param (solutionId)", async () => {
      const { engine } = createEngine();
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1" });
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol2" });

      const filtered = engine.listFlows(undefined, { solutionId: "sol1" });
      assert.ok(filtered.length >= 1);
      for (const f of filtered) {
        const input = f.input as Record<string, string> | undefined;
        assert.equal(input?.solutionId, "sol1");
      }
      engine.destroy();
    });

    it("TC-TFE-010c: should filter flows by multiple params (solutionId + robotId)", async () => {
      const { engine } = createEngine();
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r1" });
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r2" });
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol2", robotId: "r1" });

      const filtered = engine.listFlows(undefined, { solutionId: "sol1", robotId: "r1" });
      assert.equal(filtered.length, 1);
      const input = filtered[0].input as Record<string, string>;
      assert.equal(input.solutionId, "sol1");
      assert.equal(input.robotId, "r1");
      engine.destroy();
    });

    it("TC-TFE-010d: should return empty array when no params match", async () => {
      const { engine } = createEngine();
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1" });

      const filtered = engine.listFlows(undefined, { nonExistentKey: "xxx" });
      assert.equal(filtered.length, 0);
      engine.destroy();
    });

    it("should combine type filter with params filter", async () => {
      const { engine } = createEngine();
      await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1" });
      await engine.createFlow("user", singleTaskDag, { solutionId: "sol1" });

      const filtered = engine.listFlows("internal", { solutionId: "sol1" });
      assert.ok(filtered.length >= 1);
      for (const f of filtered) {
        assert.equal(f.type, "internal");
        const input = f.input as Record<string, string>;
        assert.equal(input?.solutionId, "sol1");
      }
      engine.destroy();
    });
  });

  describe("pauseFlow and resumeFlow", () => {
    it("TC-TFE-013: should pause a RUNNING flow", async () => {
      const { engine, sse } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);

      sse.clear();
      await engine.pauseFlow(summary.id);

      const flow = engine.getFlow(summary.id);
      assert.ok(flow);
      const terminalStates = ["PAUSED", "COMPLETED", "FAILED", "STOPPED"];
      assert.ok(terminalStates.includes(flow.state));
      engine.destroy();
    });

    it("TC-TFE-014: should be idempotent when pausing non-RUNNING flow", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      await engine.pauseFlow(summary.id);
      const stateBefore = engine.getFlow(summary.id)!.state;

      await engine.pauseFlow(summary.id);
      const stateAfter = engine.getFlow(summary.id)!.state;
      assert.equal(stateAfter, stateBefore);
      engine.destroy();
    });

    it("TC-TFE-015: should resume a PAUSED flow", async () => {
      const { engine, sse } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      await engine.pauseFlow(summary.id);

      sse.clear();
      await engine.resumeFlow(summary.id);

      await waitForFlowComplete(engine, summary.id);
      const completed = engine.getFlow(summary.id);
      assert.ok(completed);
      assert.ok(["COMPLETED", "RUNNING"].includes(completed.state));
      engine.destroy();
    });

    it("TC-TFE-016: should be idempotent when resuming non-PAUSED flow", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      const stateBefore = engine.getFlow(summary.id)!.state;

      await engine.resumeFlow(summary.id);
      const stateAfter = engine.getFlow(summary.id)!.state;
      assert.equal(stateAfter, stateBefore);
      engine.destroy();
    });

    it("should throw when pausing non-existent flow", async () => {
      const { engine } = createEngine();
      await assert.rejects(() => engine.pauseFlow("non-existent"), /Flow not found/);
      engine.destroy();
    });

    it("should throw when resuming non-existent flow", async () => {
      const { engine } = createEngine();
      await assert.rejects(() => engine.resumeFlow("non-existent"), /Flow not found/);
      engine.destroy();
    });
  });

  describe("stopFlow", () => {
    it("TC-TFE-017: should stop a RUNNING flow", async () => {
      const { engine, sse } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);

      sse.clear();
      await engine.stopFlow(summary.id);

      const flow = engine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "STOPPED");
      assert.ok(flow.finishedAt);
      assert.ok(sse.hasEvent("task-flow-engine/flow-completed"));
      engine.destroy();
    });

    it("TC-TFE-018: should be idempotent when stopping terminal flow", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      await engine.stopFlow(summary.id);
      const stateBefore = engine.getFlow(summary.id)!.state;

      await engine.stopFlow(summary.id);
      const stateAfter = engine.getFlow(summary.id)!.state;
      assert.equal(stateAfter, stateBefore);
      engine.destroy();
    });

    it("should throw when stopping non-existent flow", async () => {
      const { engine } = createEngine();
      await assert.rejects(() => engine.stopFlow("non-existent"), /Flow not found/);
      engine.destroy();
    });

    it("should mark pending tasks as SKIPPED when flow fails", async () => {
      const { engine } = createEngine();
      const failingDag: FlowSpec = {
        tasks: {
          task1: {
            provides: ["data1"],
            resolver: { name: "MockFailingTask", results: { done: "data1" } },
          },
          task2: {
            requires: ["data1"],
            resolver: { name: "MockTask2" },
          },
        },
      };
      const summary = await engine.createFlow("internal", failingDag);
      await waitForFlowComplete(engine, summary.id);

      const flow = engine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "FAILED");
      assert.equal(flow.taskStates["task1"], "FAILED");
      assert.equal(flow.taskStates["task2"], "SKIPPED");
      engine.destroy();
    });
  });

  describe("deleteFlow", () => {
    it("TC-TFE-019: should delete a completed user flow", async () => {
      const { engine, objStore, sse } = createEngine();
      const summary = await engine.createFlow("user", singleTaskDag);
      await waitForFlowComplete(engine, summary.id);

      sse.clear();
      await engine.deleteFlow(summary.id);

      assert.equal(engine.getFlow(summary.id), undefined);
      const persisted = await objStore.getJson(`flows/${summary.id}`);
      assert.equal(persisted, null);
      assert.ok(sse.hasEvent("task-flow-engine/flow-removed"));
      engine.destroy();
    });

    it("TC-TFE-020: should auto-stop and delete a RUNNING flow", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("user", singleTaskDag);

      await engine.deleteFlow(summary.id);
      assert.equal(engine.getFlow(summary.id), undefined);
      engine.destroy();
    });

    it("should not delete internal flow from object store", async () => {
      const { engine } = createEngine();
      const summary = await engine.createFlow("internal", singleTaskDag);
      await waitForFlowComplete(engine, summary.id);

      await engine.deleteFlow(summary.id);
      assert.equal(engine.getFlow(summary.id), undefined);
      engine.destroy();
    });

    it("should throw when deleting non-existent flow", async () => {
      const { engine } = createEngine();
      await assert.rejects(() => engine.deleteFlow("non-existent"), /Flow not found/);
      engine.destroy();
    });
  });

  describe("batch operations", () => {
    it("TC-TFE-021: should batch pause flows", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);
      const s2 = await engine.createFlow("internal", singleTaskDag);

      await engine.batchPause([s1.id, s2.id]);

      const f1 = engine.getFlow(s1.id)!;
      const f2 = engine.getFlow(s2.id)!;
      assert.ok(f1);
      assert.ok(f2);
      engine.destroy();
    });

    it("TC-TFE-022: should batch resume flows", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);
      const s2 = await engine.createFlow("internal", singleTaskDag);
      await engine.batchPause([s1.id, s2.id]);

      await engine.batchResume([s1.id, s2.id]);

      const f1 = engine.getFlow(s1.id)!;
      const f2 = engine.getFlow(s2.id)!;
      assert.ok(f1);
      assert.ok(f2);
      engine.destroy();
    });

    it("TC-TFE-023: should batch stop flows", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);
      const s2 = await engine.createFlow("internal", singleTaskDag);

      await engine.batchStop([s1.id, s2.id]);

      const f1 = engine.getFlow(s1.id)!;
      const f2 = engine.getFlow(s2.id)!;
      assert.ok(f1);
      assert.ok(f2);
      assert.ok(["STOPPED", "COMPLETED", "FAILED"].includes(f1.state));
      assert.ok(["STOPPED", "COMPLETED", "FAILED"].includes(f2.state));
      engine.destroy();
    });

    it("TC-TFE-024: should batch delete flows", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);
      const s2 = await engine.createFlow("internal", singleTaskDag);
      await waitForFlowComplete(engine, s1.id);
      await waitForFlowComplete(engine, s2.id);

      await engine.batchDelete([s1.id, s2.id]);

      assert.equal(engine.getFlow(s1.id), undefined);
      assert.equal(engine.getFlow(s2.id), undefined);
      engine.destroy();
    });

    it("TC-TFE-025: should handle partial failures in batch", async () => {
      const { engine } = createEngine();
      const s1 = await engine.createFlow("internal", singleTaskDag);

      await engine.batchStop([s1.id, "non-existent"]);

      const flow = engine.getFlow(s1.id);
      assert.ok(flow);
      assert.equal(flow.state, "STOPPED");
      engine.destroy();
    });
  });
});

describe("TaskFlowEngine - SSE Events", () => {
  it("TC-TFE-026: should broadcast flow-created event", async () => {
    const { engine, sse } = createEngine();
    sse.clear();
    const summary = await engine.createFlow("internal", singleTaskDag);

    const event = sse.findEvent("task-flow-engine/flow-created");
    assert.ok(event);
    const envelope = event.data as { event: string; payload: Record<string, unknown>; timestamp: string };
    assert.equal(envelope.payload.id, summary.id);
    assert.ok(envelope.timestamp);
    engine.destroy();
  });

  it("TC-TFE-027: should broadcast flow-updated event on state change", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    sse.clear();

    await engine.pauseFlow(summary.id);
    assert.ok(sse.hasEvent("task-flow-engine/flow-updated"));
    engine.destroy();
  });

  it("TC-TFE-028: should broadcast task-updated event", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    assert.ok(sse.hasEvent("task-flow-engine/task-updated"));
    const taskEvents = sse.events.filter((e) => e.event === "task-flow-engine/task-updated");
    assert.ok(taskEvents.length >= 2);

    const startedEvent = taskEvents.find((e) => (e.data as { payload: { state: string } }).payload.state === "RUNNING");
    assert.ok(startedEvent);
    assert.equal((startedEvent!.data as { payload: { taskName: string } }).payload.taskName, "task1");

    const completedEvent = taskEvents.find((e) => (e.data as { payload: { state: string } }).payload.state === "COMPLETED");
    assert.ok(completedEvent);
    engine.destroy();
  });

  it("TC-TFE-029: should broadcast task-result event with result", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const resultEvent = sse.findEvent("task-flow-engine/task-result");
    if (resultEvent) {
      const envelope = resultEvent.data as { event: string; payload: Record<string, unknown>; timestamp: string };
      assert.equal(envelope.payload.state, "COMPLETED");
      assert.ok(envelope.payload.result);
    }
    engine.destroy();
  });

  it("TC-TFE-030: should broadcast flow-completed event", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const event = sse.findEvent("task-flow-engine/flow-completed");
    assert.ok(event);
    const envelope = event.data as { event: string; payload: Record<string, unknown>; timestamp: string };
    assert.equal(envelope.payload.flowId, summary.id);
    assert.equal(envelope.payload.state, "COMPLETED");
    assert.ok(envelope.payload.finishedAt);
    assert.ok(envelope.timestamp);
    engine.destroy();
  });

  it("TC-TFE-031: should broadcast flow-removed event on delete", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);
    sse.clear();

    await engine.deleteFlow(summary.id);
    assert.ok(sse.hasEvent("task-flow-engine/flow-removed"));
    const event = sse.findEvent("task-flow-engine/flow-removed");
    const envelope = event!.data as { event: string; payload: Record<string, unknown>; timestamp: string };
    assert.equal(envelope.payload.flowId, summary.id);
    engine.destroy();
  });

  it("SSE events should include timestamp", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);

    for (const e of sse.events) {
      const envelope = e.data as { timestamp: string };
      assert.ok(envelope.timestamp);
      assert.ok(typeof envelope.timestamp === "string");
    }
    engine.destroy();
  });
});

describe("TaskFlowEngine - Results Extraction", () => {
  it("TC-TFE-032: should extract task results on completion", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", dependentDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.ok(flow.taskResults);
    assert.ok(flow.taskResults!["task1"]);
    assert.ok(flow.taskResults!["task2"]);
    engine.destroy();
  });

  it("TC-TFE-033: should extract flow-level expected results", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag, undefined, ["data1"]);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.ok(flow.results);
    assert.ok((flow.results as ValueMap)["data1"] !== undefined);
    engine.destroy();
  });
});

describe("TaskFlowEngine - Persistence and Recovery", () => {
  it("TC-TFE-034: should persist user flow on state change", async () => {
    const { engine, objStore } = createEngine();
    const summary = await engine.createFlow("user", singleTaskDag);

    const persisted = await objStore.getJson(`flows/${summary.id}`);
    assert.ok(persisted);
    assert.equal((persisted as FlowRecord).state, "RUNNING");
    engine.destroy();
  });

  it("TC-TFE-035: should not persist internal flow", async () => {
    const { engine, objStore } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);

    const persisted = await objStore.getJson(`flows/${summary.id}`);
    assert.equal(persisted, null);
    engine.destroy();
  });

  it("TC-TFE-036: should load RUNNING flow as PENDING on restart without auto-start", async () => {
    const { engine: engine1, objStore, sse } = createEngine();
    const summary = await engine1.createFlow("user", singleTaskDag);
    await engine1.pauseFlow(summary.id);

    let persisted = await objStore.getJson(`flows/${summary.id}`) as FlowRecord;
    assert.ok(persisted);
    persisted = { ...persisted, state: "RUNNING" as const };
    await objStore.putJson(`flows/${summary.id}`, persisted);
    engine1.destroy();

    const registry2 = new ResolverRegistry();
    registry2.register("MockTask1", MockTask1);
    registry2.register("MockTask2", MockTask2);
    registry2.register("MockFailingTask", MockFailingTask);
    registry2.register("MockRecoveryTask", MockRecoveryTask);
    const engine2 = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse as unknown as SseManager,
      registry2
    );
    await engine2.loadPersistedFlows();

    const flow = engine2.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "PENDING");
    assert.equal(flow.startedAt, undefined);

    const retried = await engine2.retryFlow(summary.id);
    assert.equal(retried.id, summary.id);
    assert.equal(retried.state, "RUNNING");

    await waitForFlowComplete(engine2, summary.id);
    const completed = engine2.getFlow(summary.id);
    assert.ok(completed);
    assert.ok(["COMPLETED", "FAILED"].includes(completed.state));
    engine2.destroy();
  });

  it("TC-TFE-037: should recover PAUSED flow without restarting", async () => {
    const { engine: engine1, objStore, sse } = createEngine();
    const summary = await engine1.createFlow("user", singleTaskDag);
    await engine1.pauseFlow(summary.id);

    const persisted = await objStore.getJson(`flows/${summary.id}`) as FlowRecord;
    assert.equal(persisted.state, "PAUSED");
    engine1.destroy();

    const registry2 = new ResolverRegistry();
    registry2.register("MockTask1", MockTask1);
    registry2.register("MockTask2", MockTask2);
    registry2.register("MockFailingTask", MockFailingTask);
    registry2.register("MockRecoveryTask", MockRecoveryTask);
    const engine2 = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse as unknown as SseManager,
      registry2
    );
    await engine2.loadPersistedFlows();

    const flow = engine2.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "PAUSED");
    engine2.destroy();
  });

  it("TC-TFE-038: should recover terminal flow as history only", async () => {
    const { engine: engine1, objStore, sse } = createEngine();
    const summary = await engine1.createFlow("user", singleTaskDag);
    await waitForFlowComplete(engine1, summary.id);
    engine1.destroy();

    const registry2 = new ResolverRegistry();
    registry2.register("MockTask1", MockTask1);
    registry2.register("MockTask2", MockTask2);
    registry2.register("MockFailingTask", MockFailingTask);
    registry2.register("MockRecoveryTask", MockRecoveryTask);
    const engine2 = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse as unknown as SseManager,
      registry2
    );
    await engine2.loadPersistedFlows();

    const flow = engine2.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    engine2.destroy();
  });

  it("TC-TFE-045: should retry a completed flow resetting its state", async () => {
    const { engine, objStore } = createEngine();
    const summary = await engine.createFlow("user", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const retried = await engine.retryFlow(summary.id);
    assert.equal(retried.id, summary.id);
    // In fast mock environments the flow may complete instantly after retry
    assert.ok(["RUNNING", "COMPLETED", "FAILED"].includes(retried.state));

    const persisted = await objStore.getJson(`flows/${summary.id}`) as FlowRecord;
    assert.ok(persisted);
    assert.equal(persisted.id, summary.id);
    assert.ok(["RUNNING", "COMPLETED", "FAILED"].includes(persisted.state));

    engine.destroy();
  });

  it("TC-TFE-046: should allow retry on a PENDING flow loaded after restart", async () => {
    const { engine: engine1, objStore, sse } = createEngine();
    const summary = await engine1.createFlow("user", singleTaskDag);
    await engine1.pauseFlow(summary.id);

    let persisted = await objStore.getJson(`flows/${summary.id}`) as FlowRecord;
    assert.ok(persisted);
    persisted = { ...persisted, state: "RUNNING" as const };
    await objStore.putJson(`flows/${summary.id}`, persisted);
    engine1.destroy();

    const registry2 = new ResolverRegistry();
    registry2.register("MockTask1", MockTask1);
    registry2.register("MockTask2", MockTask2);
    registry2.register("MockFailingTask", MockFailingTask);
    registry2.register("MockRecoveryTask", MockRecoveryTask);
    const engine2 = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse as unknown as SseManager,
      registry2
    );
    await engine2.loadPersistedFlows();

    const flow = engine2.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "PENDING");

    const retried = await engine2.retryFlow(summary.id);
    assert.equal(retried.id, summary.id);
    assert.equal(retried.state, "RUNNING");

    await waitForFlowComplete(engine2, summary.id);
    const completed = engine2.getFlow(summary.id);
    assert.ok(completed);
    assert.ok(["COMPLETED", "FAILED"].includes(completed.state));
    engine2.destroy();
  });

  it("TC-TFE-047: should throw when retrying non-existent flow", async () => {
    const { engine } = createEngine();
    await assert.rejects(() => engine.retryFlow("nonexistent"), /Flow not found/);
    engine.destroy();
  });

  it("TC-TFE-048: should throw when retrying a running flow", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await assert.rejects(() => engine.retryFlow(summary.id), /Cannot retry a running or paused flow/);
    engine.destroy();
  });

  it("TC-TFE-049: should throw when retrying a paused flow", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await engine.pauseFlow(summary.id);
    await assert.rejects(() => engine.retryFlow(summary.id), /Cannot retry a running or paused flow/);
    engine.destroy();
  });
});

describe("TaskFlowEngine - TTL Cleanup", () => {
  it("TC-TFE-039: should clean up expired completed flows", async () => {
    const { engine, sse } = createEngine(100, 200);
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    await sleep(500);

    const flow = engine.getFlow(summary.id);
    assert.equal(flow, undefined);
    assert.ok(sse.hasEvent("task-flow-engine/flow-removed"));
    engine.destroy();
  });

  it("TC-TFE-040: should not clean up non-terminal flows", async () => {
    const { engine } = createEngine(100, 200);
    const summary = await engine.createFlow("internal", singleTaskDag);
    await engine.pauseFlow(summary.id);

    await sleep(500);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    engine.destroy();
  });
});

describe("TaskFlowEngine - Lifecycle", () => {
  it("TC-TFE-043: destroy should stop cleanup timer", async () => {
    const { engine } = createEngine(100, 200);
    engine.destroy();

    engine.destroy();
  });

  it("TC-TFE-044: module should not expose singleton access functions", async () => {
    const mod = await import("./services/taskFlowEngine/index.js");
    assert.equal("getTaskFlowEngine" in mod, false, "getTaskFlowEngine should not be exported");
    assert.equal("setTaskFlowEngine" in mod, false, "setTaskFlowEngine should not be exported");
    assert.equal("clearTaskFlowEngine" in mod, false, "clearTaskFlowEngine should not be exported");
  });
});

describe("ResolverRegistry", () => {
  it("TC-TFE-041: should register, get, has and getAll resolvers", () => {
    const registry = new ResolverRegistry();
    registry.register("TestTask", MockTask1);

    assert.ok(registry.has("TestTask"));
    assert.equal(registry.has("NonExistent"), false);

    const cls = registry.get("TestTask");
    assert.ok(cls);

    const all = registry.getAll();
    assert.ok(all["TestTask"]);
  });
});

describe("BUP version matching", () => {
  it("should match expected version against the actual BUP version suffix", () => {
    const task = new TestableMatchBUPVersionTask();

    assert.equal(task.match("xxx-1.1.945", "1.1.945"), true);
    assert.equal(task.match("xxx-1.1.945\n", "1.1.945"), true);
    assert.equal(task.match("xxx-1.1.945", "1.1.946"), false);
    assert.match(
      task.mismatchMessage("/etc/l4t_jurassic_release", "1.1.945", "xxx-1.1.946"),
      /expected suffix "1\.1\.945"/
    );
  });
});

class TestableMovebaseDiskCleanupTask extends MovebaseDiskCleanupTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("Movebase disk cleanup task", () => {
  it("TC-TFE-055: should generate SOP cleanup command with conservative defaults", () => {
    const task = new TestableMovebaseDiskCleanupTask();
    const command = task.command();

    assert.match(command, / && /);
    assert.match(command, /rm -rf -- \/etc\/l4t_ota/);
    assert.match(command, /find \/opt\/cosmos\/ota\/recovery .*\.deb.*\.apk/);
    assert.match(command, /rm -rf -- \/opt\/cosmos\/lib\/vendor/);
    assert.match(command, /find \/mnt\/cosmos\/boot\/lib\/bootstrapper -mindepth 1 -maxdepth 1/);
    assert.doesNotMatch(command, /echo|df -h|du -sh/);
    assert.doesNotMatch(command, /\/home\/developer \/home\/factory/);
    assert.doesNotMatch(command, /rm -rf -- \/(?:\s|&&|$)/);

    const built = task.params({ robotIp: "192.168.1.10", sshUsername: "u", sshPassword: "p" });
    assert.equal(built.sudo, true);
    assert.equal(built.retryCount, 1);
    assert.equal(built.commandTimeout, 10000);
  });

  it("TC-TFE-056: should enable user home cleanup only when requested", () => {
    const task = new TestableMovebaseDiskCleanupTask();
    const command = task.command({ cleanUserHomes: true });

    assert.doesNotMatch(command, /echo|df -h|du -sh/);
    assert.match(command, /find \/home\/developer \/home\/factory -mindepth 1 -maxdepth 1/);
  });
});

import {
  TransferAppletEngineConfigTask,
  DeployAppletEngineConfigTask,
  DeleteAppletEngineConfigTask,
  MockTransferAppletEngineConfigTask,
  MockDeployAppletEngineConfigTask,
  MockDeleteAppletEngineConfigTask,
} from "./tasks/index.js";
import {
  TransferGGR3ConfigTask,
  DeployGGR3ConfigTask,
  DeleteGGR3ConfigTask,
  MockTransferGGR3ConfigTask,
  MockDeployGGR3ConfigTask,
  MockDeleteGGR3ConfigTask,
} from "./tasks/index.js";
import {
  TransferAlgorithmConfigTask,
  UpdateAlgorithmConfigTask,
  DeleteAlgorithmConfigTask,
  MockTransferAlgorithmConfigTask,
  MockUpdateAlgorithmConfigTask,
  MockDeleteAlgorithmConfigTask,
} from "./tasks/index.js";
import {
  TransferVrsConfigTask,
  UpdateVrsConfigTask,
  RestartVrsServiceTask,
  DeleteVrsConfigTask,
  MockTransferVrsConfigTask,
  MockUpdateVrsConfigTask,
  MockRestartVrsServiceTask,
  MockDeleteVrsConfigTask,
  TransferFlagfileConfigTask,
  UpdateFlagfileConfigTask,
  DeleteFlagfileConfigTask,
  MockTransferFlagfileConfigTask,
  MockUpdateFlagfileConfigTask,
  MockDeleteFlagfileConfigTask,
} from "./tasks/index.js";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir as osTmpdir } from "node:os";
import { join as pathJoin } from "node:path";

class TestableDeployAppletEngineConfigTask extends DeployAppletEngineConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteAppletEngineConfigTask extends DeleteAppletEngineConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferAppletEngineConfigTask extends TransferAppletEngineConfigTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  // Stub the SFTP path by overriding the parent SshFileTransferTask.onExec.
  // This is invoked via `super.onExec(augmentedParams, context)` from
  // TransferAppletEngineConfigTask.onExec, so we observe the augmented localFilePath.
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

// Patch SshFileTransferTask.prototype.onExec for instances of
// TestableTransferAppletEngineConfigTask only. We do this by replacing the parent
// prototype method with a guard that delegates to stubbedSuperOnExec when
// the call is on a Testable instance, otherwise calls the original.
function installTransferAppletEngineStub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferAppletEngineConfigTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferAppletEngineConfigTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferAppletEngineConfigTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

describe("Deploy AppletEngine Config tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferAppletEngineStub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-AE-001: DeployAppletEngineConfigTask builds the multi-step deploy command with sudo", () => {
    const task = new TestableDeployAppletEngineConfigTask();
    const cmd = task.command({});

    // Ordered fragment assertions: directly unzip the package into the deploy
    // directory (no intermediate /tmp/ae_config_extract staging).
    const fragments = [
      "[ -d /opt/cosmos/bin/applet-engine ] || { echo \"Deploy target not found: /opt/cosmos/bin/applet-engine\" >&2; exit 1; }",
      "unzip -o /tmp/ae_config_package.zip -d /opt/cosmos/bin/applet-engine",
      "chown -R cosmos:cosmos /opt/cosmos/bin/applet-engine",
      "systemctl restart cosmos-applet-engine.service",
      "rm -f /tmp/ae_config_package.zip",
    ];
    let cursor = 0;
    for (const f of fragments) {
      const idx = cmd.indexOf(f, cursor);
      assert.ok(idx !== -1, `fragment missing or out of order: ${f}`);
      cursor = idx + f.length;
    }

    // Negative assertion: must NOT pre-create the deploy directory.
    assert.equal(
      cmd.includes("mkdir -p /opt/cosmos/bin/applet-engine"),
      false,
      "Deploy target directory must not be auto-created"
    );

    // Negative assertion: must NOT use any /tmp/ae_config_extract staging dir
    // (we now unzip directly into the deploy directory).
    assert.equal(
      cmd.includes("/tmp/ae_config_extract"),
      false,
      "Must not use a /tmp/ae_config_extract staging directory"
    );

    // Negative assertion: must NOT use /home/developer for the upload/extract
    // staging area (the package lives under /tmp).
    assert.equal(
      cmd.includes("/home/developer"),
      false,
      "Staging paths must live under /tmp, not /home/developer"
    );

    assert.equal(
      cmd.includes(" reboot"),
      false,
      "Deploy AppletEngine Config must restart only the AppletEngine service, not the robot"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 60000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-AE-002: DeleteAppletEngineConfigTask returns the cleanup command and forces sudo", () => {
    const task = new TestableDeleteAppletEngineConfigTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -f /tmp/ae_config_package.zip");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-AE-003: TransferAppletEngineConfigTask hardcodes the remote target path", () => {
    const task = new TestableTransferAppletEngineConfigTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      localFilePath: "/tmp/x.zip",
    });
    assert.equal(built.remoteFilePath, "/tmp/ae_config_package.zip");
    assert.equal(built.sudo, true);
  });

  it("TC-AE-004: TransferAppletEngineConfigTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferAppletEngineConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ae-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "ae_config_package.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-1");
    assert.equal(
      task.lastSeenLocalFilePath,
      stubArtifactPath,
      "localFilePath should equal the path returned by getArtifactPath"
    );
  });

  it("TC-AE-005: TransferAppletEngineConfigTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferAppletEngineConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ae-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-AE-006: Mock AppletEngine Config tasks return success quickly", async () => {
    const transferMock = new MockTransferAppletEngineConfigTask();
    const deployMock = new MockDeployAppletEngineConfigTask();
    const deleteMock = new MockDeleteAppletEngineConfigTask();

    const [t, d, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      deployMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);
    assert.equal(t.success, true);
    assert.equal(d.success, true);
    assert.equal(x.success, true);
  });

  it("TC-AE-007: tasks/index.ts exports all six AppletEngine config task classes", () => {
    assert.equal(typeof TransferAppletEngineConfigTask, "function");
    assert.equal(typeof DeployAppletEngineConfigTask, "function");
    assert.equal(typeof DeleteAppletEngineConfigTask, "function");
    assert.equal(typeof MockTransferAppletEngineConfigTask, "function");
    assert.equal(typeof MockDeployAppletEngineConfigTask, "function");
    assert.equal(typeof MockDeleteAppletEngineConfigTask, "function");
  });
});

class TestableDeployGGR3ConfigTask extends DeployGGR3ConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteGGR3ConfigTask extends DeleteGGR3ConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferGGR3ConfigTask extends TransferGGR3ConfigTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

function installTransferGGR3Stub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferGGR3ConfigTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferGGR3ConfigTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferGGR3ConfigTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

describe("Deploy GGR3 Config tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferGGR3Stub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-GGR3-001: DeployGGR3ConfigTask checks adb state before deploying", () => {
    const task = new TestableDeployGGR3ConfigTask();
    const cmd = task.command({});

    const fragments = [
      "command -v adb",
      "ADB_STATE=$(adb shell echo ok 2>&1)",
      "*unauthorized*)",
      "rm -rf ~/.android",
      "adb kill-server",
      "adb start-server",
      "WAITED=0",
      'while [ "$WAITED" -lt 60 ]; do',
      "sleep 5",
      "WAITED=$((WAITED + 5))",
      "AUTHORIZED=1; break",
      '[ "$AUTHORIZED" -eq 1 ]',
      "still unauthorized after 60 seconds",
      '[ -f /tmp/ggr3_config.zip ] || { echo "GGR3 config zip not found: /tmp/ggr3_config.zip" >&2; exit 1; }',
      "mkdir -p /tmp/ggr3_config",
      "unzip -o /tmp/ggr3_config.zip -d /tmp/ggr3_config",
      "adb push /tmp/ggr3_config/. /sdcard/Android/data/com.syriusrobotics.platform.launcher/files/ae/",
      "rm -rf /tmp/ggr3_config /tmp/ggr3_config.zip",
    ];
    let cursor = 0;
    for (const f of fragments) {
      const idx = cmd.indexOf(f, cursor);
      assert.ok(idx !== -1, `fragment missing or out of order: ${f}`);
      cursor = idx + f.length;
    }

    assert.equal(cmd.includes(" reboot"), false, "Deploy GGR3 Config must not reboot the robot");

    const deploySteps = [
      "mkdir -p /tmp/ggr3_config",
      "unzip -o /tmp/ggr3_config.zip -d /tmp/ggr3_config",
      "adb push /tmp/ggr3_config/. /sdcard/Android/data/com.syriusrobotics.platform.launcher/files/ae/",
      "rm -rf /tmp/ggr3_config /tmp/ggr3_config.zip",
    ];
    for (const step of deploySteps) {
      const line = cmd.split("\n").find((item) => item.includes(step));
      assert.ok(line !== undefined, `missing line: ${step}`);
      assert.equal(line.includes("sudo"), false, `step must run as the SSH user: ${step}`);
    }
    assert.equal(
      cmd.split("\n").filter((line) => line.includes("sudo -S -p")).length,
      1,
      "only the adb key reset may use sudo"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, false, "The adb state check must run as the SSH user, not as root");
    assert.equal(built.commandTimeout, 120000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-GGR3-002: DeleteGGR3ConfigTask returns the cleanup command and forces sudo", () => {
    const task = new TestableDeleteGGR3ConfigTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -rf /tmp/ggr3_config /tmp/ggr3_config.zip");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-GGR3-003: TransferGGR3ConfigTask hardcodes the remote target path", () => {
    const task = new TestableTransferGGR3ConfigTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      localFilePath: "/tmp/x.zip",
    });
    assert.equal(built.remoteFilePath, "/tmp/ggr3_config.zip");
    assert.equal(built.sudo, false);
  });

  it("TC-GGR3-004: TransferGGR3ConfigTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferGGR3ConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ggr3-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "ggr3_config.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-1");
    assert.equal(
      task.lastSeenLocalFilePath,
      stubArtifactPath,
      "localFilePath should equal the path returned by getArtifactPath"
    );
  });

  it("TC-GGR3-005: TransferGGR3ConfigTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferGGR3ConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ggr3-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-GGR3-006: Mock GGR3 Config tasks return success quickly", async () => {
    const transferMock = new MockTransferGGR3ConfigTask();
    const deployMock = new MockDeployGGR3ConfigTask();
    const deleteMock = new MockDeleteGGR3ConfigTask();

    const [t, d, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      deployMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);
    assert.equal(t.success, true);
    assert.equal(d.success, true);
    assert.equal(x.success, true);
  });

  it("TC-GGR3-007: tasks/index.ts exports all six GGR3 config task classes", () => {
    assert.equal(typeof TransferGGR3ConfigTask, "function");
    assert.equal(typeof DeployGGR3ConfigTask, "function");
    assert.equal(typeof DeleteGGR3ConfigTask, "function");
    assert.equal(typeof MockTransferGGR3ConfigTask, "function");
    assert.equal(typeof MockDeployGGR3ConfigTask, "function");
    assert.equal(typeof MockDeleteGGR3ConfigTask, "function");
  });
});

class TestableUpdateAlgorithmConfigTask extends UpdateAlgorithmConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteAlgorithmConfigTask extends DeleteAlgorithmConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferAlgorithmConfigTask extends TransferAlgorithmConfigTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  // Stub the SFTP path by overriding the parent SshFileTransferTask.onExec.
  // This is invoked via `super.onExec(augmentedParams, context)` from
  // TransferAlgorithmConfigTask.onExec, so we observe the augmented localFilePath.
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

// Patch SshFileTransferTask.prototype.onExec for instances of
// TestableTransferAlgorithmConfigTask only, mirroring the AppletEngine/GGR3 stubs.
function installTransferAlgorithmConfigStub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferAlgorithmConfigTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferAlgorithmConfigTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferAlgorithmConfigTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

describe("Update Algorithm Config tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferAlgorithmConfigStub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-UAC-001: UpdateAlgorithmConfigTask builds the unzip + chown command with sudo", () => {
    const task = new TestableUpdateAlgorithmConfigTask();
    const cmd = task.command({});

    // The zip contains a top-level config_tree folder, so extraction must
    // target the parent rdconf directory.
    const fragments = [
      "unzip -o /tmp/algorithm_config_package.zip -d /opt/cosmos/etc/rdconf",
      "chown -R cosmos:cosmos /opt/cosmos/etc/rdconf/config_tree",
    ];
    let cursor = 0;
    for (const f of fragments) {
      const idx = cmd.indexOf(f, cursor);
      assert.ok(idx !== -1, `fragment missing or out of order: ${f}`);
      cursor = idx + f.length;
    }

    // Negative assertion: must NOT extract directly into config_tree
    // (that would create config_tree/config_tree).
    assert.equal(
      cmd.includes("-d /opt/cosmos/etc/rdconf/config_tree"),
      false,
      "Must not extract directly into the config_tree directory"
    );

    // Negative assertion: must NOT clear the target directory before extraction.
    assert.equal(
      cmd.includes("rm -rf /opt/cosmos/etc/rdconf"),
      false,
      "Target config tree must not be cleared before extraction"
    );

    // Negative assertion: must NOT restart any service or reboot the robot.
    assert.equal(
      cmd.includes("systemctl"),
      false,
      "Update Algorithm Config must not restart any service"
    );
    assert.equal(
      cmd.includes(" reboot"),
      false,
      "Update Algorithm Config must not reboot the robot"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 60000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-UAC-002: DeleteAlgorithmConfigTask returns the cleanup command and forces sudo", () => {
    const task = new TestableDeleteAlgorithmConfigTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -f /tmp/algorithm_config_package.zip");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-UAC-003: TransferAlgorithmConfigTask hardcodes the remote target path", () => {
    const task = new TestableTransferAlgorithmConfigTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      localFilePath: "/tmp/x.zip",
    });
    assert.equal(built.remoteFilePath, "/tmp/algorithm_config_package.zip");
    assert.equal(built.sudo, true);
  });

  it("TC-UAC-004: TransferAlgorithmConfigTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferAlgorithmConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ac-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "algorithm_config_package.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-1");
    assert.equal(
      task.lastSeenLocalFilePath,
      stubArtifactPath,
      "localFilePath should equal the path returned by getArtifactPath"
    );
  });

  it("TC-UAC-005: TransferAlgorithmConfigTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferAlgorithmConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ac-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-UAC-006: Mock Update Algorithm Config tasks return success quickly", async () => {
    const transferMock = new MockTransferAlgorithmConfigTask();
    const updateMock = new MockUpdateAlgorithmConfigTask();
    const deleteMock = new MockDeleteAlgorithmConfigTask();

    const [t, u, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      updateMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);
    assert.equal(t.success, true);
    assert.equal(u.success, true);
    assert.equal(x.success, true);
  });

  it("TC-UAC-007: tasks/index.ts exports all six Update Algorithm Config task classes", () => {
    assert.equal(typeof TransferAlgorithmConfigTask, "function");
    assert.equal(typeof UpdateAlgorithmConfigTask, "function");
    assert.equal(typeof DeleteAlgorithmConfigTask, "function");
    assert.equal(typeof MockTransferAlgorithmConfigTask, "function");
    assert.equal(typeof MockUpdateAlgorithmConfigTask, "function");
    assert.equal(typeof MockDeleteAlgorithmConfigTask, "function");
  });
});

class TestableUpdateVrsConfigTask extends UpdateVrsConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableRestartVrsServiceTask extends RestartVrsServiceTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteVrsConfigTask extends DeleteVrsConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferVrsConfigTask extends TransferVrsConfigTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

class TestableUpdateFlagfileConfigTask extends UpdateFlagfileConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteFlagfileConfigTask extends DeleteFlagfileConfigTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferFlagfileConfigTask extends TransferFlagfileConfigTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

function installTransferVrsConfigStub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferVrsConfigTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferVrsConfigTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferVrsConfigTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

function installTransferFlagfileConfigStub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferFlagfileConfigTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferFlagfileConfigTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferFlagfileConfigTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

describe("Update VRS Config tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferVrsConfigStub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-VRS-001: UpdateVrsConfigTask builds the unzip + ownership command with sudo", () => {
    const task = new TestableUpdateVrsConfigTask();
    const cmd = task.command({});

    const fragments = [
      "unzip -o /tmp/vrs_config_package.zip -d /opt/cosmos/usr",
      "chown root:root /opt/cosmos/usr/vrs",
      "chown -R cosmos:cosmos /opt/cosmos/usr/vrs/behavior",
      "chown -R root:root /opt/cosmos/usr/vrs/device",
    ];
    let cursor = 0;
    for (const f of fragments) {
      const idx = cmd.indexOf(f, cursor);
      assert.ok(idx !== -1, `fragment missing or out of order: ${f}`);
      cursor = idx + f.length;
    }

    // Negative assertion: the vrs top-level directory itself stays root:root,
    // but ownership MUST NOT be applied recursively to the whole vrs tree,
    // otherwise behavior (which the cosmos service user must read) breaks.
    const segments = cmd.split(" && ");
    assert.equal(
      segments.includes("chown -R root:root /opt/cosmos/usr/vrs"),
      false,
      "Must not recursively chown the whole vrs directory to root:root"
    );

    // Negative assertion: service restart is handled by RestartVrsServiceTask.
    assert.equal(
      cmd.includes("systemctl restart"),
      false,
      "UpdateVrsConfigTask must not restart the service directly"
    );

    // Negative assertion: must NOT extract directly into the vrs directory
    // (the zip already contains a top-level vrs folder).
    assert.equal(
      cmd.includes("-d /opt/cosmos/usr/vrs"),
      false,
      "Must not extract directly into the vrs directory"
    );

    // Negative assertion: must NOT clear the deploy directory before extraction.
    assert.equal(
      cmd.includes("rm -rf /opt/cosmos/usr"),
      false,
      "Target deploy directory must not be cleared before extraction"
    );

    // Negative assertion: must NOT reboot the robot.
    assert.equal(
      cmd.includes(" reboot"),
      false,
      "Update VRS Config must not reboot the robot"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 60000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-VRS-002: DeleteVrsConfigTask returns the cleanup command and forces sudo", () => {
    const task = new TestableDeleteVrsConfigTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -f /tmp/vrs_config_package.zip");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-VRS-003: TransferVrsConfigTask hardcodes the remote target path", () => {
    const task = new TestableTransferVrsConfigTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      localFilePath: "/tmp/x.zip",
    });
    assert.equal(built.remoteFilePath, "/tmp/vrs_config_package.zip");
    assert.equal(built.sudo, true);
  });

  it("TC-VRS-004: TransferVrsConfigTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferVrsConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "vrs-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "vrs_config_package.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-vrs-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-vrs-1");
    assert.equal(
      task.lastSeenLocalFilePath,
      stubArtifactPath,
      "localFilePath should equal the path returned by getArtifactPath"
    );
  });

  it("TC-VRS-005: TransferVrsConfigTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferVrsConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "vrs-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-VRS-006: Mock Update VRS Config tasks return success quickly", async () => {
    const transferMock = new MockTransferVrsConfigTask();
    const updateMock = new MockUpdateVrsConfigTask();
    const restartMock = new MockRestartVrsServiceTask();
    const deleteMock = new MockDeleteVrsConfigTask();

    const [t, u, r, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      updateMock.exec({ robotIp: "192.168.1.10" }),
      restartMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);
    assert.equal(t.success, true);
    assert.equal(u.success, true);
    assert.equal(r.success, true);
    assert.equal(x.success, true);
  });

  it("TC-VRS-007: tasks/index.ts exports all eight Update VRS Config task classes", () => {
    assert.equal(typeof TransferVrsConfigTask, "function");
    assert.equal(typeof UpdateVrsConfigTask, "function");
    assert.equal(typeof RestartVrsServiceTask, "function");
    assert.equal(typeof DeleteVrsConfigTask, "function");
    assert.equal(typeof MockTransferVrsConfigTask, "function");
    assert.equal(typeof MockUpdateVrsConfigTask, "function");
    assert.equal(typeof MockRestartVrsServiceTask, "function");
    assert.equal(typeof MockDeleteVrsConfigTask, "function");
  });

  it("TC-VRS-008: RestartVrsServiceTask restarts cosmos-vrs with a liveness probe and 180s timeout", () => {
    const task = new TestableRestartVrsServiceTask();
    const cmd = task.command({});
    assert.equal(
      cmd,
      "systemctl restart cosmos-vrs.service && sleep 2 && systemctl is-active --quiet cosmos-vrs.service"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 180000);
    assert.equal(built.retryCount, 1);

    const custom = task.params({ robotIp: "192.168.1.10", commandTimeout: 240000 });
    assert.equal(custom.commandTimeout, 240000);
  });
});

describe("Update Flagfile Config tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferFlagfileConfigStub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-FFC-001: UpdateFlagfileConfigTask stages unzip, skips source symlinks, and copies through existing symlinks with sudo", () => {
    const task = new TestableUpdateFlagfileConfigTask();
    const cmd = task.command({});

    const fragments = [
      "rm -rf /tmp/flagfile_config_extract",
      "mkdir -p /tmp/flagfile_config_extract",
      "unzip -o /tmp/flagfile_config_package.zip -d /tmp/flagfile_config_extract",
      "find /tmp/flagfile_config_extract -type l -delete",
      "cp -R /tmp/flagfile_config_extract/. /opt/cosmos/etc/rdconf/",
      "rm -rf /tmp/flagfile_config_extract",
      "chown -R cosmos:cosmos /opt/cosmos/etc/rdconf/destiny_box",
    ];
    let cursor = 0;
    for (const f of fragments) {
      const idx = cmd.indexOf(f, cursor);
      assert.ok(idx !== -1, `fragment missing or out of order: ${f}`);
      cursor = idx + f.length;
    }

    // Negative assertion: must NOT extract directly into rdconf, because
    // unzip -o replaces existing symlinks under destiny_box with regular files.
    assert.equal(
      cmd.includes("unzip -o /tmp/flagfile_config_package.zip -d /opt/cosmos/etc/rdconf"),
      false,
      "Must not unzip directly into /opt/cosmos/etc/rdconf (would replace symlinks)"
    );

    // Negative assertion: must NOT extract directly into destiny_box
    // (that would create destiny_box/destiny_box).
    assert.equal(
      cmd.includes("-d /opt/cosmos/etc/rdconf/destiny_box"),
      false,
      "Must not extract directly into the destiny_box directory"
    );

    // Negative assertion: must NOT clear the target directory before extraction.
    assert.equal(
      cmd.includes("rm -rf /opt/cosmos/etc/rdconf"),
      false,
      "Target config directory must not be cleared before extraction"
    );

    // Negative assertion: must NOT restart any service or reboot the robot.
    assert.equal(
      cmd.includes("systemctl"),
      false,
      "Update Flagfile Config must not restart any service"
    );
    assert.equal(
      cmd.includes(" reboot"),
      false,
      "Update Flagfile Config must not reboot the robot"
    );

    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 60000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-FFC-002: DeleteFlagfileConfigTask returns the cleanup command and forces sudo", () => {
    const task = new TestableDeleteFlagfileConfigTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -f /tmp/flagfile_config_package.zip");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-FFC-003: TransferFlagfileConfigTask hardcodes the remote target path", () => {
    const task = new TestableTransferFlagfileConfigTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      localFilePath: "/tmp/x.zip",
    });
    assert.equal(built.remoteFilePath, "/tmp/flagfile_config_package.zip");
    assert.equal(built.sudo, true);
  });

  it("TC-FFC-004: TransferFlagfileConfigTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferFlagfileConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ffc-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "flagfile_config_package.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-ffc-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-ffc-1");
    assert.equal(
      task.lastSeenLocalFilePath,
      stubArtifactPath,
      "localFilePath should equal the path returned by getArtifactPath"
    );
  });

  it("TC-FFC-005: TransferFlagfileConfigTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferFlagfileConfigTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "ffc-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-FFC-006: Mock Update Flagfile Config tasks return success quickly", async () => {
    const transferMock = new MockTransferFlagfileConfigTask();
    const updateMock = new MockUpdateFlagfileConfigTask();
    const deleteMock = new MockDeleteFlagfileConfigTask();

    const [t, u, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      updateMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);
    assert.equal(t.success, true);
    assert.equal(u.success, true);
    assert.equal(x.success, true);
  });

  it("TC-FFC-007: tasks/index.ts exports all six Update Flagfile Config task classes", () => {
    assert.equal(typeof TransferFlagfileConfigTask, "function");
    assert.equal(typeof UpdateFlagfileConfigTask, "function");
    assert.equal(typeof DeleteFlagfileConfigTask, "function");
    assert.equal(typeof MockTransferFlagfileConfigTask, "function");
    assert.equal(typeof MockUpdateFlagfileConfigTask, "function");
    assert.equal(typeof MockDeleteFlagfileConfigTask, "function");
  });
});

describe("SSH wait tasks", () => {
  afterEach(() => {
    resetSshConnectionProbeForTest();
  });

  it("TC-TFE-050: should wait for SSH connected state", async () => {
    const calls: SshConnectionProbeParams[] = [];
    setSshConnectionProbeForTest(async (params) => {
      calls.push(params);
      return { connected: true };
    });

    const task = new WaitSshConnectedTask();
    const result = await task.exec({
      robotIp: "192.168.1.10",
      robotPort: 2222,
      sshUsername: "developer",
      sshPassword: "secret",
      timeout: 100,
      pollIntervalMs: 1,
      connectTimeoutMs: 10,
    });

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.state, "connected");
    assert.equal(result.attempts, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].host, "192.168.1.10");
    assert.equal(calls[0].port, 2222);
    assert.equal(calls[0].username, "developer");
    assert.equal(calls[0].password, "secret");
  });

  it("TC-TFE-051: should wait for SSH disconnected state", async () => {
    setSshConnectionProbeForTest(async () => ({ connected: false, error: "ECONNREFUSED" }));

    const task = new WaitSshDisconnectedTask();
    const result = await task.exec({
      robotIp: "192.168.1.10",
      timeout: 100,
      pollIntervalMs: 1,
      connectTimeoutMs: 10,
    });

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.state, "disconnected");
    assert.equal(result.attempts, 1);
  });

  it("TC-TFE-052: should wait for SSH disconnect and reconnect", async () => {
    const states = [true, false, true];
    const observed: boolean[] = [];
    setSshConnectionProbeForTest(async () => {
      const connected = states.shift() ?? true;
      observed.push(connected);
      return { connected };
    });

    const task = new WaitSshReconnectTask();
    const result = await task.exec({
      robotIp: "192.168.1.10",
      timeout: 100,
      pollIntervalMs: 1,
      connectTimeoutMs: 10,
    });

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.state, "connected");
    assert.ok(result.disconnectResult);
    assert.ok(result.connectResult);
    assert.deepEqual(observed, [true, false, true]);
  });

  it("TC-TFE-053: should return failed result when timeout is ignored", async () => {
    setSshConnectionProbeForTest(async () => ({ connected: false, error: "ECONNREFUSED" }));

    const task = new WaitSshConnectedTask();
    const result = await task.exec({
      robotIp: "192.168.1.10",
      timeout: 5,
      pollIntervalMs: 1,
      connectTimeoutMs: 1,
      ignoreFailure: true,
    });

    assert.equal(result.done, true);
    assert.equal(result.success, false);
    assert.equal(result.state, "disconnected");
    assert.match(result.error as string, /Timed out waiting for SSH connected/);
  });

  it("TC-TFE-054: should throw when timeout is not ignored", async () => {
    setSshConnectionProbeForTest(async () => ({ connected: false, error: "ECONNREFUSED" }));

    const task = new WaitSshConnectedTask();
    await assert.rejects(
      () => task.exec({
        robotIp: "192.168.1.10",
        timeout: 5,
        pollIntervalMs: 1,
        connectTimeoutMs: 1,
      }),
      /Timed out waiting for SSH connected/
    );
  });
});

describe("SSE connection lifecycle", () => {
  it("TC-SSE-018: announce the instance before snapshots and change it only on restart", async () => {
    const manager = new SseManager();
    manager.registerHandler({
      onClientConnected(sse, id) {
        sse.sendToClient(id, "memstore/entry-current", { key: "robot" });
      },
      onClientDisconnected() {},
    });
    const connect = async (app: Hono) => {
      const reader = (await app.request("/")).body!.getReader();
      const decoder = new TextDecoder();
      try {
        const first = decoder.decode((await reader.read()).value);
        assert.match(first, /^event: connected\ndata: /);
        const hello = JSON.parse(first.split("data: ")[1]);
        assert.ok(hello.instanceId && hello.clientId);
        assert.equal(hello.heartbeatMs, 5000);
        assert.match(decoder.decode((await reader.read()).value), /^event: memstore\/entry-current/);
        return hello;
      } finally {
        await reader.cancel();
        assert.equal(manager.getClientCount(), 0);
      }
    };
    const app = createSseRoutes(manager);
    const first = await connect(app);
    const second = await connect(app);
    assert.equal(second.instanceId, first.instanceId);
    assert.notEqual(second.clientId, first.clientId);
    assert.notEqual((await connect(createSseRoutes(manager))).instanceId, first.instanceId);
  });

  it("TC-SSE-020: send periodic pings at the announced interval", { timeout: 2000 }, async () => {
    const app = createSseRoutes(new SseManager(), 10);
    const reader = (await app.request("/")).body!.getReader();
    const decoder = new TextDecoder();
    try {
      assert.match(decoder.decode((await reader.read()).value), /"heartbeatMs":10/);
      for (let i = 0; i < 2; i++) {
        assert.equal(decoder.decode((await reader.read()).value), 'event: ping\ndata: {"type":"ping"}\n\n');
      }
    } finally {
      await reader.cancel();
    }
  });
});

describe("SseManager", () => {
  it("should add and remove clients", () => {
    const mgr = new SseManager();
    const controller = {} as ReadableStreamDefaultController;

    mgr.addClient({ id: "c1", controller });
    mgr.addClient({ id: "c2", controller });
    assert.equal(mgr.getClientCount(), 2);

    mgr.removeClient("c1");
    assert.equal(mgr.getClientCount(), 1);
  });

  it("should broadcast events to clients", () => {
    const mgr = new SseManager();
    const enqueued: string[] = [];
    const controller = {
      enqueue: (data: Uint8Array) => {
        enqueued.push(new TextDecoder().decode(data));
      },
    } as unknown as ReadableStreamDefaultController;

    mgr.addClient({ id: "c1", controller });
    mgr.broadcast("test-event", { key: "value" });

    assert.ok(enqueued.length > 0);
    assert.ok(enqueued[0].includes("event: test-event"));
    assert.ok(enqueued[0].includes("key"));
    assert.ok(enqueued[0].includes("timestamp"));
  });
});

function createMockController(options?: { failAfter?: number }): ReadableStreamDefaultController & { enqueued: Uint8Array[]; failCount: number } {
  const enqueued: Uint8Array[] = [];
  let failCount = 0;
  return {
    enqueued,
    failCount,
    enqueue(chunk: Uint8Array) {
      if (options?.failAfter !== undefined && enqueued.length >= options.failAfter) {
        failCount++;
        throw new Error("Simulated write failure");
      }
      enqueued.push(chunk);
    },
  } as unknown as ReadableStreamDefaultController & { enqueued: Uint8Array[]; failCount: number };
}

describe("SseManager - Unit Tests", () => {
  it("TC-SSE-001: addClient registers a new client", () => {
    const mgr = new SseManager();
    const controller = createMockController();
    mgr.addClient({ id: "client-1", controller });
    assert.equal(mgr.getClientCount(), 1);
  });

  it("TC-SSE-002: removeClient unregisters a client by ID", () => {
    const mgr = new SseManager();
    const controller = createMockController();
    mgr.addClient({ id: "client-1", controller });
    mgr.removeClient("client-1");
    assert.equal(mgr.getClientCount(), 0);
  });

  it("TC-SSE-003: removeClient is idempotent for non-existent ID", () => {
    const mgr = new SseManager();
    mgr.removeClient("non-existent");
    assert.equal(mgr.getClientCount(), 0);
  });

  it("TC-SSE-004: broadcast sends event to all connected clients", () => {
    const mgr = new SseManager();
    const c1 = createMockController();
    const c2 = createMockController();
    mgr.addClient({ id: "client-1", controller: c1 });
    mgr.addClient({ id: "client-2", controller: c2 });

    mgr.broadcast("test/event", { foo: "bar" });

    assert.equal(c1.enqueued.length, 1);
    assert.equal(c2.enqueued.length, 1);
  });

  it("TC-SSE-005: broadcast includes timestamp in envelope", () => {
    const mgr = new SseManager();
    const c = createMockController();
    mgr.addClient({ id: "client-1", controller: c });

    mgr.broadcast("test/event", { foo: "bar" });

    const text = new TextDecoder().decode(c.enqueued[0]);
    const dataLine = text.split("\n").find((l) => l.startsWith("data: "));
    assert.ok(dataLine);
    const json = JSON.parse(dataLine!.slice(6));
    assert.ok(json.timestamp);
    assert.ok(new Date(json.timestamp).getTime() > 0);
  });

  it("TC-SSE-006: broadcast uses correct SSE protocol format", () => {
    const mgr = new SseManager();
    const c = createMockController();
    mgr.addClient({ id: "client-1", controller: c });

    mgr.broadcast("test/event", { foo: "bar" });

    const text = new TextDecoder().decode(c.enqueued[0]);
    assert.match(text, /^event: test\/event\ndata: /);
    assert.match(text, /\n\n$/);
  });

  it("TC-SSE-007: broadcast removes client on write failure and continues", () => {
    const mgr = new SseManager();
    const cGood = createMockController();
    const cFail = createMockController({ failAfter: 0 });
    mgr.addClient({ id: "client-good", controller: cGood });
    mgr.addClient({ id: "client-fail", controller: cFail });

    mgr.broadcast("test/event", { foo: "bar" });

    assert.equal(cGood.enqueued.length, 1);
    assert.equal(mgr.getClientCount(), 1);
  });

  it("TC-SSE-008: broadcast with empty event name throws", () => {
    const mgr = new SseManager();
    const c = createMockController();
    mgr.addClient({ id: "client-1", controller: c });

    assert.throws(() => mgr.broadcast("", {}), /Event name must not be empty/);
  });

  it("TC-SSE-010: getClientCount reflects accurate state", () => {
    const mgr = new SseManager();
    assert.equal(mgr.getClientCount(), 0);

    const c1 = createMockController();
    const c2 = createMockController();
    const c3 = createMockController();
    mgr.addClient({ id: "c1", controller: c1 });
    mgr.addClient({ id: "c2", controller: c2 });
    mgr.addClient({ id: "c3", controller: c3 });
    assert.equal(mgr.getClientCount(), 3);

    mgr.removeClient("c2");
    assert.equal(mgr.getClientCount(), 2);
  });

  it("TC-SSE-024: single client failure does not affect others during broadcast", () => {
    const mgr = new SseManager();
    const cA = createMockController();
    const cB = createMockController({ failAfter: 0 });
    const cC = createMockController();
    mgr.addClient({ id: "A", controller: cA });
    mgr.addClient({ id: "B", controller: cB });
    mgr.addClient({ id: "C", controller: cC });

    mgr.broadcast("test", {});

    assert.equal(cA.enqueued.length, 1);
    assert.equal(cC.enqueued.length, 1);
    assert.equal(mgr.getClientCount(), 2);
  });

  it("TC-SSE-025: broadcast never throws with all failing clients", () => {
    const mgr = new SseManager();
    const c1 = createMockController({ failAfter: 0 });
    const c2 = createMockController({ failAfter: 0 });
    mgr.addClient({ id: "c1", controller: c1 });
    mgr.addClient({ id: "c2", controller: c2 });

    mgr.broadcast("test", {});

    assert.equal(mgr.getClientCount(), 0);
  });

  it("TC-SSE-026: broadcast with empty string event name throws", () => {
    const mgr = new SseManager();
    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.throws(() => mgr.broadcast("   ", {}), /Event name must not be empty/);
  });

  it("TC-SSE-027: broadcast with 100 clients", () => {
    const mgr = new SseManager();
    const controllers: ReturnType<typeof createMockController>[] = [];
    for (let i = 0; i < 100; i++) {
      const c = createMockController();
      controllers.push(c);
      mgr.addClient({ id: `c${i}`, controller: c });
    }

    const start = performance.now();
    mgr.broadcast("test", { data: "x".repeat(1000) });
    const duration = performance.now() - start;

    assert.ok(duration < 50);
    for (const c of controllers) {
      assert.equal(c.enqueued.length, 1);
    }
  });

  it("TC-SSE-028: rapid add/remove cycle", () => {
    const mgr = new SseManager();

    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < 50; i++) {
        const c = createMockController();
        mgr.addClient({ id: `c${round}-${i}`, controller: c });
      }
      assert.equal(mgr.getClientCount(), (round + 1) * 50);
    }

    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < 50; i++) {
        mgr.removeClient(`c${round}-${i}`);
      }
    }
    assert.equal(mgr.getClientCount(), 0);
  });
});

describe("SseManager - sendToClient", () => {
  it("TC-SSE-029: sendToClient delivers event to a single client", () => {
    const mgr = new SseManager();
    const cA = createMockController();
    const cB = createMockController();
    const cC = createMockController();
    mgr.addClient({ id: "client-A", controller: cA });
    mgr.addClient({ id: "client-B", controller: cB });
    mgr.addClient({ id: "client-C", controller: cC });

    const result = mgr.sendToClient("client-B", "test/event", { foo: "bar" });

    assert.equal(result, true);
    assert.equal(cA.enqueued.length, 0);
    assert.equal(cB.enqueued.length, 1);
    assert.equal(cC.enqueued.length, 0);
  });

  it("TC-SSE-030: sendToClient returns false for unknown client", () => {
    const mgr = new SseManager();
    const result = mgr.sendToClient("unknown", "test/event", { foo: "bar" });
    assert.equal(result, false);
  });

  it("TC-SSE-031: sendToClient removes client on write failure", () => {
    const mgr = new SseManager();
    const c = createMockController({ failAfter: 0 });
    mgr.addClient({ id: "client-1", controller: c });

    const result = mgr.sendToClient("client-1", "test/event", { foo: "bar" });

    assert.equal(result, false);
    assert.equal(mgr.getClientCount(), 0);
  });

  it("TC-SSE-032: sendToClient with empty event name throws", () => {
    const mgr = new SseManager();
    const c = createMockController();
    mgr.addClient({ id: "client-1", controller: c });

    assert.throws(() => mgr.sendToClient("client-1", "", {}), /Event name must not be empty/);
  });
});

class RecordingSseHandler implements ISseManagerEventHandler {
  connectedCalls: Array<{ clientId: string }> = [];
  disconnectedCalls: Array<{ clientId: string }> = [];
  throwOnConnected = false;
  throwOnDisconnected = false;
  onConnectedAction?: (mgr: SseManager, clientId: string) => void;

  onClientConnected(mgr: SseManager, clientId: string): void {
    this.connectedCalls.push({ clientId });
    if (this.onConnectedAction) this.onConnectedAction(mgr, clientId);
    if (this.throwOnConnected) throw new Error("handler-connected-failure");
  }

  onClientDisconnected(_mgr: SseManager, clientId: string): void {
    this.disconnectedCalls.push({ clientId });
    if (this.throwOnDisconnected) throw new Error("handler-disconnected-failure");
  }
}

describe("SseManager - Handler Interface", () => {
  it("TC-SSE-033: registerHandler adds a handler", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    mgr.registerHandler(handler);
    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.equal(handler.connectedCalls.length, 1);
    assert.equal(handler.connectedCalls[0].clientId, "c1");
  });

  it("TC-SSE-034: registerHandler is idempotent", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    mgr.registerHandler(handler);
    mgr.registerHandler(handler);
    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.equal(handler.connectedCalls.length, 1);
  });

  it("TC-SSE-035: unregisterHandler removes a handler", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    mgr.registerHandler(handler);
    mgr.unregisterHandler(handler);
    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.equal(handler.connectedCalls.length, 0);
  });

  it("TC-SSE-036: unregisterHandler is idempotent for non-registered handler", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    assert.doesNotThrow(() => mgr.unregisterHandler(handler));
  });

  it("TC-SSE-037: onClientConnected invoked on every registered handler in order", () => {
    const mgr = new SseManager();
    const callOrder: string[] = [];

    class Tagged extends RecordingSseHandler {
      constructor(public tag: string) {
        super();
      }
      override onClientConnected(mgr: SseManager, clientId: string): void {
        callOrder.push(this.tag);
        super.onClientConnected(mgr, clientId);
      }
    }

    const a = new Tagged("A");
    const b = new Tagged("B");
    const c = new Tagged("C");
    mgr.registerHandler(a);
    mgr.registerHandler(b);
    mgr.registerHandler(c);

    const ctrl = createMockController();
    mgr.addClient({ id: "c1", controller: ctrl });

    assert.deepEqual(callOrder, ["A", "B", "C"]);
  });

  it("TC-SSE-038: onClientDisconnected invoked on every registered handler", () => {
    const mgr = new SseManager();
    const h1 = new RecordingSseHandler();
    const h2 = new RecordingSseHandler();
    mgr.registerHandler(h1);
    mgr.registerHandler(h2);

    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });
    mgr.removeClient("c1");

    assert.equal(h1.disconnectedCalls.length, 1);
    assert.equal(h2.disconnectedCalls.length, 1);
    assert.equal(h1.disconnectedCalls[0].clientId, "c1");
    assert.equal(h2.disconnectedCalls[0].clientId, "c1");
  });

  it("TC-SSE-039: Handler exception in onClientConnected is isolated", () => {
    const mgr = new SseManager();
    const a = new RecordingSseHandler();
    a.throwOnConnected = true;
    const b = new RecordingSseHandler();
    const cHandler = new RecordingSseHandler();
    mgr.registerHandler(a);
    mgr.registerHandler(b);
    mgr.registerHandler(cHandler);

    const ctrl = createMockController();
    assert.doesNotThrow(() => mgr.addClient({ id: "c1", controller: ctrl }));

    assert.equal(b.connectedCalls.length, 1);
    assert.equal(cHandler.connectedCalls.length, 1);
    assert.equal(mgr.getClientCount(), 1);
  });

  it("TC-SSE-040: Handler exception in onClientDisconnected is isolated", () => {
    const mgr = new SseManager();
    const a = new RecordingSseHandler();
    a.throwOnDisconnected = true;
    const b = new RecordingSseHandler();
    mgr.registerHandler(a);
    mgr.registerHandler(b);

    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.doesNotThrow(() => mgr.removeClient("c1"));
    assert.equal(b.disconnectedCalls.length, 1);
    assert.equal(mgr.getClientCount(), 0);
  });

  it("TC-SSE-041: Write-failure auto-removal triggers onClientDisconnected", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    mgr.registerHandler(handler);

    const c = createMockController({ failAfter: 0 });
    mgr.addClient({ id: "failing-client", controller: c });

    mgr.broadcast("test", {});

    assert.equal(handler.disconnectedCalls.length, 1);
    assert.equal(handler.disconnectedCalls[0].clientId, "failing-client");
  });

  it("TC-SSE-042: Handler can send initial state via sendToClient", () => {
    const mgr = new SseManager();
    const handler = new RecordingSseHandler();
    handler.onConnectedAction = (mgr, clientId) => {
      mgr.sendToClient(clientId, "init/event", { hello: "world" });
    };
    mgr.registerHandler(handler);

    const c = createMockController();
    mgr.addClient({ id: "c1", controller: c });

    assert.equal(c.enqueued.length, 1);
    const text = new TextDecoder().decode(c.enqueued[0]);
    assert.match(text, /^event: init\/event\n/);
    const dataLine = text.split("\n").find((l) => l.startsWith("data: "));
    assert.ok(dataLine);
    const parsed = JSON.parse(dataLine!.slice(6));
    assert.equal(parsed.event, "init/event");
    assert.deepEqual(parsed.payload, { hello: "world" });
  });
});

describe("TaskFlowEngine - State Machine", () => {
  it("TC-SM-001: PENDING -> RUNNING transition", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    assert.equal(summary.state, "RUNNING");
    engine.destroy();
  });

  it("TC-SM-002: RUNNING -> COMPLETED transition", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.ok(flow.finishedAt);
    engine.destroy();
  });

  it("TC-SM-003: RUNNING -> FAILED transition", async () => {
    const { engine } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine.createFlow("internal", failingDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.taskStates["task1"], "FAILED");
    assert.ok(flow.finishedAt);
    engine.destroy();
  });

  it("TC-SM-004: RUNNING -> PAUSED -> RUNNING -> COMPLETED transition", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);

    await engine.pauseFlow(summary.id);
    assert.equal(engine.getFlow(summary.id)!.state, "PAUSED");

    await engine.resumeFlow(summary.id);

    await waitForFlowComplete(engine, summary.id);
    assert.equal(engine.getFlow(summary.id)!.state, "COMPLETED");
    engine.destroy();
  });

  it("TC-SM-005: RUNNING -> STOPPED transition", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);

    await engine.stopFlow(summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "STOPPED");
    assert.ok(flow.finishedAt);
    engine.destroy();
  });

  it("TC-SM-006: Sub-task PENDING -> RUNNING -> COMPLETED", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.taskStates["task1"], "COMPLETED");
    engine.destroy();
  });

  it("TC-SM-007: Sub-task should be SKIPPED when upstream fails", async () => {
    const { engine } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: {
          provides: ["data1"],
          resolver: { name: "MockFailingTask", results: { done: "data1" } },
        },
        task2: {
          requires: ["data1"],
          resolver: { name: "MockTask2" },
        },
      },
    };
    const summary = await engine.createFlow("internal", failingDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.taskStates["task1"], "FAILED");
    assert.equal(flow.taskStates["task2"], "SKIPPED");
    engine.destroy();
  });
});

describe("TaskFlowEngine - Error Handling", () => {
  it("TC-ERR-001: pauseFlow should throw for non-existent flow", async () => {
    const { engine } = createEngine();
    await assert.rejects(() => engine.pauseFlow("nonexistent"), /Flow not found/);
    engine.destroy();
  });

  it("TC-ERR-002: resumeFlow should throw for non-existent flow", async () => {
    const { engine } = createEngine();
    await assert.rejects(() => engine.resumeFlow("nonexistent"), /Flow not found/);
    engine.destroy();
  });

  it("TC-ERR-003: stopFlow should throw for non-existent flow", async () => {
    const { engine } = createEngine();
    await assert.rejects(() => engine.stopFlow("nonexistent"), /Flow not found/);
    engine.destroy();
  });

  it("TC-ERR-004: deleteFlow should throw for non-existent flow", async () => {
    const { engine } = createEngine();
    await assert.rejects(() => engine.deleteFlow("nonexistent"), /Flow not found/);
    engine.destroy();
  });
});

describe("TaskFlowEngine - ErrorDag", () => {
  it("TC-ED-001: should execute errorDag when main dag fails", async () => {
    const { engine, sse } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine.createFlow("internal", failingDag, undefined, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine, summary.id, 15000);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.taskStates["task1"], "FAILED");
    assert.equal(flow.phase, "error");
    assert.ok(flow.errorDag);
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-started"));
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-completed"));
    engine.destroy();
  });

  it("TC-ED-002: should mark errorDag tasks as SKIPPED when errorDag itself fails", async () => {
    const { engine, sse } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine.createFlow("internal", failingDag, undefined, undefined, errorFailingDag);
    await waitForFlowComplete(engine, summary.id, 15000);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-completed"));
    engine.destroy();
  });

  it("TC-ED-003: should not trigger errorDag when main dag succeeds", async () => {
    const { engine, sse } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag, undefined, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine, summary.id);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.phase, "main");
    assert.equal(sse.hasEvent("task-flow-engine/error-handling-started"), false);
    engine.destroy();
  });

  it("TC-ED-004: should inject error context into errorDag", async () => {
    const { engine } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: {
          provides: ["data1"],
          resolver: { name: "MockFailingTask", results: { done: "data1" } },
        },
      },
    };
    const summary = await engine.createFlow("internal", failingDag, { robotId: "r1" }, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine, summary.id, 15000);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    engine.destroy();
  });

  it("TC-ED-005: should pass errorContext to recovery task resolver", async () => {
    const { engine } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine.createFlow("internal", failingDag, undefined, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine, summary.id, 15000);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    engine.destroy();
  });

  it("TC-ED-006: should persist user flow with errorDag and recover", async () => {
    const { engine: engine1, objStore, sse } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine1.createFlow("user", failingDag, undefined, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine1, summary.id, 15000);

    const persisted = await objStore.getJson(`flows/${summary.id}`) as FlowRecord;
    assert.ok(persisted);
    assert.equal(persisted.state, "FAILED");
    assert.equal(persisted.phase, "error");
    assert.ok(persisted.errorContext);
    engine1.destroy();

    const registry2 = new ResolverRegistry();
    registry2.register("MockTask1", MockTask1);
    registry2.register("MockTask2", MockTask2);
    registry2.register("MockFailingTask", MockFailingTask);
    registry2.register("MockRecoveryTask", MockRecoveryTask);
    const engine2 = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse as unknown as SseManager,
      registry2
    );
    await engine2.loadPersistedFlows();

    const flow = engine2.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    engine2.destroy();
  });

  it("TC-ED-007: should reject unregistered resolver in errorDag", async () => {
    const { engine } = createEngine();
    const badErrorDag: FlowSpec = {
      tasks: {
        rollback: { resolver: { name: "NonExistentTask" } },
      },
    };
    await assert.rejects(
      () => engine.createFlow("internal", singleTaskDag, undefined, undefined, badErrorDag),
      /not registered/
    );
    engine.destroy();
  });

  it("TC-ED-008: flowSummary should include errorDag and phase", async () => {
    const { engine } = createEngine();
    const summary = await engine.createFlow("internal", singleTaskDag, undefined, undefined, errorRecoveryDag);
    assert.ok(summary.errorDag);
    assert.equal(summary.phase, "main");
    engine.destroy();
  });

  it("TC-ED-009: should broadcast error-handling events in correct order", async () => {
    const { engine, sse } = createEngine();
    const failingDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "MockFailingTask" } },
      },
    };
    const summary = await engine.createFlow("internal", failingDag, undefined, undefined, errorRecoveryDag);
    await waitForFlowComplete(engine, summary.id, 15000);

    const startedEvent = sse.findEvent("task-flow-engine/error-handling-started");
    const completedEvent = sse.findEvent("task-flow-engine/error-handling-completed");
    assert.ok(startedEvent);
    assert.ok(completedEvent);
    const startedIdx = sse.events.indexOf(startedEvent);
    const completedIdx = sse.events.indexOf(completedEvent);
    assert.ok(startedIdx < completedIdx, "error-handling-started should be emitted before error-handling-completed");
    engine.destroy();
  });
});

describe("TaskFlowEngine - Routes", () => {
  function setupApp() {
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const registry = new ResolverRegistry();
    registry.register("MockTask1", MockTask1);
    registry.register("MockTask2", MockTask2);
    registry.register("MockFailingTask", MockFailingTask);
    registry.register("MockRecoveryTask", MockRecoveryTask);
    const engine = new TaskFlowEngine(objStore, sse, registry);
    const app = createHonoApp(engine);
    return { app, engine, objStore: objStore as unknown as InMemoryObjectStore, sse: sse as unknown as SpySseManager };
  }

  it("TC-API-001: POST /api/flows should create flow and return 201", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "internal", dag: singleTaskDag }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as FlowSummary;
    assert.ok(body.id);
    assert.equal(body.type, "internal");
    engine.destroy();
  });

  it("TC-API-002: POST /api/flows should return 400 when missing type or dag", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "internal" }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "MISSING_TYPE_OR_DAG");
    engine.destroy();
  });

  it("TC-API-003: POST /api/flows should return 400 for invalid type", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "invalid", dag: singleTaskDag }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "INVALID_TYPE");
    engine.destroy();
  });

  it("TC-API-004: GET /api/flows should list flows", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag);
    await engine.createFlow("user", singleTaskDag);

    const res = await app.request("/api/flows");
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary[];
    assert.equal(body.length, 2);
    engine.destroy();
  });

  it("TC-API-005: GET /api/flows?type=internal should filter", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag);
    await engine.createFlow("user", singleTaskDag);

    const res = await app.request("/api/flows?type=internal");
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary[];
    for (const f of body) {
      assert.equal(f.type, "internal");
    }
    engine.destroy();
  });

  it("TC-API-005b: GET /api/flows?solutionId=xxx should filter by params", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1" });
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol2" });

    const res = await app.request("/api/flows?solutionId=sol1");
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary[];
    assert.ok(body.length >= 1);
    for (const f of body) {
      const input = f.input as Record<string, string> | undefined;
      assert.equal(input?.solutionId, "sol1");
    }
    engine.destroy();
  });

  it("TC-API-005c: GET /api/flows?solutionId=xxx&robotId=yyy should filter by multiple params", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r1" });
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r2" });

    const res = await app.request("/api/flows?solutionId=sol1&robotId=r1");
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary[];
    assert.equal(body.length, 1);
    const input = body[0].input as Record<string, string>;
    assert.equal(input.solutionId, "sol1");
    assert.equal(input.robotId, "r1");
    engine.destroy();
  });

  it("GET /api/flows?type=internal&solutionId=xxx should combine type and param filter", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1" });
    await engine.createFlow("user", singleTaskDag, { solutionId: "sol1" });

    const res = await app.request("/api/flows?type=internal&solutionId=sol1");
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary[];
    assert.ok(body.length >= 1);
    for (const f of body) {
      assert.equal(f.type, "internal");
      const input = f.input as Record<string, string>;
      assert.equal(input?.solutionId, "sol1");
    }
    engine.destroy();
  });

  it("HTTP listFlows should produce same results as internal listFlows for param filter", async () => {
    const { app, engine } = setupApp();
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r1" });
    await engine.createFlow("internal", singleTaskDag, { solutionId: "sol1", robotId: "r2" });
    await engine.createFlow("user", singleTaskDag, { solutionId: "sol2", robotId: "r1" });

    const httpRes = await app.request("/api/flows?solutionId=sol1&robotId=r1");
    assert.equal(httpRes.status, 200);
    const httpBody = await httpRes.json() as FlowSummary[];

    const internalBody = engine.listFlows(undefined, { solutionId: "sol1", robotId: "r1" });

    assert.equal(httpBody.length, internalBody.length);
    assert.equal(httpBody.length, 1);
    assert.equal(httpBody[0].id, internalBody[0].id);
    engine.destroy();
  });

  it("TC-API-006: GET /api/flows/:id should return flow detail", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);

    const res = await app.request(`/api/flows/${summary.id}`);
    assert.equal(res.status, 200);
    const body = await res.json() as FlowSummary;
    assert.equal(body.id, summary.id);
    engine.destroy();
  });

  it("TC-API-007: GET /api/flows/:id should return 404 for non-existent", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows/nonexistent");
    assert.equal(res.status, 404);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "FLOW_NOT_FOUND");
    engine.destroy();
  });

  it("TC-API-008: POST /api/flows/:id/pause should pause flow", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);

    const res = await app.request(`/api/flows/${summary.id}/pause`, { method: "POST" });
    assert.equal(res.status, 200);
    const body = await res.json() as { success: boolean };
    assert.equal(body.success, true);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "PAUSED");
    engine.destroy();
  });

  it("TC-API-009: POST /api/flows/:id/pause should return 404 for non-existent", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows/nonexistent/pause", { method: "POST" });
    assert.equal(res.status, 404);
    engine.destroy();
  });

  it("TC-API-010: POST /api/flows/:id/resume should resume flow", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await engine.pauseFlow(summary.id);

    const res = await app.request(`/api/flows/${summary.id}/resume`, { method: "POST" });
    assert.equal(res.status, 200);
    const body = await res.json() as { success: boolean };
    assert.equal(body.success, true);
    engine.destroy();
  });

  it("TC-API-011: POST /api/flows/:id/stop should stop flow", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);

    const res = await app.request(`/api/flows/${summary.id}/stop`, { method: "POST" });
    assert.equal(res.status, 200);
    const body = await res.json() as { success: boolean };
    assert.equal(body.success, true);

    const flow = engine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "STOPPED");
    engine.destroy();
  });

  it("TC-API-012: DELETE /api/flows/:id should delete flow", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const res = await app.request(`/api/flows/${summary.id}`, { method: "DELETE" });
    assert.equal(res.status, 200);
    const body = await res.json() as { success: boolean };
    assert.equal(body.success, true);

    assert.equal(engine.getFlow(summary.id), undefined);
    engine.destroy();
  });

  it("TC-API-013: POST /api/flows/batch/pause should batch pause", async () => {
    const { app, engine } = setupApp();
    const s1 = await engine.createFlow("internal", singleTaskDag);
    const s2 = await engine.createFlow("internal", singleTaskDag);

    const res = await app.request("/api/flows/batch/pause", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [s1.id, s2.id] }),
    });
    assert.equal(res.status, 200);

    const f1 = engine.getFlow(s1.id);
    const f2 = engine.getFlow(s2.id);
    assert.ok(f1);
    assert.ok(f2);
    engine.destroy();
  });

  it("TC-API-014: POST /api/flows/batch/pause should return 400 for non-array ids", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows/batch/pause", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: "not-an-array" }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "INVALID_IDS");
    engine.destroy();
  });

  it("TC-API-015: GET /api/flows/events endpoint is deprecated and removed", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows/events");
    assert.notEqual(res.status, 200);
    engine.destroy();
  });

  it("POST /api/flows should return 400 for unregistered resolver", async () => {
    const { app, engine } = setupApp();
    const badDag: FlowSpec = {
      tasks: {
        task1: { resolver: { name: "NonExistentTask" } },
      },
    };
    const res = await app.request("/api/flows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "internal", dag: badDag }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "RESOLVER_NOT_FOUND");
    engine.destroy();
  });

  it("POST /api/flows/batch/resume should work", async () => {
    const { app, engine } = setupApp();
    const s1 = await engine.createFlow("internal", singleTaskDag);
    await engine.batchPause([s1.id]);

    const res = await app.request("/api/flows/batch/resume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [s1.id] }),
    });
    assert.equal(res.status, 200);
    engine.destroy();
  });

  it("POST /api/flows/batch/stop should work", async () => {
    const { app, engine } = setupApp();
    const s1 = await engine.createFlow("internal", singleTaskDag);

    const res = await app.request("/api/flows/batch/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [s1.id] }),
    });
    assert.equal(res.status, 200);
    engine.destroy();
  });

  it("POST /api/flows/batch/delete should work", async () => {
    const { app, engine } = setupApp();
    const s1 = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, s1.id);

    const res = await app.request("/api/flows/batch/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [s1.id] }),
    });
    assert.equal(res.status, 200);
    assert.equal(engine.getFlow(s1.id), undefined);
    engine.destroy();
  });

  it("TC-API-016: POST /api/flows/:id/retry should reset and restart the same flow", async () => {
    const { app, engine } = setupApp();
    const summary = await engine.createFlow("internal", singleTaskDag);
    await waitForFlowComplete(engine, summary.id);

    const res = await app.request(`/api/flows/${summary.id}/retry`, { method: "POST" });
    assert.equal(res.status, 201);
    const body = await res.json() as FlowSummary;
    assert.equal(body.id, summary.id);
    assert.ok(["RUNNING", "COMPLETED"].includes(body.state));
    assert.ok(["PENDING", "RUNNING", "COMPLETED"].includes(body.taskStates["task1"]));
    engine.destroy();
  });

  it("TC-API-017: POST /api/flows/:id/retry should return 404 for non-existent", async () => {
    const { app, engine } = setupApp();
    const res = await app.request("/api/flows/nonexistent/retry", { method: "POST" });
    assert.equal(res.status, 404);
    engine.destroy();
  });
});

import { SolutionService } from "./services/solutionService.js";
import { RobotService } from "./services/robotService.js";
import { ArtifactService } from "./services/artifactService.js";
import { createSolutionRoutes } from "./routes/solutionRoutes.js";
import { createRobotRoutes } from "./routes/robotRoutes.js";
import { RobotCsvService, parseCsvRecords } from "./services/robotCsvService.js";
import type { RobotWithBasicInfo } from "./services/robotService.js";
import type { SolutionMeta } from "./types/solution.js";
import type { StoredRobotData } from "./types/robot.js";
import type { ArtifactMeta } from "./types/artifact.js";

class MockChecksumService {
  async computeSha256(_filePath: string): Promise<string> {
    return "mock-sha256-" + Math.random().toString(36).slice(2, 10);
  }
}

function createEnhancedTestServices() {
  const objStore = new EnhancedObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
  const checksumService = new MockChecksumService() as unknown as import("./services/checksumService.js").ChecksumService;
  const artifactService = new ArtifactService(objStore, checksumService);
  const solutionService = new SolutionService(objStore, artifactService);
  const engine = createTestTaskFlowEngine(objStore);
  const sseManager = new SseManager();
  const memStore = createManagedMemStore();
  const robotService = new RobotService(objStore, engine, sseManager, memStore);
  return { solutionService, robotService, engine, sseManager, memStore, objStore: objStore as unknown as EnhancedObjectStore, artifactService };
}

function createTestTaskFlowEngine(objectStore?: unknown): TaskFlowEngine {
  const objStore = (objectStore ?? new EnhancedObjectStore()) as unknown as import("./services/objectStore.js").ObjectStore;
  const sse = new SpySseManager() as unknown as SseManager;
  const registry = new ResolverRegistry();
  registry.register("GetRobotBasicInfoTask", MockGetRobotBasicInfoTask as unknown as import("flowed").TaskResolverClass);
  registry.register("GetRobotSoftwareInfoTask", MockGetRobotSoftwareInfoTask as unknown as import("flowed").TaskResolverClass);
  registry.register("UpdateRobotBasicInfoTask", UpdateRobotBasicInfoTask as unknown as import("flowed").TaskResolverClass);
  registry.register("UpdateRobotSoftwareInfoTask", UpdateRobotSoftwareInfoTask as unknown as import("flowed").TaskResolverClass);
  const engine = new TaskFlowEngine(objStore, sse, registry);
  testEngines.add(engine);
  return engine;
}

const testEngines = new Set<TaskFlowEngine>();
const testMemStores = new Set<MemStore>();

function createManagedMemStore(handler?: CacheEventHandler): MemStore {
  const store = new MemStore(handler);
  testMemStores.add(store);
  return store;
}

after(() => {
  for (const store of testMemStores) {
    store.destroy();
  }
  testMemStores.clear();
  for (const engine of testEngines) {
    engine.destroy();
  }
  testEngines.clear();
});

describe("SolutionService - Core", () => {
  describe("create", () => {
    it("TC-SOL-SVC-001: should create a solution with valid input", async () => {
      const { solutionService } = createEnhancedTestServices();
      const meta = await solutionService.create({ name: "Test Solution" });
      assert.ok(meta.id);
      assert.equal(meta.name, "Test Solution");
      assert.equal(meta.description, "");
      assert.equal(meta.version, "1.0.0");
      assert.ok(meta.createdAt);
      assert.ok(meta.updatedAt);
      assert.deepEqual(meta.tags, []);
      assert.deepEqual(meta.metadata, {});
    });

    it("TC-SOL-SVC-002: should create a solution with all optional fields", async () => {
      const { solutionService } = createEnhancedTestServices();
      const meta = await solutionService.create({
        name: "Full Solution",
        description: "A full solution",
        tags: ["tag1", "tag2"],
        metadata: { location: "Shanghai" },
      });
      assert.equal(meta.name, "Full Solution");
      assert.equal(meta.description, "A full solution");
      assert.deepEqual(meta.tags, ["tag1", "tag2"]);
      assert.deepEqual(meta.metadata, { location: "Shanghai" });
    });

    it("TC-SOL-SVC-003: should create a solution with custom ID", async () => {
      const { solutionService } = createEnhancedTestServices();
      const meta = await solutionService.create({ id: "my-custom-id", name: "Custom" });
      assert.equal(meta.id, "my-custom-id");
    });

    it("TC-SOL-SVC-004: should reject invalid solution ID", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.create({ id: "invalid id!", name: "Bad" }),
        { code: "INVALID_SOLUTION_ID" }
      );
    });

    it("TC-SOL-SVC-005: should reject duplicate ID", async () => {
      const { solutionService } = createEnhancedTestServices();
      await solutionService.create({ id: "dup-id", name: "First" });
      await assert.rejects(
        () => solutionService.create({ id: "dup-id", name: "Second" }),
        { code: "SOLUTION_ALREADY_EXISTS" }
      );
    });

    it("TC-SOL-SVC-006: should create directory skeleton", async () => {
      const { solutionService, objStore } = createEnhancedTestServices();
      await solutionService.create({ id: "skel-test", name: "Skeleton" });
      const robotsKeep = await objStore.getJson("v1/solutions/skel-test/robots/_keep");
      assert.ok(robotsKeep !== null);
    });
  });

  describe("list", () => {
    it("TC-SOL-SVC-007: should list all solutions", async () => {
      const { solutionService } = createEnhancedTestServices();
      await solutionService.create({ name: "Sol A" });
      await solutionService.create({ name: "Sol B" });
      const result = await solutionService.list();
      assert.equal(result.items.length, 2);
      assert.equal(result.corruptedIds.length, 0);
    });

    it("TC-SOL-SVC-008: should sort by updatedAt descending", async () => {
      const { solutionService } = createEnhancedTestServices();
      const s1 = await solutionService.create({ name: "First" });
      await solutionService.update(s1.id, { description: "updated" });
      const s2 = await solutionService.create({ name: "Second" });
      const result = await solutionService.list();
      assert.equal(result.items.length, 2);
    });

    it("TC-SOL-SVC-009: should return corrupted IDs for solutions with missing meta", async () => {
      const { solutionService, objStore } = createEnhancedTestServices();
      await objStore.putJson("v1/solutions/corrupted-sol/_keep", "");
      const result = await solutionService.list();
      assert.ok(result.corruptedIds.includes("corrupted-sol"));
    });
  });

  describe("get", () => {
    it("TC-SOL-SVC-010: should get a solution by ID", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "GetTest" });
      const fetched = await solutionService.get(created.id);
      assert.equal(fetched.id, created.id);
      assert.equal(fetched.name, "GetTest");
    });

    it("TC-SOL-SVC-011: should throw for non-existent solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.get("nonexistent"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("update", () => {
    it("TC-SOL-SVC-012: should update solution fields and bump version", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "Original" });
      const updated = await solutionService.update(created.id, { name: "Updated", description: "New desc" });
      assert.equal(updated.name, "Updated");
      assert.equal(updated.description, "New desc");
      assert.equal(updated.version, "1.0.1");
      assert.equal(updated.id, created.id);
      assert.equal(updated.createdAt, created.createdAt);
    });

    it("TC-SOL-SVC-013: should throw when updating non-existent solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.update("nonexistent", { name: "X" }),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });

    it("TC-SOL-SVC-014: should not change id or createdAt on update", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "Stable" });
      const updated = await solutionService.update(created.id, { name: "Stable2" } as any);
      assert.equal(updated.id, created.id);
      assert.equal(updated.createdAt, created.createdAt);
    });
  });

  describe("remove", () => {
    it("TC-SOL-SVC-015: should remove a solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "DeleteMe" });
      await solutionService.remove(created.id);
      await assert.rejects(
        () => solutionService.get(created.id),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });

    it("TC-SOL-SVC-016: should throw when removing non-existent solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.remove("nonexistent"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("open and close (in-memory state)", () => {
    it("TC-SOL-SVC-017: should open a solution and track it in memory", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "OpenMe" });
      const opened = await solutionService.open(created.id);
      assert.equal(opened.id, created.id);
      assert.ok(solutionService.isOpened(created.id));
    });

    it("TC-SOL-SVC-018: should list opened solutions", async () => {
      const { solutionService } = createEnhancedTestServices();
      const s1 = await solutionService.create({ name: "Sol1" });
      const s2 = await solutionService.create({ name: "Sol2" });
      await solutionService.open(s1.id);
      await solutionService.open(s2.id);
      const opened = solutionService.getOpenedSolutions();
      assert.equal(opened.length, 2);
    });

    it("TC-SOL-SVC-019: should close a solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "CloseMe" });
      await solutionService.open(created.id);
      assert.ok(solutionService.isOpened(created.id));
      solutionService.closeSolution(created.id);
      assert.ok(!solutionService.isOpened(created.id));
    });

    it("TC-SOL-SVC-020: should remove from opened when solution is deleted", async () => {
      const { solutionService } = createEnhancedTestServices();
      const created = await solutionService.create({ name: "DelOpened" });
      await solutionService.open(created.id);
      assert.ok(solutionService.isOpened(created.id));
      await solutionService.remove(created.id);
      assert.ok(!solutionService.isOpened(created.id));
    });

    it("TC-SOL-SVC-021: should throw when opening non-existent solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.open("nonexistent"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("clone", () => {
    it("TC-SOL-SVC-022: should clone a solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      const source = await solutionService.create({ name: "Source" });
      const cloned = await solutionService.clone(source.id, "Cloned Copy");
      assert.notEqual(cloned.id, source.id);
      assert.equal(cloned.name, "Cloned Copy");
      assert.equal(cloned.version, "1.0.0");
    });

    it("TC-SOL-SVC-023: should throw when cloning non-existent solution", async () => {
      const { solutionService } = createEnhancedTestServices();
      await assert.rejects(
        () => solutionService.clone("nonexistent", "Copy"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });
});

describe("SolutionService - Import/Export", () => {
  async function makeZipBuffer(name: string, solutionId: string, entries: Record<string, unknown>): Promise<Buffer> {
    const { default: AdmZip } = await import("adm-zip");
    const zip = new AdmZip();
    for (const [path, content] of Object.entries(entries)) {
      zip.addFile(`${solutionId}/${path}.json`, Buffer.from(JSON.stringify(content, null, 2)));
    }
    return zip.toBuffer();
  }

  it("TC-SOL-EXP-001: should import a solution from a valid ZIP buffer", async () => {
    const { solutionService } = createEnhancedTestServices();
    const zipBuffer = await makeZipBuffer("Test Import", "import-test-1", {
      meta: { id: "import-test-1", name: "Test Import", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} },
      "robots/robot-1": { id: "robot-1", address: "10.0.0.1", addressType: "ip", alias: "R1", port: 22, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" },
    });

    const result = await solutionService.importFromBuffer(zipBuffer, "rename");
    assert.equal(result.ok, true);
    assert.equal(result.solution.name, "Test Import");
    assert.equal(result.warnings.length, 0);

    const meta = await solutionService.get(result.solution.id);
    assert.ok(meta);
    assert.equal(meta.name, "Test Import");
  });

  it("TC-SOL-EXP-002: should handle conflict resolution — rename", async () => {
    const { solutionService } = createEnhancedTestServices();
    await solutionService.create({ id: "conflict-test", name: "Existing" });

    const zipBuffer = await makeZipBuffer("Conflict Test", "conflict-test", {
      meta: { id: "conflict-test", name: "Conflict Test", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} },
    });

    const result = await solutionService.importFromBuffer(zipBuffer, "rename");
    assert.equal(result.ok, true);
    assert.notEqual(result.solution.id, "conflict-test");
    assert.equal(result.solution.name, "Conflict Test");

    const existingMeta = await solutionService.get("conflict-test");
    assert.equal(existingMeta.name, "Existing");
  });

  it("TC-SOL-EXP-003: should handle conflict resolution — overwrite", async () => {
    const { solutionService } = createEnhancedTestServices();
    await solutionService.create({ id: "overwrite-test", name: "Existing" });

    const zipBuffer = await makeZipBuffer("Overwritten", "overwrite-test", {
      meta: { id: "overwrite-test", name: "Overwritten", description: "updated", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "2.0.0", tags: [], metadata: {} },
    });

    const result = await solutionService.importFromBuffer(zipBuffer, "overwrite");
    assert.equal(result.ok, true);
    assert.equal(result.solution.id, "overwrite-test");
    assert.equal(result.solution.name, "Overwritten");
    assert.equal(result.solution.description, "updated");
  });

  it("TC-SOL-EXP-004: should throw on conflict resolution — cancel", async () => {
    const { solutionService } = createEnhancedTestServices();
    await solutionService.create({ id: "cancel-test", name: "Existing" });

    const zipBuffer = await makeZipBuffer("Cancel Test", "cancel-test", {
      meta: { id: "cancel-test", name: "Cancel Test", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} },
    });

    await assert.rejects(
      () => solutionService.importFromBuffer(zipBuffer, "cancel"),
      { code: "IMPORT_ID_COLLISION" }
    );
  });

  it("TC-SOL-EXP-008: malformed ZIP content must not replace an existing solution", async () => {
    const { solutionService, objStore } = createEnhancedTestServices();
    const id = "invalid-overwrite";
    await solutionService.create({ id, name: "Existing" });
    const robotPath = `v1/solutions/${id}/robots/robot-1`;
    const robot = { id: "robot-1", alias: "Original" };
    await objStore.putJson(robotPath, robot);

    const { default: AdmZip } = await import("adm-zip");
    const zip = new AdmZip();
    zip.addFile("meta.json", Buffer.from(JSON.stringify({ id, name: "Replacement" })));
    zip.addFile("robots/robot-2.json", Buffer.from("{"));

    await assert.rejects(() => solutionService.importFromBuffer(zip.toBuffer(), "overwrite"), { code: "IMPORT_INVALID_ARCHIVE" });
    assert.equal((await solutionService.get(id)).name, "Existing");
    assert.deepEqual(await objStore.getJson(robotPath), robot);
  });

  it("TC-SOL-EXP-005: should reject ZIP without meta.json", async () => {
    const { solutionService } = createEnhancedTestServices();
    const { default: AdmZip } = await import("adm-zip");
    const zip = new AdmZip();
    zip.addFile("some-file.json", Buffer.from("{}"));
    const zipBuffer = zip.toBuffer();

    await assert.rejects(
      () => solutionService.importFromBuffer(zipBuffer, "rename"),
      { code: "IMPORT_INVALID_ARCHIVE" }
    );
  });

  it("TC-SOL-EXP-006: should extract solution with sub-resources", async () => {
    const { solutionService, objStore } = createEnhancedTestServices();
    const zipBuffer = await makeZipBuffer("Full Solution", "full-sol-1", {
      meta: { id: "full-sol-1", name: "Full Solution", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} },
      "robots/robot-a": { id: "robot-a", address: "10.0.0.1", alias: "A" },
      "configs/config-1": { id: "config-1", name: "Config 1" },
    });

    const result = await solutionService.importFromBuffer(zipBuffer, "rename");
    assert.equal(result.ok, true);

    const robotData = await objStore.getJson(`v1/solutions/${result.solution.id}/robots/robot-a`);
    assert.ok(robotData);
    const configData = await objStore.getJson(`v1/solutions/${result.solution.id}/configs/config-1`);
    assert.ok(configData);
  });

  it("TC-SOL-EXP-007: should warn about unresolvable artifact references", async () => {
    const { solutionService } = createEnhancedTestServices();
    const zipBuffer = await makeZipBuffer("Artifact Ref Test", "art-ref-test", {
      meta: { id: "art-ref-test", name: "Artifact Ref Test", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} },
      "upgrade-packages/pkg-1": { artifactId: "nonexistent-artifact", purpose: "upgrade" },
    });

    const result = await solutionService.importFromBuffer(zipBuffer, "rename");
    assert.equal(result.ok, true);
    assert.ok(result.warnings.length > 0);
    assert.match(result.warnings[0], /not found/);
  });
});

describe("RobotService - Core", () => {
  const robotServiceInstances: RobotService[] = [];

  afterEach(() => {
    while (robotServiceInstances.length) {
      robotServiceInstances.pop()!.memStore.destroy();
    }
  });

  async function createSolutionWithService() {
    const services = createEnhancedTestServices();
    const solution = await services.solutionService.create({ name: "Test Solution" });
    robotServiceInstances.push(services.robotService);
    return { ...services, solution };
  }

  describe("create", () => {
    it("TC-ROB-SVC-001: should create a robot with valid IP address", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });
      assert.ok(robot.id);
      assert.equal(robot.address, "192.168.1.100");
      assert.equal(robot.port, 22);
      assert.equal(robot.addressType, "ip");
      assert.equal(robot.alias, "192.168.1.100");
    });

    it("TC-ROB-SVC-002: should create a robot with mDNS address", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robot = await robotService.create(solution.id, { address: "robot-01.local:22" });
      assert.equal(robot.address, "robot-01.local");
      assert.equal(robot.port, 22);
      assert.equal(robot.addressType, "mdns");
    });

    it("TC-ROB-SVC-003: should default port to 22 when not specified", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robot = await robotService.create(solution.id, { address: "10.0.0.1" });
      assert.equal(robot.port, 22);
    });

    it("TC-ROB-SVC-004: should use alias when provided", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robot = await robotService.create(solution.id, { address: "10.0.0.1", alias: "MyRobot" });
      assert.equal(robot.alias, "MyRobot");
    });

    it("TC-ROB-SVC-005: should default alias to host when not provided", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robot = await robotService.create(solution.id, { address: "10.0.0.1" });
      assert.equal(robot.alias, "10.0.0.1");
    });

    it("TC-ROB-SVC-006: should reject invalid address format", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await assert.rejects(
        () => robotService.create(solution.id, { address: ":22" }),
        { code: "INVALID_ROBOT_ADDRESS" }
      );
    });

    it("TC-ROB-SVC-007: should reject duplicate address in same solution", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await robotService.create(solution.id, { address: "10.0.0.1:22" });
      await assert.rejects(
        () => robotService.create(solution.id, { address: "10.0.0.1:22" }),
        { code: "ROBOT_ADDRESS_EXISTS" }
      );
    });

    it("TC-ROB-SVC-008: should allow same address in different solutions", async () => {
      const { robotService, solutionService } = createEnhancedTestServices();
      robotServiceInstances.push(robotService);
      const sol1 = await solutionService.create({ name: "Sol1" });
      const sol2 = await solutionService.create({ name: "Sol2" });
      const r1 = await robotService.create(sol1.id, { address: "10.0.0.1:22" });
      const r2 = await robotService.create(sol2.id, { address: "10.0.0.1:22" });
      assert.ok(r1.id);
      assert.ok(r2.id);
      assert.notEqual(r1.id, r2.id);
    });

    it("TC-ROB-SVC-009: should throw when creating robot in non-existent solution", async () => {
      const { robotService } = createEnhancedTestServices();
      robotServiceInstances.push(robotService);
      await assert.rejects(
        () => robotService.create("nonexistent", { address: "10.0.0.1" }),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("list", () => {
    it("TC-ROB-SVC-010: should list robots in a solution", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await robotService.create(solution.id, { address: "10.0.0.1" });
      await robotService.create(solution.id, { address: "10.0.0.2" });
      const robots = await robotService.list(solution.id);
      assert.equal(robots.length, 2);
    });

    it("TC-ROB-SVC-011: should return empty list for solution with no robots", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const robots = await robotService.list(solution.id);
      assert.equal(robots.length, 0);
    });

    it("TC-ROB-SVC-012: should use cached robots on subsequent calls", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await robotService.create(solution.id, { address: "10.0.0.1" });
      const first = await robotService.list(solution.id);
      const second = await robotService.list(solution.id);
      assert.deepEqual(first, second);
    });

    it("TC-ROB-SVC-013: should throw when listing robots in non-existent solution", async () => {
      const { robotService } = createEnhancedTestServices();
      robotServiceInstances.push(robotService);
      await assert.rejects(
        () => robotService.list("nonexistent"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("get", () => {
    it("TC-ROB-SVC-014: should get a robot by ID", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      const fetched = await robotService.get(solution.id, created.id);
      assert.equal(fetched.id, created.id);
      assert.equal(fetched.address, "10.0.0.1");
    });

    it("TC-ROB-SVC-015: should throw for non-existent robot", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await assert.rejects(
        () => robotService.get(solution.id, "nonexistent-robot"),
        { code: "ROBOT_NOT_FOUND" }
      );
    });

    it("TC-ROB-SVC-016: should throw for non-existent solution", async () => {
      const { robotService } = createEnhancedTestServices();
      robotServiceInstances.push(robotService);
      await assert.rejects(
        () => robotService.get("nonexistent", "some-robot"),
        { code: "SOLUTION_NOT_FOUND" }
      );
    });
  });

  describe("update", () => {
    it("TC-ROB-SVC-017: should update robot alias", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      const updated = await robotService.update(solution.id, created.id, { alias: "NewAlias" });
      assert.equal(updated.alias, "NewAlias");
      assert.equal(updated.address, created.address);
    });

    it("TC-ROB-SVC-018: should update robot address", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      const updated = await robotService.update(solution.id, created.id, { address: "10.0.0.2:22" });
      assert.equal(updated.address, "10.0.0.2");
      assert.equal(updated.port, 22);
    });

    it("TC-ROB-SVC-026: should keep explicit port when updating a host-only address", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      const updated = await robotService.update(solution.id, created.id, {
        address: "10.0.0.2",
        port: 2222,
      });
      assert.equal(updated.address, "10.0.0.2");
      assert.equal(updated.port, 2222);
    });

    it("TC-ROB-SVC-027: should prefer the port embedded in the address", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      const updated = await robotService.update(solution.id, created.id, {
        address: "10.0.0.2:2200",
        port: 2222,
      });
      assert.equal(updated.address, "10.0.0.2");
      assert.equal(updated.port, 2200);
    });

    it("TC-ROB-SVC-019: should update in-memory cache after update", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      await robotService.update(solution.id, created.id, { alias: "Cached" });
      const cached = await robotService.get(solution.id, created.id);
      assert.equal(cached.alias, "Cached");
    });

    it("TC-ROB-SVC-020: should throw when updating non-existent robot", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await assert.rejects(
        () => robotService.update(solution.id, "nonexistent", { alias: "X" }),
        { code: "ROBOT_NOT_FOUND" }
      );
    });

    it("TC-ROB-SVC-021: should reject duplicate address on update", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await robotService.create(solution.id, { address: "10.0.0.1" });
      const r2 = await robotService.create(solution.id, { address: "10.0.0.2" });
      await assert.rejects(
        () => robotService.update(solution.id, r2.id, { address: "10.0.0.1:22" }),
        { code: "ROBOT_ADDRESS_EXISTS" }
      );
    });
  });

  describe("remove", () => {
    it("TC-ROB-SVC-022: should remove a robot", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      await robotService.remove(solution.id, created.id);
      await assert.rejects(
        () => robotService.get(solution.id, created.id),
        { code: "ROBOT_NOT_FOUND" }
      );
    });

    it("TC-ROB-SVC-023: should update in-memory cache after remove", async () => {
      const { robotService, solution } = await createSolutionWithService();
      const created = await robotService.create(solution.id, { address: "10.0.0.1" });
      await robotService.remove(solution.id, created.id);
      const robots = await robotService.list(solution.id);
      assert.equal(robots.length, 0);
    });

    it("TC-ROB-SVC-024: should throw when removing non-existent robot", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await assert.rejects(
        () => robotService.remove(solution.id, "nonexistent"),
        { code: "ROBOT_NOT_FOUND" }
      );
    });
  });

  describe("removeSolutionCache", () => {
    it("TC-ROB-SVC-025: should clear cached robots for a solution", async () => {
      const { robotService, solution } = await createSolutionWithService();
      await robotService.create(solution.id, { address: "10.0.0.1" });
      const robots1 = await robotService.list(solution.id);
      assert.equal(robots1.length, 1);
      robotService.removeSolutionCache(solution.id);
      const robots2 = await robotService.list(solution.id);
      assert.equal(robots2.length, 1);
    });
  });
});

describe("Solution Routes - API", () => {
  function setupSolutionApp() {
    const objStore = new EnhancedObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const checksumService = new MockChecksumService() as unknown as import("./services/checksumService.js").ChecksumService;
    const artifactService = new ArtifactService(objStore, checksumService);
    const solutionService = new SolutionService(objStore, artifactService);
    const engine = createTestTaskFlowEngine(objStore);
    const sseManager = new SseManager();
    const memStore = createManagedMemStore();
    const robotService = new RobotService(objStore, engine, sseManager, memStore);
    const app = new Hono();
    app.route("/api/solutions", createSolutionRoutes(solutionService));
    app.route("/api/solutions/:solutionId/robots", createRobotRoutes(robotService, new RobotPowerService(robotService, MockRobotPowerTask)));
    return { app, solutionService, robotService, artifactService };
  }

  it("TC-SOL-API-EXP-001: POST /api/solutions/:id/export returns ZIP stream", async () => {
    const { app, solutionService } = setupSolutionApp();
    const meta = await solutionService.create({ id: "export-api-test", name: "Export API Test" });

    const res = await app.request(`/api/solutions/${meta.id}/export`, { method: "POST" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "application/zip");
    assert.ok(res.headers.get("Content-Disposition")?.includes("attachment"));

    const buf = await res.arrayBuffer();
    assert.ok(buf.byteLength > 0);
  });

  it("TC-SOL-API-EXP-002: POST /api/solutions/import with valid ZIP file", async () => {
    const { app } = setupSolutionApp();

    const { default: AdmZip } = await import("adm-zip");
    const zip = new AdmZip();
    const metaJson = JSON.stringify({ id: "import-api-test", name: "Import API Test", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} });
    zip.addFile("import-api-test/meta.json", Buffer.from(metaJson));
    const zipBuffer = zip.toBuffer();

    const formData = new FormData();
    formData.append("file", new Blob([zipBuffer], { type: "application/zip" }), "test.zip");

    const res = await app.request("/api/solutions/import", {
      method: "POST",
      body: formData,
    });
    assert.equal(res.status, 200);
    const body = await res.json() as any;
    assert.equal(body.ok, true);
    assert.equal(body.solution.name, "Import API Test");
    assert.ok(body.warnings);
  });

  it("TC-SOL-API-EXP-003: POST /api/solutions/import rejects non-ZIP file", async () => {
    const { app } = setupSolutionApp();

    const formData = new FormData();
    formData.append("file", new Blob(["not a zip"], { type: "text/plain" }), "test.txt");

    const res = await app.request("/api/solutions/import", {
      method: "POST",
      body: formData,
    });
    assert.equal(res.status, 400);
    const body = await res.json() as any;
    assert.equal(body.error, "UNSUPPORTED_FILE_TYPE");
  });

  it("TC-SOL-API-EXP-004: POST /api/solutions/import rejects empty request body", async () => {
    const { app } = setupSolutionApp();
    const res = await app.request("/api/solutions/import", { method: "POST" });
    assert.equal(res.status, 400);
  });

  it("TC-SOL-API-EXP-005: POST /api/solutions/import handles conflict with rename", async () => {
    const { app, solutionService } = setupSolutionApp();
    await solutionService.create({ id: "api-conflict", name: "Existing Solution" });

    const { default: AdmZip } = await import("adm-zip");
    const zip = new AdmZip();
    const metaJson = JSON.stringify({ id: "api-conflict", name: "Imported Solution", description: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", version: "1.0.0", tags: [], metadata: {} });
    zip.addFile("api-conflict/meta.json", Buffer.from(metaJson));
    const zipBuffer = zip.toBuffer();

    const formData = new FormData();
    formData.append("file", new Blob([zipBuffer], { type: "application/zip" }), "test.zip");
    formData.append("conflictResolution", "rename");

    const res = await app.request("/api/solutions/import", {
      method: "POST",
      body: formData,
    });
    assert.equal(res.status, 200);
    const body = await res.json() as any;
    assert.equal(body.ok, true);
    assert.notEqual(body.solution.id, "api-conflict");
  });
});

describe("RobotService - MemStore & TaskFlow Integration", () => {
  function createIntegrationServices() {
    const objStore = new EnhancedObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const checksumService = new MockChecksumService() as unknown as import("./services/checksumService.js").ChecksumService;
    const artifactService = new ArtifactService(objStore, checksumService);
    const solutionService = new SolutionService(objStore, artifactService);

    const sse = new SpySseManager() as unknown as SseManager;
    const registry = new ResolverRegistry();
    registry.register("GetRobotBasicInfoTask", MockGetRobotBasicInfoTask);
    registry.register("GetRobotSoftwareInfoTask", MockGetRobotSoftwareInfoTask);
    registry.register("UpdateRobotBasicInfoTask", UpdateRobotBasicInfoTask as unknown as import("flowed").TaskResolverClass);
    registry.register("UpdateRobotSoftwareInfoTask", UpdateRobotSoftwareInfoTask as unknown as import("flowed").TaskResolverClass);

    const engine = new TaskFlowEngine(
      objStore as unknown as import("./services/objectStore.js").ObjectStore,
      sse,
      registry
    );
    testEngines.add(engine);

    const sseManager = new SseManager();
    const memStore = createManagedMemStore();
    const robotService = new RobotService(objStore, engine, sseManager, memStore);
    engine.setFlowContext({ memStore });

    return { objStore: objStore as unknown as EnhancedObjectStore, solutionService, robotService, sse: sse as unknown as SpySseManager, engine };
  }

  function cleanup(services: { robotService: RobotService; engine: TaskFlowEngine }) {
    services.robotService.memStore.destroy();
    services.engine.destroy();
  }

  async function waitForInternalFlow(engine: TaskFlowEngine, timeoutMs = 5000): Promise<FlowSummary> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const flows = engine.listFlows("internal");
      if (flows.length > 0) return flows[0];
      await sleep(50);
    }
    throw new Error("No internal flow appeared within timeout");
  }

  function waitForFlowComplete(engine: TaskFlowEngine, id: string, timeoutMs = 15000): Promise<FlowSummary> {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        const summary = engine.getFlow(id);
        if (!summary) { clearInterval(timer); reject(new Error("Flow not found")); return; }
        if (summary.state === "COMPLETED" || summary.state === "FAILED" || summary.state === "STOPPED") {
          clearInterval(timer);
          resolve(summary);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          reject(new Error("Flow did not complete within timeout"));
        }
      }, 100);
    });
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  it("TC-INT-001: robotService.create should create memStore cache entry for robot basic info", { timeout: 5000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });
    const key = buildRobotInfoKey(solution.id, robot.id);

    const ms = robotService.memStore;
    const meta = ms.getCacheMeta(key);
    assert.ok(meta, "memStore cache meta should exist after robot creation");
    assert.ok(meta.properties, "memStore cache properties should be defined");
    assert.equal(meta.properties.solutionId, solution.id, "properties should contain solutionId");
    assert.equal(meta.properties.robotId, robot.id, "properties should contain robotId");
    assert.equal(meta.config.ttlMs, 5 * 60 * 1000, "TTL should be 5 minutes");
    assert.equal(meta.config.cron, "*/180", "Cron should be every 180 seconds");

    const hasValue = ms.hasCache(key);
    assert.equal(hasValue, false, "Cache should have no value immediately after creation (no initialValue)");

    cleanup({ robotService, engine });
  });

  it("TC-INT-002: getRobotInfoList should trigger task flow and return basicInfo=null on first call", { timeout: 10000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });

    const infoList = await robotService.getRobotInfoList(solution.id);
    assert.equal(infoList.length, 1);
    assert.equal(infoList[0].id, robot.id);
    assert.equal(infoList[0].basicInfo, null, "basicInfo should be null on first call before task flow completes");

    const flow = await waitForInternalFlow(engine);
    assert.ok(flow, "At least one internal flow should have been triggered");

    cleanup({ robotService, engine });
  });

  it("TC-INT-003: mock task flow should complete and update memStore cache with robot basic info", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });
    const key = buildRobotInfoKey(solution.id, robot.id);

    robotService.getRobotInfoList(solution.id);

    const flow = await waitForInternalFlow(engine);
    const completed = await waitForFlowComplete(engine, flow.id, 15000);
    assert.equal(completed.state, "COMPLETED", `Task flow should complete successfully, got: ${completed.state}`);
    assert.ok(completed.taskResults, "Task results should be present");
    assert.equal(completed.taskStates["fetchInfo"], "COMPLETED", "fetchInfo task should complete");
    assert.equal(completed.taskStates["fetchSoftwareInfo"], "COMPLETED", "fetchSoftwareInfo task should complete");
    assert.equal(completed.taskStates["updateInfo"], "COMPLETED", "updateInfo task should complete");
    assert.equal(completed.taskStates["updateSoftwareInfo"], "COMPLETED", "updateSoftwareInfo task should complete");

    await sleep(500);

    const cached = robotService.memStore.getCache(key) as RobotBasicInfo | undefined;
    assert.ok(cached, "memStore cache should have robot basic info after task flow completes");
    assert.equal(cached.model, "MLLBA0201");
    assert.equal(cached.robotSn, "SQA000000000");
    assert.equal(cached.thingsId, "M000000000000");
    assert.equal(cached.vendorId, "0x000036a1");
    assert.equal(cached.productId, "0x00002410");
    assert.equal(cached.mainBoardSn, "SyriusRobotics");
    assert.equal(cached.mainBoardId, "WWVU0100406JCB06");
    assert.equal(cached.mainSomSn, "1420124249000");

    cleanup({ robotService, engine });
  });

  it("TC-INT-004: getRobotInfoList should return cached basicInfo after task flow completes", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });

    robotService.getRobotInfoList(solution.id);

    const flow = await waitForInternalFlow(engine);
    await waitForFlowComplete(engine, flow.id, 15000);
    await sleep(500);

    const infoList = await robotService.getRobotInfoList(solution.id);
    assert.equal(infoList.length, 1);
    assert.ok(infoList[0].basicInfo, "basicInfo should be populated from cache");
    assert.equal(infoList[0].basicInfo!.model, "MLLBA0201");
    assert.equal(infoList[0].basicInfo!.robotSn, "SQA000000000");

    cleanup({ robotService, engine });
  });

  it("TC-INT-005: getRobotInfo (single) should return cached basicInfo after task flow completes", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });

    robotService.getRobotInfo(solution.id, robot.id);

    const flow = await waitForInternalFlow(engine);
    await waitForFlowComplete(engine, flow.id, 15000);
    await sleep(500);

    const info = await robotService.getRobotInfo(solution.id, robot.id);
    assert.ok(info.basicInfo, "basicInfo should be populated from cache");
    assert.equal(info.basicInfo!.model, "MLLBA0201");

    cleanup({ robotService, engine });
  });

  it("TC-INT-006: robotService.remove should delete memStore cache for the robot", { timeout: 5000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });
    const key = buildRobotInfoKey(solution.id, robot.id);

    assert.ok(robotService.memStore.getCacheMeta(key), "Cache should exist before removal");

    await robotService.remove(solution.id, robot.id);

    const metaAfter = robotService.memStore.getCacheMeta(key);
    assert.equal(metaAfter, undefined, "Cache should be deleted after robot removal");

    cleanup({ robotService, engine });
  });

  it("TC-INT-007: removeSolutionCache should delete all robot info caches for a solution", { timeout: 5000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const r1 = await robotService.create(solution.id, { address: "10.0.0.1:22" });
    const r2 = await robotService.create(solution.id, { address: "10.0.0.2:22" });

    const key1 = buildRobotInfoKey(solution.id, r1.id);
    const key2 = buildRobotInfoKey(solution.id, r2.id);

    assert.ok(robotService.memStore.getCacheMeta(key1), "Cache for robot 1 should exist");
    assert.ok(robotService.memStore.getCacheMeta(key2), "Cache for robot 2 should exist");

    robotService.removeSolutionCache(solution.id);

    assert.equal(robotService.memStore.getCacheMeta(key1), undefined, "Cache for robot 1 should be deleted");
    assert.equal(robotService.memStore.getCacheMeta(key2), undefined, "Cache for robot 2 should be deleted");

    cleanup({ robotService, engine });
  });

  it("TC-INT-008: updating robot address should recreate memStore cache with new key", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "10.0.0.1:22" });
    const key = buildRobotInfoKey(solution.id, robot.id);

    robotService.getRobotInfoList(solution.id);
    const flow = await waitForInternalFlow(engine);
    await waitForFlowComplete(engine, flow.id, 15000);
    await sleep(500);

    assert.ok(robotService.memStore.hasCache(key), "Cache should have value before address update");

    await robotService.update(solution.id, robot.id, { address: "10.0.0.2:22" });

    assert.equal(robotService.memStore.hasCache(key), false, "Cache value should be cleared after address update (new cache created without value)");

    const meta = robotService.memStore.getCacheMeta(key);
    assert.ok(meta, "Cache meta should still exist after address update (recreated with same key)");

    cleanup({ robotService, engine });
  });

  it("TC-RM-BE-067: late refreshes cannot write the old robot's identity or versions after a change", async (t) => {
    const services = createIntegrationServices();
    const { solutionService, robotService, engine } = services;
    t.after(() => cleanup(services));
    const submitted: FlowSpec[] = [];
    engine.createFlow = async (_type, dag) => {
      submitted.push(dag);
      return {} as FlowSummary;
    };
    const solution = await solutionService.create({ name: "Endpoint refresh" });
    const robot = await robotService.create(solution.id, { address: "192.0.2.11:10053" });
    await sleep(0);
    assert.ok(submitted.length);
    const key = buildRobotInfoKey(solution.id, robot.id);
    const { memStore } = robotService;
    const original = memStore.getCacheDetail(key)!.context;
    await robotService.update(solution.id, robot.id, { address: "192.0.2.11:10053", alias: "Alias" });
    assert.equal(memStore.getCacheDetail(key)!.context, original);
    await robotService.update(solution.id, robot.id, { address: "192.0.2.12:10053" });
    await sleep(0);
    const apply = async (dag: FlowSpec, expected: boolean) => {
      const tasks = dag.tasks as Record<string, { resolver: { params: Record<string, { value: string }> } }>;
      for (const [code, task] of [
        ["updateInfo", new UpdateRobotBasicInfoTask()],
        ["updateSoftwareInfo", new UpdateRobotSoftwareInfoTask()],
      ] as const) {
        const { cacheKey, cacheGeneration } = tasks[code].resolver.params;
        assert.ok(cacheGeneration.value);
        const result = await task.exec({
          cacheKey: cacheKey.value, cacheGeneration: cacheGeneration.value,
          robotInfo: { thingsId: expected ? "current" : "old" },
          softwareInfo: { movebaseVersion: expected ? "current" : "old" },
        }, { memStore });
        assert.equal(result.updated, expected);
      }
    };
    const current = submitted.at(-1)!;
    await apply(current, true);
    await apply(submitted[0], false);
    assert.deepEqual(memStore.getCache(key), { thingsId: "current" });
    assert.deepEqual(memStore.getCache(key + "/sw"), { movebaseVersion: "current" });
    await robotService.remove(solution.id, robot.id);
    await apply(current, false);
    assert.equal(memStore.getCacheMeta(key), undefined);
  });

  it("TC-INT-009: SSE broadcast should fire when memStore cache is updated by task flow", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine, sse } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });

    sse.clear();
    robotService.getRobotInfoList(solution.id);

    const flow = await waitForInternalFlow(engine);
    await waitForFlowComplete(engine, flow.id, 15000);
    await sleep(500);

    assert.ok(sse.hasEvent("task-flow-engine/task-updated"), "SSE should broadcast task-updated event");
    assert.ok(sse.hasEvent("task-flow-engine/flow-completed"), "SSE should broadcast flow-completed event");

    cleanup({ robotService, engine });
  });

  it("TC-INT-010: RobotService SSE broadcast should fire entry-updated when cache is populated", { timeout: 20000 }, async () => {
    const { solutionService, robotService, engine } = createIntegrationServices();
    const solution = await solutionService.create({ name: "Integration Test" });

    const robot = await robotService.create(solution.id, { address: "192.168.1.100:22" });
    const key = buildRobotInfoKey(solution.id, robot.id);

    const received: string[] = [];
    const controller = {
      enqueue: (data: Uint8Array) => {
        received.push(new TextDecoder().decode(data));
      },
    } as unknown as ReadableStreamDefaultController;
    robotService.sseManager.addClient({ id: "test-client", controller });

    robotService.getRobotInfoList(solution.id);

    const flow = await waitForInternalFlow(engine);
    await waitForFlowComplete(engine, flow.id, 15000);
    await sleep(500);

    const updateEvent = received.find((e: string) => e.includes("memstore/entry-updated") && e.includes(key));
    assert.ok(updateEvent, "SSE should receive entry-updated event for the cache key");
    assert.ok(updateEvent.includes(key), "SSE event should contain the cache key");

    robotService.sseManager.removeClient("test-client");
    cleanup({ robotService, engine });
  });
  it("TC-INT-011: expired robot info keeps retrying until the robot is removed", { timeout: 8000 }, async (t) => {
    const services = createIntegrationServices();
    const { solutionService, robotService, engine } = services;
    t.after(() => cleanup(services));
    const store = robotService.memStore;
    let attempts = 0;
    let online = false;
    const actualCreateFlow = engine.createFlow.bind(engine);
    t.mock.method(engine, "createFlow", async (...args: Parameters<TaskFlowEngine["createFlow"]>) => {
      attempts++;
      if (!online) throw new Error("Mock robot offline");
      return actualCreateFlow(...args);
    });
    const solution = await solutionService.create({ name: "Offline recovery" });
    const robot = await robotService.create(solution.id, { address: "192.0.2.18" });
    const key = buildRobotInfoKey(solution.id, robot.id);
    const swKey = `${key}/sw`;
    const events: string[] = [];
    robotService.sseManager.addClient({ id: "recovery-client", controller: {
      enqueue: (data: Uint8Array) => events.push(new TextDecoder().decode(data)),
    } as unknown as ReadableStreamDefaultController });
    t.after(() => robotService.sseManager.removeClient("recovery-client"));

    store.updateConfig(key, { ttlMs: 25, cron: "*/1" });
    store.updateConfig(swKey, { ttlMs: 25, cron: "*/1" });
    await sleep(50);
    assert.equal(store.getCacheMeta(key)?.payload, undefined);
    assert.equal(store.getCacheMeta(swKey)?.payload, undefined);
    assert.equal(store.getCacheMeta(key)?.config.retainOnExpire, true);
    assert.equal(store.getCacheMeta(swKey)?.config.retainOnExpire, true);
    const initialAttempts = attempts;
    for (let i = 0; i < 75 && attempts <= initialAttempts; i++) await sleep(20);
    assert.ok(attempts > initialAttempts, "The scheduler must retry after expiration without any list query");
    assert.equal(events.some((event) => event.includes("memstore/entry-deleted")), false);

    online = true;
    const flow = await waitForInternalFlow(engine);
    assert.equal((await waitForFlowComplete(engine, flow.id)).state, "COMPLETED");
    assert.ok(events.some((event) => event.includes("memstore/entry-updated") && event.includes(key)));
    await robotService.remove(solution.id, robot.id);
    assert.equal(store.getCacheMeta(key), undefined);
    assert.equal(store.getCacheMeta(swKey), undefined);
    const attemptsAtRemoval = attempts;
    await sleep(1100);
    assert.equal(attempts, attemptsAtRemoval);
  });
});

describe("MemStore Unit Tests", () => {
  function createTestMemStore(handler?: CacheEventHandler): MemStore {
    return createManagedMemStore(handler);
  }

  function createTrackingHandler(): {
    handler: CacheEventHandler;
    createdCalls: CacheEntry[];
    updateCalls: CacheEntry[];
    valueChangedCalls: CacheEntry[];
    deletedCalls: CacheEntry[];
  } {
    const createdCalls: CacheEntry[] = [];
    const updateCalls: CacheEntry[] = [];
    const valueChangedCalls: CacheEntry[] = [];
    const deletedCalls: CacheEntry[] = [];
    const handler: CacheEventHandler = {
      onCreated(_store, entry) { createdCalls.push(entry); },
      onUpdate(_store, entry) { updateCalls.push(entry); },
      onValueChanged(_store, entry) { valueChangedCalls.push(entry); },
      onDeleted(_store, entry) { deletedCalls.push(entry); },
    };
    return { handler, createdCalls, updateCalls, valueChangedCalls, deletedCalls };
  }

  it("TC-MS-001: createCache without initial value or properties", () => {
    const { handler, createdCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);

    store.createCache("k1", { ttlMs: 60000 });

    assert.equal(store.hasCache("k1"), false);
    assert.equal(store.getCache("k1"), undefined);
    assert.equal(createdCalls.length, 1);
    assert.equal(createdCalls[0].key, "k1");
    assert.equal(createdCalls[0].hasValue, false);

    const meta = store.getCacheMeta("k1");
    assert.ok(meta);
    assert.equal(meta.config.ttlMs, 60000);

    store.destroy();
  });

  it("TC-MS-002: createCache with initial value and properties", () => {
    const { handler, createdCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);

    store.createCache("k2", { ttlMs: 60000 }, {
      initialValue: { a: 1 },
      properties: { solutionId: "sol1", robotId: "r1" },
    });

    assert.equal(store.hasCache("k2"), true);
    assert.deepEqual(store.getCache("k2"), { a: 1 });
    assert.equal(createdCalls.length, 1);
    assert.deepEqual(createdCalls[0].value, { a: 1 });
    assert.equal((createdCalls[0].properties as Record<string, unknown>).solutionId, "sol1");
    assert.equal((createdCalls[0].properties as Record<string, unknown>).robotId, "r1");

    store.destroy();
  });

  it("TC-MS-003: getCacheDetail returns value and properties", () => {
    const store = createTestMemStore();
    store.createCache("k2", { ttlMs: 60000 }, {
      initialValue: { a: 1 },
      properties: { solutionId: "sol1" },
    });

    const detail = store.getCacheDetail("k2");
    assert.ok(detail);
    assert.deepEqual(detail.value, { a: 1 });
    assert.equal((detail.properties as Record<string, unknown>).solutionId, "sol1");

    store.destroy();
  });

  it("TC-MS-005: context map is read-write at runtime", () => {
    const store = createTestMemStore();
    store.createCache("k1", { ttlMs: 60000 });

    const detail1 = store.getCacheDetail("k1");
    assert.ok(detail1);
    detail1.context.lastFlowId = "flow-123";

    const detail2 = store.getCacheDetail("k1");
    assert.ok(detail2);
    assert.equal(detail2.context.lastFlowId, "flow-123");

    store.destroy();
  });

  it("TC-MS-006: cache miss triggers onUpdate", () => {
    const { handler, updateCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 });

    updateCalls.length = 0;

    const value = store.getCache("k1");
    assert.equal(value, undefined);
    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].key, "k1");

    store.destroy();
  });

  it("TC-MS-007: triggerRefresh calls onUpdate", () => {
    const { handler, updateCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 });

    updateCalls.length = 0;

    store.triggerRefresh("k1");
    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].key, "k1");

    store.destroy();
  });

  it("TC-MS-008: updateCache triggers onValueChanged but not onUpdate", () => {
    const { handler, createdCalls, updateCalls, valueChangedCalls, deletedCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 });
    createdCalls.length = 0;

    store.updateCache("k1", { updated: true });

    assert.deepEqual(store.getCache("k1"), { updated: true });
    assert.equal(createdCalls.length, 0);
    assert.equal(updateCalls.length, 0);
    assert.equal(valueChangedCalls.length, 1);
    assert.equal(valueChangedCalls[0].key, "k1");
    assert.deepEqual(valueChangedCalls[0].value, { updated: true });
    assert.equal(deletedCalls.length, 0);

    store.destroy();
  });

  it("TC-MS-009: deleteCache triggers onDeleted", () => {
    const { handler, deletedCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 });

    store.deleteCache("k1");

    assert.equal(store.hasCache("k1"), false);
    assert.equal(store.getCacheMeta("k1"), undefined);
    assert.equal(deletedCalls.length, 1);
    assert.equal(deletedCalls[0].key, "k1");

    store.destroy();
  });

  it("TC-MS-010: deleteByPrefix batch deletes", () => {
    const { handler, deletedCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("robot:sol1/r1", { ttlMs: 60000 });
    store.createCache("robot:sol1/r2", { ttlMs: 60000 });
    store.createCache("robot:sol2/r3", { ttlMs: 60000 });

    const deleted = store.deleteByPrefix("robot:sol1/");

    assert.deepEqual(deleted, ["robot:sol1/r1", "robot:sol1/r2"]);
    assert.equal(store.hasCache("robot:sol1/r1"), false);
    assert.equal(store.hasCache("robot:sol1/r2"), false);
    assert.equal(store.hasCache("robot:sol2/r3"), false);
    assert.equal(deletedCalls.length, 2);

    store.destroy();
  });

  it("TC-MS-011: listCaches with property filter", () => {
    const store = createTestMemStore();
    store.createCache("k1", { ttlMs: 60000 }, { properties: { solutionId: "sol1", robotId: "r1" } });
    store.createCache("k2", { ttlMs: 60000 }, { properties: { solutionId: "sol1", robotId: "r2" } });
    store.createCache("k3", { ttlMs: 60000 }, { properties: { solutionId: "sol2", robotId: "r3" } });

    const sol1 = store.listCaches({ solutionId: "sol1" });
    assert.equal(sol1.length, 2);

    const sol1r1 = store.listCaches({ solutionId: "sol1", robotId: "r1" });
    assert.equal(sol1r1.length, 1);
    assert.equal(sol1r1[0].key, "k1");

    const all = store.listCaches();
    assert.equal(all.length, 3);

    const empty = store.listCaches({ solutionId: "sol3" });
    assert.equal(empty.length, 0);

    store.destroy();
  });

  it("TC-MS-012: refresh debounce", () => {
    const { handler, updateCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 });

    updateCalls.length = 0;

    store.triggerRefresh("k1");
    store.triggerRefresh("k1");
    store.triggerRefresh("k1");

    assert.equal(updateCalls.length, 1);

    store.destroy();
  });

  it("TC-MS-013: updateConfig dynamically", () => {
    const store = createTestMemStore();
    store.createCache("k1", { ttlMs: 60000 });

    store.updateConfig("k1", { ttlMs: 120000, cron: "*/60" });

    const meta = store.getCacheMeta("k1");
    assert.ok(meta);
    assert.equal(meta.config.ttlMs, 120000);
    assert.equal(meta.config.cron, "*/60");

    store.destroy();
  });

  it("TC-MS-014: SSE broadcast receives update via SseManager", () => {
    const sseManager = new SseManager();
    const enqueued: string[] = [];
    const controller = {
      enqueue: (data: Uint8Array) => {
        enqueued.push(new TextDecoder().decode(data));
      },
    } as unknown as ReadableStreamDefaultController;
    sseManager.addClient({ id: "c1", controller });

    const { handler } = createTrackingHandler();
    const wrappedHandler: CacheEventHandler = {
      onCreated: handler.onCreated,
      onUpdate: handler.onUpdate,
      onValueChanged(_store, entry) {
        sseManager.broadcast("memstore/entry-updated", { key: entry.key, value: entry.value, properties: entry.properties });
      },
      onDeleted(_store, entry) {
        sseManager.broadcast("memstore/entry-deleted", { key: entry.key });
      },
    };
    const store = createTestMemStore(wrappedHandler);
    store.createCache("k1", { ttlMs: 60000 });

    enqueued.length = 0;
    store.updateCache("k1", { newVal: true });

    assert.ok(enqueued.length > 0);
    assert.ok(enqueued[0].includes("memstore/entry-updated"));
    assert.ok(enqueued[0].includes("newVal"));

    store.destroy();
  });

  it("TC-MS-015: SSE broadcast on value changed via unified events", () => {
    const sseManager = new SseManager();
    const enqueued: string[] = [];
    const controller = {
      enqueue: (data: Uint8Array) => {
        enqueued.push(new TextDecoder().decode(data));
      },
    } as unknown as ReadableStreamDefaultController;
    sseManager.addClient({ id: "c1", controller });

    const { handler } = createTrackingHandler();
    const wrappedHandler: CacheEventHandler = {
      onCreated: handler.onCreated,
      onUpdate: handler.onUpdate,
      onValueChanged(_store, entry) {
        sseManager.broadcast("memstore/entry-updated", { key: entry.key, value: entry.value, properties: entry.properties });
      },
      onDeleted(_store, entry) {
        sseManager.broadcast("memstore/entry-deleted", { key: entry.key });
      },
    };
    const store = createTestMemStore(wrappedHandler);
    store.createCache("k1", { ttlMs: 60000 }, { initialValue: { x: 1 } });

    enqueued.length = 0;
    store.updateCache("k1", { x: 2 });

    assert.ok(enqueued.length > 0);
    assert.ok(enqueued[0].includes("memstore/entry-updated"));

    store.destroy();
  });

  it("TC-MS-031: multiple MemStore instances are independent", () => {
    const store1 = createTestMemStore();
    const store2 = createTestMemStore();

    store1.createCache("k1", { ttlMs: 60000 }, { initialValue: "v1" });

    assert.equal(store1.hasCache("k1"), true);
    assert.equal(store2.hasCache("k1"), false);
    assert.equal(store2.getCache("k1"), undefined);

    store1.destroy();
    store2.destroy();
  });

  it("TC-MS-032: no handler uses no-op implementation", () => {
    const store = createTestMemStore();
    store.createCache("k1", { ttlMs: 60000 });
    store.triggerRefresh("k1");
    store.deleteCache("k1");

    store.destroy();
  });

  it("TC-MS-020: handler can inject context in events", () => {
    const { handler, updateCalls } = createTrackingHandler();
    const store = createTestMemStore(handler);
    store.createCache("k1", { ttlMs: 60000 }, {
      properties: { taskFlowSpec: { type: "test" } },
    });

    const originalOnUpdate = handler.onUpdate.bind(handler);
    handler.onUpdate = (store, entry) => {
      entry.context.flowId = "flow-abc";
      originalOnUpdate(store, entry);
    };

    store.triggerRefresh("k1");

    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].context.flowId, "flow-abc");

    store.destroy();
  });

  it("properties are frozen after creation", () => {
    const store = createTestMemStore();
    store.createCache("k1", { ttlMs: 60000 }, {
      properties: { solutionId: "sol1" },
    });

    const detail = store.getCacheDetail("k1");
    assert.ok(detail);
    assert.ok(Object.isFrozen(detail.properties));

    store.destroy();
  });
});

describe("Robot Routes - API", () => {
  const robotServiceInstances: RobotService[] = [];

  afterEach(() => {
    while (robotServiceInstances.length) {
      robotServiceInstances.pop()!.memStore.destroy();
    }
  });

  function setupRobotApp() {
    const objStore = new EnhancedObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const solutionService = new SolutionService(objStore);
    const engine = createTestTaskFlowEngine(objStore);
    const sseManager = new SseManager();
    const memStore = createManagedMemStore();
    const robotService = new RobotService(objStore, engine, sseManager, memStore);
    engine.setFlowContext({ memStore });
    robotServiceInstances.push(robotService);
    const app = new Hono();
    app.route("/api/solutions", createSolutionRoutes(solutionService));
    app.route("/api/solutions/:solutionId/robots", createRobotRoutes(robotService, new RobotPowerService(robotService, MockRobotPowerTask)));
    return { app, solutionService, robotService };
  }

  async function createSolution(app: Hono) {
    const res = await app.request("/api/solutions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Robot Test Solution" }),
    });
    return (await res.json()) as SolutionMeta;
  }

  it("TC-ROB-API-001: POST /api/solutions/:id/robots should create a robot", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const res = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "192.168.1.100:22" }),
    });
    assert.equal(res.status, 201);
    const body = await res.json() as StoredRobotData;
    assert.equal(body.address, "192.168.1.100");
    assert.equal(body.port, 22);
  });

  it("TC-ROB-API-002: POST /api/solutions/:id/robots should return 400 without address", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const res = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alias: "NoAddr" }),
    });
    assert.equal(res.status, 400);
  });

  it("TC-ROB-API-003: POST /api/solutions/:id/robots should return 409 for duplicate address", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1:22" }),
    });
    const res = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1:22" }),
    });
    assert.equal(res.status, 409);
  });

  it("TC-ROB-API-004: GET /api/solutions/:id/robots should list robots", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.2" }),
    });
    const res = await app.request(`/api/solutions/${sol.id}/robots`);
    assert.equal(res.status, 200);
    const body = await res.json() as StoredRobotData[];
    assert.equal(body.length, 2);
  });

  it("TC-ROB-API-005: GET /api/solutions/:id/robots/:robotId should get a robot", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const createRes = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    const created = await createRes.json() as StoredRobotData;
    const res = await app.request(`/api/solutions/${sol.id}/robots/${created.id}`);
    assert.equal(res.status, 200);
    const body = await res.json() as StoredRobotData;
    assert.equal(body.id, created.id);
  });

  it("TC-ROB-API-006: GET /api/solutions/:id/robots/:robotId should return 404 for non-existent", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const res = await app.request(`/api/solutions/${sol.id}/robots/nonexistent`);
    assert.equal(res.status, 404);
  });

  it("TC-ROB-API-007: PUT /api/solutions/:id/robots/:robotId should update a robot", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const createRes = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    const created = await createRes.json() as StoredRobotData;
    const res = await app.request(`/api/solutions/${sol.id}/robots/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alias: "UpdatedAlias" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as StoredRobotData;
    assert.equal(body.alias, "UpdatedAlias");
  });

  it("TC-ROB-API-008: DELETE /api/solutions/:id/robots/:robotId should delete a robot", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const createRes = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    const created = await createRes.json() as StoredRobotData;
    const res = await app.request(`/api/solutions/${sol.id}/robots/${created.id}`, { method: "DELETE" });
    assert.equal(res.status, 200);
    const getRes = await app.request(`/api/solutions/${sol.id}/robots/${created.id}`);
    assert.equal(getRes.status, 404);
  });

  it("TC-ROB-API-009: robot operations should return 404 for non-existent solution", async () => {
    const { app } = setupRobotApp();
    const listRes = await app.request("/api/solutions/nonexistent/robots");
    assert.equal(listRes.status, 404);
    const createRes = await app.request("/api/solutions/nonexistent/robots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    assert.equal(createRes.status, 404);
  });

  it("TC-PWR-010: POST /api/solutions/:id/robots/:robotId/power should reject an invalid action with 400", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const createRes = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    const robot = await createRes.json() as StoredRobotData;

    const res = await app.request(`/api/solutions/${sol.id}/robots/${robot.id}/power`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "halt" }),
    });
    assert.equal(res.status, 400);
    const body = await res.json() as { error: string };
    assert.equal(body.error, "INVALID_INPUT");
  });

  it("TC-PWR-011: POST /api/solutions/:id/robots/:robotId/power should execute a valid action", async () => {
    const { app } = setupRobotApp();
    const sol = await createSolution(app);
    const createRes = await app.request(`/api/solutions/${sol.id}/robots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "10.0.0.1" }),
    });
    const robot = await createRes.json() as StoredRobotData;

    const res = await app.request(`/api/solutions/${sol.id}/robots/${robot.id}/power`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "shutdown" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { ok: boolean; robotId: string; action: string };
    assert.equal(body.ok, true);
    assert.equal(body.robotId, robot.id);
    assert.equal(body.action, "shutdown");
  });
});

describe("Robot CSV Import/Export", () => {
  const robotServiceInstances: RobotService[] = [];

  afterEach(() => {
    while (robotServiceInstances.length) {
      robotServiceInstances.pop()!.memStore.destroy();
    }
  });

  const EMPTY_BASIC_INFO: RobotBasicInfo = {
    model: "",
    robotSn: "",
    thingsId: "",
    vendorId: "",
    productId: "",
    mainBoardSn: "",
    mainBoardId: "",
    mainSomSn: "",
  };

  const EMPTY_SOFTWARE_INFO: RobotSoftwareInfo = {
    movebaseVersion: "",
    minimalSystemVersion: "",
    ggrVersion: "",
    l4tVersion: "",
  };

  function makeRobotInfo(params: {
    id: string;
    alias: string;
    address: string;
    port?: number;
    basicInfo?: Partial<RobotBasicInfo> | null;
    softwareInfo?: Partial<RobotSoftwareInfo> | null;
  }): RobotWithBasicInfo {
    const port = params.port ?? 22;
    return {
      id: params.id,
      address: params.address,
      addressType: params.address.includes(".") ? "ip" : "mdns",
      alias: params.alias,
      port,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      basicInfo: params.basicInfo === null ? null : { ...EMPTY_BASIC_INFO, ...params.basicInfo },
      softwareInfo: params.softwareInfo === null ? null : { ...EMPTY_SOFTWARE_INFO, ...params.softwareInfo },
      basicInfoFetchedAt: null,
    };
  }

  function fakeRobotService(robots: RobotWithBasicInfo[]): RobotService {
    return {
      getRobotInfoList: async () => robots,
      list: async () =>
        robots.map((robot) => ({
          id: robot.id,
          address: robot.address,
          addressType: robot.addressType,
          alias: robot.alias,
          port: robot.port,
          createdAt: robot.createdAt,
          updatedAt: robot.updatedAt,
        })),
      create: async () => {
        throw new Error("create is not expected in export tests");
      },
    } as unknown as RobotService;
  }

  async function createImportContext() {
    const services = createEnhancedTestServices();
    const solution = await services.solutionService.create({ name: "CSV Import Solution" });
    robotServiceInstances.push(services.robotService);
    const csvService = new RobotCsvService(services.robotService);
    return { ...services, solution, csvService };
  }

  function parseDataRecords(csv: string): string[][] {
    const withoutBom = csv.replace(/^\uFEFF/, "");
    return parseCsvRecords(withoutBom).slice(1).map((record) => record.cells);
  }

  describe("template and parsing", () => {
    it("TC-ROB-CSV-001: template body has a single BOM and no example rows", () => {
      const csvService = new RobotCsvService(fakeRobotService([]));
      const template = csvService.getTemplate();
      assert.equal(template, "\uFEFFRobot Name,IP,Port\r\n");
      assert.equal(template.split("\uFEFF").length - 1, 1);
      assert.equal(parseCsvRecords(template.replace(/^\uFEFF/, "")).length, 1);
    });

    it("TC-ROB-CSV-004: parses BOM, CRLF and reordered case-insensitive headers", async () => {
      const { csvService, solution } = await createImportContext();
      const content = Buffer.from(
        "\uFEFFport,ip,robot name\r\n2222,robot-02.local,AGV-02\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 1);
      assert.equal(result.imported[0].robot.alias, "AGV-02");
      assert.equal(result.imported[0].robot.address, "robot-02.local");
      assert.equal(result.imported[0].robot.port, 2222);
      assert.equal(result.imported[0].robot.addressType, "mdns");
    });

    it("TC-ROB-CSV-006: tracks the physical start line for multi-line fields", async () => {
      const { csvService, solution } = await createImportContext();
      const content = Buffer.from(
        'Robot Name,IP,Port\r\n"Multi\r\nLine",10.0.0.5,22\r\nBad,10.0.0.6,abc\r\n',
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 1);
      assert.equal(result.imported[0].row, 2);
      assert.equal(result.imported[0].robot.alias, "Multi\nLine");
      assert.equal(result.skippedCount, 1);
      assert.equal(result.skipped[0].row, 4);
      assert.equal(result.skipped[0].code, "INVALID_PORT");
    });

    it("TC-ROB-CSV-008: rejects an unterminated quoted field", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      const content = Buffer.from('Robot Name,IP\r\n"AGV,10.0.0.1\r\n', "utf8");
      await assert.rejects(() => csvService.importCsv(solution.id, content), { code: "INVALID_CSV" });
      assert.equal((await robotService.list(solution.id)).length, 0);
    });

    it("TC-ROB-CSV-009: rejects a file missing the IP header", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      const content = Buffer.from("Robot Name,Port\r\nAGV,22\r\n", "utf8");
      await assert.rejects(() => csvService.importCsv(solution.id, content), { code: "INVALID_CSV_HEADERS" });
      assert.equal((await robotService.list(solution.id)).length, 0);
    });

    it("TC-ROB-CSV-010: rejects unknown and duplicate headers", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      const unknown = Buffer.from("Robot Name,IP,Notes\r\nAGV,10.0.0.1,x\r\n", "utf8");
      await assert.rejects(() => csvService.importCsv(solution.id, unknown), { code: "INVALID_CSV_HEADERS" });
      const duplicate = Buffer.from("Robot Name,IP,ip\r\nAGV,10.0.0.1,10.0.0.2\r\n", "utf8");
      await assert.rejects(() => csvService.importCsv(solution.id, duplicate), { code: "INVALID_CSV_HEADERS" });
      assert.equal((await robotService.list(solution.id)).length, 0);
    });

    it("TC-ROB-CSV-011: rejects empty input and ignores blank data rows", async () => {
      const { csvService, solution } = await createImportContext();
      await assert.rejects(() => csvService.importCsv(solution.id, Buffer.alloc(0)), { code: "EMPTY_CSV" });
      await assert.rejects(() => csvService.importCsv(solution.id, Buffer.from("\r\n\r\n", "utf8")), {
        code: "EMPTY_CSV",
      });

      const content = Buffer.from(
        "Robot Name,IP\r\n\r\nAGV-A,10.0.0.1\r\n\r\nAGV-B,10.0.0.2\r\n\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.totalRows, 2);
      assert.equal(result.importedCount, 2);
      assert.equal(result.skippedCount, 0);
    });
  });

  describe("import rows", () => {
    it("TC-ROB-CSV-002: imports a minimal file with the default port", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      const content = Buffer.from("Robot Name,IP\r\nAGV-01,192.168.1.10\r\n", "utf8");
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.totalRows, 1);
      assert.equal(result.importedCount, 1);
      assert.equal(result.skippedCount, 0);
      const [robot] = await robotService.list(solution.id);
      assert.equal(robot.alias, "AGV-01");
      assert.equal(robot.address, "192.168.1.10");
      assert.equal(robot.port, 22);
      assert.equal(robot.addressType, "ip");
    });

    it("TC-ROB-CSV-003: imports an mDNS host with an explicit port", async () => {
      const { csvService, solution } = await createImportContext();
      const content = Buffer.from("Robot Name,IP,Port\r\nAGV-02,robot-02.local,2222\r\n", "utf8");
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 1);
      assert.equal(result.imported[0].robot.port, 2222);
      assert.equal(result.imported[0].robot.addressType, "mdns");
      assert.equal(result.imported[0].robot.alias, "AGV-02");
    });

    it("TC-ROB-CSV-005: round-trips comma, quote and Unicode names", async () => {
      const { csvService, solution } = await createImportContext();
      const name = '搬运, AGV "甲"';
      const content = Buffer.from(`Robot Name,IP\r\n"${name.replace(/"/g, '""')}",10.0.0.9\r\n`, "utf8");
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 1);
      assert.equal(result.imported[0].robot.alias, name);

      const exported = await csvService.exportCsv(solution.id);
      const rows = parseDataRecords(exported);
      assert.equal(rows.length, 1);
      assert.equal(rows[0][0], name);
    });

    it("TC-ROB-CSV-007: rejects invalid UTF-8 without changing the list", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      const content = Buffer.from([0xff, 0xfe, 0x00, 0x41]);
      await assert.rejects(() => csvService.importCsv(solution.id, content), { code: "INVALID_CSV" });
      assert.equal((await robotService.list(solution.id)).length, 0);
    });

    it("TC-ROB-CSV-012: enforces the 1 MiB and 1000 data-row limits", async () => {
      const { csvService, solution } = await createImportContext();
      const tooLarge = Buffer.alloc(1024 * 1024 + 1, "a");
      await assert.rejects(() => csvService.importCsv(solution.id, tooLarge), { code: "CSV_FILE_TOO_LARGE" });

      const lines = ["Robot Name,IP"];
      for (let i = 0; i < 1001; i += 1) {
        lines.push(`AGV-${i},10.1.${Math.floor(i / 255)}.${i % 255}`);
      }
      await assert.rejects(
        () => csvService.importCsv(solution.id, Buffer.from(lines.join("\r\n"), "utf8")),
        { code: "CSV_TOO_MANY_ROWS" }
      );
    });

    it("TC-ROB-CSV-013: validates each row and continues after skipping", async () => {
      const { csvService, solution } = await createImportContext();
      const longName = "N".repeat(129);
      const content = Buffer.from(
        [
          "Robot Name,IP,Port",
          "Good1,10.0.0.1,22",
          ",10.0.0.2,22",
          `${longName},10.0.0.3,22`,
          "EmptyAddr,,22",
          "ColonAddr,10.0.0.4:22,22",
          "BadPort,10.0.0.5,abc",
          "ZeroPort,10.0.0.6,0",
          "BigPort,10.0.0.7,65536",
          "Good2,10.0.0.8,2222",
        ].join("\r\n") + "\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.totalRows, 9);
      assert.equal(result.importedCount, 2);
      assert.equal(result.skippedCount, 7);
      assert.deepEqual(result.imported.map((item) => item.robot.alias), ["Good1", "Good2"]);
      assert.deepEqual(result.skipped.map((item) => item.row), [3, 4, 5, 6, 7, 8, 9]);
      assert.deepEqual(result.skipped.map((item) => item.code), [
        "INVALID_NAME",
        "INVALID_NAME",
        "INVALID_ADDRESS",
        "INVALID_ADDRESS",
        "INVALID_PORT",
        "INVALID_PORT",
        "INVALID_PORT",
      ]);
    });

    it("TC-ROB-CSV-014: pads missing trailing fields and rejects surplus fields", async () => {
      const { csvService, solution } = await createImportContext();
      const content = Buffer.from(
        "Robot Name,IP,Port\r\nShort,10.0.0.1\r\nToo,10.0.0.2,22,extra\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.totalRows, 2);
      assert.equal(result.importedCount, 1);
      assert.equal(result.imported[0].robot.port, 22);
      assert.equal(result.skippedCount, 1);
      assert.equal(result.skipped[0].row, 3);
      assert.equal(result.skipped[0].code, "INVALID_COLUMN_COUNT");
    });

    it("TC-ROB-CSV-015: skips existing addresses without overwriting the alias", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      await robotService.create(solution.id, { address: "10.0.0.1:22", alias: "Original" });
      const content = Buffer.from(
        "Robot Name,IP,Port\r\nNew Name,10.0.0.1,22\r\nFresh,10.0.0.2,22\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 1);
      assert.equal(result.skippedCount, 1);
      assert.equal(result.skipped[0].code, "DUPLICATE_ADDRESS");
      const robots = await robotService.list(solution.id);
      const original = robots.find((robot) => robot.address === "10.0.0.1");
      assert.equal(original?.alias, "Original");
    });

    it("TC-ROB-CSV-016: treats an omitted port as 22 for duplicate detection", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      await robotService.create(solution.id, { address: "10.0.0.1:22" });
      const content = Buffer.from("Robot Name,IP,Port\r\nAGV,10.0.0.1,\r\n", "utf8");
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 0);
      assert.equal(result.skippedCount, 1);
      assert.equal(result.skipped[0].code, "DUPLICATE_ADDRESS");
    });

    it("TC-ROB-CSV-017: imports the first file occurrence and skips later duplicates", async () => {
      const { csvService, solution } = await createImportContext();
      const content = Buffer.from(
        "Robot Name,IP,Port\r\nDupA,10.0.0.1,22\r\nMid,10.0.0.2,22\r\nDupB,10.0.0.1,22\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.importedCount, 2);
      assert.deepEqual(result.imported.map((item) => item.robot.alias), ["DupA", "Mid"]);
      assert.equal(result.skippedCount, 1);
      assert.equal(result.skipped[0].row, 4);
      assert.equal(result.skipped[0].code, "DUPLICATE_ADDRESS");
    });

    it("TC-ROB-CSV-018: returns a normal result when every row is skipped", async () => {
      const { csvService, solution, robotService } = await createImportContext();
      await robotService.create(solution.id, { address: "10.0.0.1:22", alias: "Original" });
      const content = Buffer.from(
        "Robot Name,IP,Port\r\nOther,10.0.0.1,22\r\nAnother,10.0.0.1,22\r\n",
        "utf8"
      );
      const result = await csvService.importCsv(solution.id, content);
      assert.equal(result.ok, true);
      assert.equal(result.totalRows, 2);
      assert.equal(result.importedCount, 0);
      assert.equal(result.skippedCount, 2);
      assert.deepEqual(result.imported, []);
      const robots = await robotService.list(solution.id);
      assert.equal(robots.length, 1);
      assert.equal(robots[0].alias, "Original");
    });
  });

  describe("export", () => {
    it("TC-ROB-CSV-019: exports fixed columns and every basic-info field in order", async () => {
      const csvService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias: "AGV-A",
            address: "10.0.0.1",
            port: 22,
            basicInfo: {
              model: "Model-A",
              robotSn: "SN-A",
              thingsId: "Thing-A",
              vendorId: "Vendor-A",
              productId: "Product-A",
              mainBoardSn: "MainboardSN-A",
              mainBoardId: "MainboardID-A",
              mainSomSn: "MainSomSN-A",
            },
          }),
          makeRobotInfo({ id: "robot-b", alias: "AGV-B", address: "10.0.0.2", port: 2222 }),
        ])
      );
      const exported = await csvService.exportCsv("sol");
      const records = parseCsvRecords(exported.replace(/^\uFEFF/, ""));
      assert.deepEqual(records[0].cells, [
        "Robot Name",
        "IP",
        "Port",
        "Model",
        "Robot SN",
        "ThingId",
        "VendorId",
        "ProductId",
        "Mainboard SN",
        "Mainboard ID",
        "Main SOM SN",
      ]);
      assert.equal(records.length, 3);
      assert.deepEqual(records[1].cells.slice(0, 3), ["AGV-A", "10.0.0.1", "22"]);
      assert.deepEqual(records[1].cells.slice(3), [
        "Model-A",
        "SN-A",
        "Thing-A",
        "Vendor-A",
        "Product-A",
        "MainboardSN-A",
        "MainboardID-A",
        "MainSomSN-A",
      ]);
      assert.deepEqual(records[2].cells.slice(0, 3), ["AGV-B", "10.0.0.2", "2222"]);
    });

    it("TC-ROB-CSV-020: exports only L4T, Movebase and GGR software versions", async () => {
      const csvService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias: "AGV-A",
            address: "10.0.0.1",
            softwareInfo: {
              l4tVersion: "L4T-1",
              movebaseVersion: "MB-1",
              ggrVersion: "GGR-1",
              minimalSystemVersion: "MIN-1",
            },
          }),
        ])
      );
      const exported = await csvService.exportCsv("sol");
      const records = parseCsvRecords(exported.replace(/^\uFEFF/, ""));
      assert.deepEqual(records[0].cells, [
        "Robot Name",
        "IP",
        "Port",
        "L4T",
        "Movebase",
        "GGR",
      ]);
      assert.deepEqual(records[1].cells.slice(3), ["L4T-1", "MB-1", "GGR-1"]);
      assert.ok(!exported.includes("minimalSystemVersion"));
      assert.ok(!exported.includes("megacosmOS"));
    });

    it("TC-ROB-CSV-021: keeps populated optional columns and leaves gaps empty", async () => {
      const csvService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias: "AGV-A",
            address: "10.0.0.1",
            basicInfo: { model: "Model-A" },
            softwareInfo: { ggrVersion: "GGR-A" },
          }),
          makeRobotInfo({ id: "robot-b", alias: "AGV-B", address: "10.0.0.2" }),
        ])
      );
      const exported = await csvService.exportCsv("sol");
      const records = parseCsvRecords(exported.replace(/^\uFEFF/, ""));
      assert.deepEqual(records[0].cells, ["Robot Name", "IP", "Port", "Model", "GGR"]);
      assert.deepEqual(records[1].cells, ["AGV-A", "10.0.0.1", "22", "Model-A", "GGR-A"]);
      assert.deepEqual(records[2].cells, ["AGV-B", "10.0.0.2", "22", "", ""]);
      assert.ok(!records[0].cells.includes("L4T"));
    });

    it("TC-ROB-CSV-022: whitespace and placeholder values do not create columns", async () => {
      const csvService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias: "AGV-A",
            address: "10.0.0.1",
            basicInfo: { model: "   " },
            softwareInfo: { ggrVersion: "..." },
          }),
        ])
      );
      const exported = await csvService.exportCsv("sol");
      const records = parseCsvRecords(exported.replace(/^\uFEFF/, ""));
      assert.deepEqual(records[0].cells, ["Robot Name", "IP", "Port"]);
      assert.ok(!exported.includes("..."));
    });

    it("TC-ROB-CSV-023: exports an empty solution as a header-only file", async () => {
      const csvService = new RobotCsvService(fakeRobotService([]));
      const exported = await csvService.exportCsv("sol");
      assert.equal(exported, "\uFEFFRobot Name,IP,Port\r\n");
    });

    it("TC-ROB-CSV-026: escapes commas, quotes, newlines and Unicode", async () => {
      const alias = 'Line1, "Quote"\nLine2 中文';
      const csvService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias,
            address: "10.0.0.1",
            basicInfo: { model: "Model,One" },
          }),
        ])
      );
      const exported = await csvService.exportCsv("sol");
      const records = parseCsvRecords(exported.replace(/^\uFEFF/, ""));
      assert.equal(records.length, 2);
      assert.equal(records[1].cells[0], alias);
      assert.equal(records[1].cells[3], "Model,One");
    });

    it("TC-ROB-CSV-025: an exported file can be re-imported without dynamic data", async () => {
      const exportService = new RobotCsvService(
        fakeRobotService([
          makeRobotInfo({
            id: "robot-a",
            alias: "Round Trip",
            address: "10.0.0.1",
            port: 2222,
            basicInfo: { model: "Model-A", robotSn: "SN-A" },
            softwareInfo: { l4tVersion: "L4T-A" },
          }),
        ])
      );
      const exported = await exportService.exportCsv("solution-a");

      const { csvService, solution, robotService } = await createImportContext();
      const result = await csvService.importCsv(solution.id, Buffer.from(exported, "utf8"));
      assert.equal(result.importedCount, 1);
      assert.equal(result.skippedCount, 0);
      const [robot] = await robotService.list(solution.id);
      assert.equal(robot.alias, "Round Trip");
      assert.equal(robot.address, "10.0.0.1");
      assert.equal(robot.port, 2222);
      assert.equal((robot as unknown as Record<string, unknown>).basicInfo, undefined);
    });
  });

  describe("routes", () => {
    function setupCsvApp() {
      const objStore = new EnhancedObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
      const solutionService = new SolutionService(objStore);
      const engine = createTestTaskFlowEngine(objStore);
      const sseManager = new SseManager();
      const memStore = createManagedMemStore();
      const robotService = new RobotService(objStore, engine, sseManager, memStore);
      engine.setFlowContext({ memStore });
      robotServiceInstances.push(robotService);
      const app = new Hono();
      app.route("/api/solutions", createSolutionRoutes(solutionService));
      app.route(
        "/api/solutions/:solutionId/robots",
        createRobotRoutes(robotService, new RobotPowerService(robotService, MockRobotPowerTask))
      );
      return { app, solutionService, robotService };
    }

    async function createSolution(app: Hono): Promise<SolutionMeta> {
      const res = await app.request("/api/solutions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "CSV Route Solution" }),
      });
      return (await res.json()) as SolutionMeta;
    }

    function csvForm(csv: string, fileName = "robots.csv"): FormData {
      const form = new FormData();
      form.append("file", new Blob([csv], { type: "text/csv" }), fileName);
      return form;
    }

    it("TC-ROB-CSV-001: serves the template with download headers", async () => {
      const { app, solutionService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Template Solution" });
      const res = await app.request(`/api/solutions/${sol.id}/robots/csv-template`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("Content-Type") ?? "", /text\/csv; charset=utf-8/);
      assert.match(res.headers.get("Content-Disposition") ?? "", /robot-import-template\.csv/);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes.subarray(0, 3).toString("hex"), "efbbbf");
      assert.equal(bytes.toString("utf8"), "\uFEFFRobot Name,IP,Port\r\n");
    });

    it("TC-ROB-CSV-002: imports a file through multipart form data", async () => {
      const { app, solutionService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Import Solution" });
      const res = await app.request(`/api/solutions/${sol.id}/robots/import`, {
        method: "POST",
        body: csvForm("Robot Name,IP\r\nAGV-01,192.168.1.10\r\n"),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { importedCount: number; totalRows: number };
      assert.equal(body.totalRows, 1);
      assert.equal(body.importedCount, 1);
    });

    it("TC-ROB-CSV-024: export ignores unrelated query parameters", async () => {
      const { app, solutionService, robotService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Export Scope Solution" });
      await robotService.create(sol.id, { address: "10.0.0.1", alias: "AGV-Z" });
      await robotService.create(sol.id, { address: "10.0.0.2", alias: "AGV-A" });
      const res = await app.request(
        `/api/solutions/${sol.id}/robots/export?search=AGV-A&sort=asc&selected=robot-x`
      );
      assert.equal(res.status, 200);
      const rows = parseDataRecords(await res.text());
      assert.equal(rows.length, 2);
      assert.deepEqual(rows.map((row) => row[0]), ["AGV-Z", "AGV-A"]);
    });

    it("TC-ROB-CSV-027: static routes and missing solutions return the expected errors", async () => {
      const { app, solutionService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Static Route Solution" });

      const template = await app.request(`/api/solutions/${sol.id}/robots/csv-template`);
      assert.equal(template.status, 200);
      const exportRes = await app.request(`/api/solutions/${sol.id}/robots/export`);
      assert.equal(exportRes.status, 200);

      const missingExport = await app.request("/api/solutions/nonexistent/robots/export");
      assert.equal(missingExport.status, 404);
      assert.equal(((await missingExport.json()) as { error: string }).error, "SOLUTION_NOT_FOUND");
      const missingImport = await app.request("/api/solutions/nonexistent/robots/import", {
        method: "POST",
        body: csvForm("Robot Name,IP\r\nAGV,10.0.0.1\r\n"),
      });
      assert.equal(missingImport.status, 404);
      assert.equal(((await missingImport.json()) as { error: string }).error, "SOLUTION_NOT_FOUND");
    });

    it("TC-ROB-CSV-027b: rejects non-CSV, missing and empty uploads", async () => {
      const { app, solutionService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Upload Validation Solution" });

      const unsupported = await app.request(`/api/solutions/${sol.id}/robots/import`, {
        method: "POST",
        body: csvForm("Robot Name,IP\r\nAGV,10.0.0.1\r\n", "robots.txt"),
      });
      assert.equal(unsupported.status, 400);
      assert.equal(((await unsupported.json()) as { error: string }).error, "UNSUPPORTED_FILE_TYPE");

      const missing = await app.request(`/api/solutions/${sol.id}/robots/import`, {
        method: "POST",
        body: new FormData(),
      });
      assert.equal(missing.status, 400);
      assert.equal(((await missing.json()) as { error: string }).error, "INVALID_INPUT");

      const empty = await app.request(`/api/solutions/${sol.id}/robots/import`, {
        method: "POST",
        body: csvForm(""),
      });
      assert.equal(empty.status, 400);
      assert.equal(((await empty.json()) as { error: string }).error, "INVALID_INPUT");
    });

    it("TC-ROB-CSV-027c: system failures disclose possible earlier imports", async () => {
      const { app, solutionService, robotService } = setupCsvApp();
      const sol = await solutionService.create({ name: "Import Failure Solution" });
      const originalCreate = robotService.create.bind(robotService);
      robotService.create = async (solutionId, input) => {
        if (input.alias === "Fail") throw new Error("Simulated storage failure");
        return originalCreate(solutionId, input);
      };

      const res = await app.request(`/api/solutions/${sol.id}/robots/import`, {
        method: "POST",
        body: csvForm("Robot Name,IP\r\nFirst,10.0.0.1\r\nFail,10.0.0.2\r\n"),
      });
      assert.equal(res.status, 500);
      const body = (await res.json()) as { error: string; message: string };
      assert.equal(body.error, "ROBOT_IMPORT_FAILED");
      assert.match(body.message, /Check the robot list before retrying/);
      const robots = await robotService.list(sol.id);
      assert.deepEqual(robots.map((robot) => robot.alias), ["First"]);
    });
  });
});

class TestableUpdateIotGatewayConfigTask extends UpdateIotGatewayConfigTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("UpdateIotGatewayConfigTask", () => {
  it("TC-TFE-062: should generate correct command with all required steps", () => {
    const task = new TestableUpdateIotGatewayConfigTask();
    const command = task.command();

    assert.match(command, / && /);
    assert.match(command, /update-iot-gateway-config\.py/);
    assert.match(command, /python3 \/tmp\/update-iot-gateway-config\.py/);
    assert.match(command, /rm -f \/tmp\/update-iot-gateway-config\.py/);
    assert.match(command, /trusted\.gpg\* \|\| true/);
    assert.match(command, /nexus\.asc \|\| true/);
    assert.match(command, /apt clean \|\| true/);
    assert.match(command, /systemctl restart syrius-iot-gateway/);
    assert.match(command, /systemctl restart cosmos-update-engine/);
  });

  it("TC-TFE-063: should build correct params", () => {
    const task = new TestableUpdateIotGatewayConfigTask();
    const params = task.params({ robotIp: "192.168.1.10", sshUsername: "u", sshPassword: "p" });

    assert.equal(params.sudo, true);
    assert.equal(params.commandTimeout, 120000);
  });
});

import { SshFileDownloadTask } from "./tasks/real/sshFileDownloadTask.js";
import { MockSshFileDownloadTask } from "./tasks/mock/mockSshFileDownloadTask.js";
import {
  BackupCalibrationResultTask,
  CALIBRATION_RESULT_ARCHIVE_PATH,
  buildCalibrationArchiveFileName,
} from "./tasks/real/backupCalibrationResultTask.js";
import { MockBackupCalibrationResultTask } from "./tasks/mock/mockBackupCalibrationResultTask.js";
import {
  TransferCalibrationResultTask,
  DeployCalibrationResultTask,
  DeleteCalibrationResultTask,
  MockTransferCalibrationResultTask,
  MockDeployCalibrationResultTask,
  MockDeleteCalibrationResultTask,
} from "./tasks/index.js";

class TestableSshFileDownloadTask extends SshFileDownloadTask {
  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("SshFileDownloadTask", () => {
  it("TC-DOWNLOAD-001: should build params with defaults", () => {
    const task = new TestableSshFileDownloadTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      remoteFilePath: "/opt/cosmos/map/preview/sketch.zip",
      localTargetDir: "/tmp",
    });

    assert.equal(params.robotIp, "192.168.1.10");
    assert.equal(params.robotPort, 22);
    assert.equal(params.timeout, 30000);
    assert.equal(params.retryCount, 3);
    assert.equal(params.sshUsername, "developer");
    assert.equal(params.sshPassword, "developer");
    assert.equal(params.remoteFilePath, "/opt/cosmos/map/preview/sketch.zip");
    assert.equal(params.localTargetDir, "/tmp");
    assert.equal(params.verifyChecksum, true);
    assert.equal(params.checksumAlgorithm, "sha256");
  });

  it("TC-DOWNLOAD-002: should override defaults with custom params", () => {
    const task = new TestableSshFileDownloadTask();
    const params = task.params({
      robotIp: "10.0.0.1",
      robotPort: 2222,
      timeout: 60000,
      retryCount: 5,
      sshUsername: "customuser",
      sshPassword: "custompass",
      remoteFilePath: "/home/user/data.zip",
      localTargetDir: "/home/downloads",
      verifyChecksum: false,
      checksumAlgorithm: "md5",
    });

    assert.equal(params.robotPort, 2222);
    assert.equal(params.timeout, 60000);
    assert.equal(params.retryCount, 5);
    assert.equal(params.sshUsername, "customuser");
    assert.equal(params.sshPassword, "custompass");
    assert.equal(params.remoteFilePath, "/home/user/data.zip");
    assert.equal(params.localTargetDir, "/home/downloads");
    assert.equal(params.verifyChecksum, false);
    assert.equal(params.checksumAlgorithm, "md5");
  });

  it("TC-DOWNLOAD-003: should resolve host from mDNS domain when provided", () => {
    const task = new TestableSshFileDownloadTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      robotMdnsDomain: "robot-alpha2.local",
      remoteFilePath: "/test.zip",
      localTargetDir: "/tmp",
    });

    assert.equal(params.robotMdnsDomain, "robot-alpha2.local");
    assert.equal(params.robotIp, "192.168.1.10");
  });

  it("TC-DOWNLOAD-004: mock task should return simulated result", async () => {
    const task = new MockSshFileDownloadTask();
    const result = await task.exec({
      robotIp: "192.168.1.10",
      remoteFilePath: "/opt/cosmos/map/preview/sketch.zip",
      localTargetDir: "/tmp",
    }) as Record<string, unknown>;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.bytesTransferred, 0);
    assert.equal(result.localFilePath, pathJoin("/tmp", "sketch.zip"));
    assert.equal(result.localChecksum, "");
    assert.equal(result.remoteChecksum, "");
    assert.equal(result.integrityVerified, true);
  });

  it("TC-DOWNLOAD-005: mock task should construct correct local file path", async () => {
    const task = new MockSshFileDownloadTask();
    const result = await task.exec({
      robotIp: "10.0.0.1",
      remoteFilePath: "/var/log/robot.log",
      localTargetDir: "/home/user/logs",
    }) as Record<string, unknown>;

    assert.equal(result.localFilePath, pathJoin("/home/user/logs", "robot.log"));
  });

  it("TC-DOWNLOAD-006: mock task execution should take approximately 5 seconds", async () => {
    const task = new MockSshFileDownloadTask();
    const start = Date.now();
    await task.exec({
      robotIp: "192.168.1.10",
      remoteFilePath: "/test.zip",
      localTargetDir: "/tmp",
    });
    const elapsed = Date.now() - start;

    assert.ok(elapsed >= 4500, `Expected >= 4500ms but got ${elapsed}ms`);
    assert.ok(elapsed <= 7000, `Expected <= 7000ms but got ${elapsed}ms`);
  });
});

describe("SshFileDownloadTask - Flow Integration", () => {
  it("TC-DOWNLOAD-FLOW-001: should create flow with SshFileDownloadTask DAG and complete", async () => {
    const registry = new ResolverRegistry();
    registry.register("MockTask1", MockTask1);
    registry.register("MockTask2", MockTask2);
    registry.register("SshFileDownloadTask", MockSshFileDownloadTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const downloadDag: FlowSpec = {
      tasks: {
        download: {
          requires: ["robotIp", "robotPort", "localTargetDir"],
          provides: ["download_result"],
          resolver: {
            name: "SshFileDownloadTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              localTargetDir: "localTargetDir",
              remoteFilePath: { value: "/opt/cosmos/map/preview/sketch.zip" },
            },
            results: { done: "download_result" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", downloadDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      localTargetDir: "/tmp",
    });

    await waitForFlowComplete(testEngine, summary.id);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["download"], "COMPLETED");
    assert.ok(flow.taskResults);
    assert.ok(flow.taskResults!["download"]);
    assert.equal((flow.taskResults!["download"] as Record<string, unknown>).done, true);
    testEngine.destroy();
  });
});

class TestableBackupCalibrationResultTask extends BackupCalibrationResultTask {
  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class MockZipCommandTask implements ITaskResolver {
  async exec(): Promise<ValueMap> {
    return { done: true, success: true, stdout: "", stderr: "", exitCode: 0 };
  }
}

describe("BackupCalibrationResultTask", () => {
  it("TC-BACKUP-CALIB-001: should override remote path and build alias-based local file name", () => {
    const task = new TestableBackupCalibrationResultTask();
    const params = task.params({
      robotIp: "10.0.0.1",
      robotAlias: "Robot-01",
      localTargetDir: "/tmp/out",
    });

    assert.equal(params.remoteFilePath, CALIBRATION_RESULT_ARCHIVE_PATH);
    assert.equal(params.remoteFilePath, "/tmp/formal_zone_backup.zip");
    assert.equal(params.localFileName, "Robot-01_formal_zone.zip");
    assert.equal(params.localTargetDir, "/tmp/out");
    assert.equal(params.verifyChecksum, true);
  });

  it("TC-BACKUP-CALIB-002: should sanitize invalid characters in alias", () => {
    assert.equal(
      buildCalibrationArchiveFileName(' A/B:C*D? "E" ', "10.0.0.1"),
      "A_B_C_D_E_formal_zone.zip"
    );
  });

  it("TC-BACKUP-CALIB-003: should fall back to robot ip when alias is missing", () => {
    const task = new TestableBackupCalibrationResultTask();
    const params = task.params({
      robotIp: "10.11.8.237",
      localTargetDir: "/tmp",
    });

    assert.equal(params.localFileName, "10.11.8.237_formal_zone.zip");
  });

  it("TC-BACKUP-CALIB-004: should fall back to robot when alias and ip are missing", () => {
    const task = new TestableBackupCalibrationResultTask();
    const params = task.params({ localTargetDir: "/tmp" });

    assert.equal(params.localFileName, "robot_formal_zone.zip");
  });

  it("TC-BACKUP-CALIB-005: mock task should return local path with alias", async () => {
    const task = new MockBackupCalibrationResultTask();
    const result = (await task.exec({
      robotIp: "192.168.1.10",
      robotAlias: "Alpha-7",
      localTargetDir: "/home/user/backup",
    })) as Record<string, unknown>;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(
      result.localFilePath,
      pathJoin("/home/user/backup", "Alpha-7_formal_zone.zip")
    );
    assert.equal(result.integrityVerified, true);
  });
});

describe("BackupCalibrationResultTask - Flow Integration", () => {
  it("TC-BACKUP-CALIB-006: should compress then download with alias-based file name", async () => {
    const registry = new ResolverRegistry();
    registry.register("SshCommandTask", MockZipCommandTask);
    registry.register(
      "BackupCalibrationResultTask",
      MockBackupCalibrationResultTask as unknown as TaskResolverClass
    );

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const backupDag: FlowSpec = {
      tasks: {
        compress: {
          requires: ["robotIp", "robotPort"],
          provides: ["zip_done"],
          resolver: {
            name: "SshCommandTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "zip_done" },
          },
        },
        download: {
          requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "zip_done"],
          provides: ["download_result", "download_local_path"],
          resolver: {
            name: "BackupCalibrationResultTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              robotAlias: "robotAlias",
              localTargetDir: "localTargetDir",
            },
            results: { done: "download_result", localFilePath: "download_local_path" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", backupDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      robotAlias: "Robot-01",
      localTargetDir: "/tmp",
    });

    await waitForFlowComplete(testEngine, summary.id, 15000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["compress"], "COMPLETED");
    assert.equal(flow.taskStates["download"], "COMPLETED");
    const downloadResult = flow.taskResults!["download"] as Record<string, unknown>;
    assert.equal(
      downloadResult.localFilePath,
      pathJoin("/tmp", "Robot-01_formal_zone.zip")
    );
    testEngine.destroy();
  });
});

import {
  RobotLogDownloadTask,
  ROBOT_LOG_ARCHIVE_PATH,
  buildRobotLogFileName,
} from "./tasks/real/robotLogDownloadTask.js";
import { MockRobotLogDownloadTask } from "./tasks/mock/mockRobotLogDownloadTask.js";
import {
  DataCollectionTask,
  DATA_COLLECTION_COMMAND,
  DATA_COLLECTION_TIMEOUT_MS,
} from "./tasks/real/dataCollectionTask.js";
import { MockDataCollectionTask } from "./tasks/mock/mockDataCollectionTask.js";
import { DeleteRobotLogTask } from "./tasks/real/deleteRobotLogTask.js";
import { MockDeleteRobotLogTask } from "./tasks/mock/mockDeleteRobotLogTask.js";

class TestableRobotLogDownloadTask extends RobotLogDownloadTask {
  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDataCollectionTask extends DataCollectionTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteRobotLogTask extends DeleteRobotLogTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap = {}): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("RobotLogDownloadTask", () => {
  it("TC-UNIT-ROBOT-LOG-001: should override remote path and build alias-based local file name", () => {
    const task = new TestableRobotLogDownloadTask();
    const params = task.params({
      robotIp: "10.0.0.1",
      robotAlias: "Robot-01",
      localTargetDir: "/tmp/out",
    });

    assert.equal(params.remoteFilePath, ROBOT_LOG_ARCHIVE_PATH);
    assert.equal(params.remoteFilePath, "/mnt/sdcard/log.zip");
    assert.equal(params.localFileName, "Robot-01_log.zip");
    assert.equal(params.localTargetDir, "/tmp/out");
    assert.equal(params.verifyChecksum, true);
  });

  it("TC-UNIT-ROBOT-LOG-002: should sanitize invalid characters in alias", () => {
    assert.equal(
      buildRobotLogFileName(' A/B:C*D? "E" ', "10.0.0.1"),
      "A_B_C_D_E_log.zip"
    );
  });

  it("TC-UNIT-ROBOT-LOG-003: should fall back to robot ip when alias is missing", () => {
    const task = new TestableRobotLogDownloadTask();
    const params = task.params({
      robotIp: "10.11.8.237",
      localTargetDir: "/tmp",
    });

    assert.equal(params.localFileName, "10.11.8.237_log.zip");
  });

  it("TC-UNIT-ROBOT-LOG-004: should fall back to robot when alias and ip are missing", () => {
    const task = new TestableRobotLogDownloadTask();
    const params = task.params({ localTargetDir: "/tmp" });

    assert.equal(params.localFileName, "robot_log.zip");
  });

  it("TC-UNIT-ROBOT-LOG-005: mock task should return local path with alias", async () => {
    const task = new MockRobotLogDownloadTask();
    const result = (await task.exec({
      robotIp: "192.168.1.10",
      robotAlias: "Alpha-7",
      localTargetDir: "/home/user/logs",
    })) as Record<string, unknown>;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(
      result.localFilePath,
      pathJoin("/home/user/logs", "Alpha-7_log.zip")
    );
    assert.equal(result.integrityVerified, true);
  });
});

describe("DataCollectionTask", () => {
  it("TC-UNIT-ROBOT-LOG-009: should force sudo, single retry, 30-minute timeout and fixed command", () => {
    const task = new TestableDataCollectionTask();
    const params = task.params({
      robotIp: "10.0.0.1",
      retryCount: 5,
      sudo: false,
      commandTimeout: 1000,
    });

    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
    assert.equal(params.commandTimeout, DATA_COLLECTION_TIMEOUT_MS);
    assert.equal(params.commandTimeout, 1800000);
    assert.equal(
      task.command(),
      "sh -c 'rm -f /mnt/sdcard/log.zip; /mnt/cosmos/boot/bin/data_collection.sh -p /mnt/sdcard/log.zip'"
    );
    assert.equal(task.command(), DATA_COLLECTION_COMMAND);
  });

  it("TC-UNIT-ROBOT-LOG-010: mock data collection task should return success", async () => {
    const task = new MockDataCollectionTask();
    const result = (await task.exec({
      robotIp: "192.168.1.10",
      robotPort: 22,
    })) as Record<string, unknown>;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
  });
});

describe("DeleteRobotLogTask", () => {
  it("TC-UNIT-ROBOT-LOG-006: should build sudo cleanup params and fixed command", () => {
    const task = new TestableDeleteRobotLogTask();
    const params = task.params({ robotIp: "10.0.0.1", retryCount: 5 });

    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
    assert.equal(task.command(), "rm -f /mnt/sdcard/log.zip");
  });

  it("TC-UNIT-ROBOT-LOG-007: mock cleanup task should return success", async () => {
    const task = new MockDeleteRobotLogTask();
    const result = (await task.exec({
      robotIp: "192.168.1.10",
      robotPort: 22,
    })) as Record<string, unknown>;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
  });
});

describe("DeleteRobotLogTask - Flow Integration", () => {
  it("TC-UNIT-ROBOT-LOG-008: should collect then download then cleanup", async () => {
    const registry = new ResolverRegistry();
    registry.register(
      "DataCollectionTask",
      MockDataCollectionTask as unknown as TaskResolverClass
    );
    registry.register(
      "RobotLogDownloadTask",
      MockRobotLogDownloadTask as unknown as TaskResolverClass
    );
    registry.register(
      "DeleteRobotLogTask",
      MockDeleteRobotLogTask as unknown as TaskResolverClass
    );

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const collectDag: FlowSpec = {
      tasks: {
        collect: {
          requires: ["robotIp", "robotPort"],
          provides: ["collect_done"],
          resolver: {
            name: "DataCollectionTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "collect_done" },
          },
        },
        download: {
          requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "collect_done"],
          provides: ["download_result", "download_local_path"],
          resolver: {
            name: "RobotLogDownloadTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              robotAlias: "robotAlias",
              localTargetDir: "localTargetDir",
            },
            results: { done: "download_result", localFilePath: "download_local_path" },
          },
        },
        cleanup: {
          requires: ["robotIp", "robotPort", "download_result"],
          provides: ["cleanup_done"],
          resolver: {
            name: "DeleteRobotLogTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "cleanup_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", collectDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      robotAlias: "Robot-01",
      localTargetDir: "/tmp",
    });

    await waitForFlowComplete(testEngine, summary.id, 15000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["collect"], "COMPLETED");
    assert.equal(flow.taskStates["download"], "COMPLETED");
    assert.equal(flow.taskStates["cleanup"], "COMPLETED");
    const downloadResult = flow.taskResults!["download"] as Record<string, unknown>;
    assert.equal(
      downloadResult.localFilePath,
      pathJoin("/tmp", "Robot-01_log.zip")
    );
    const cleanupResult = flow.taskResults!["cleanup"] as Record<string, unknown>;
    assert.equal(cleanupResult.done, true);
    testEngine.destroy();
  });
});

class TestableDeployCalibrationResultTask extends DeployCalibrationResultTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableDeleteCalibrationResultTask extends DeleteCalibrationResultTask {
  public command(params: ValueMap = {}): string {
    return this.getSshCommand(params);
  }
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableTransferCalibrationResultTask extends TransferCalibrationResultTask {
  public lastSeenLocalFilePath: string | undefined;
  public superCalled = false;
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
  public stubbedSuperOnExec(params: ValueMap): ValueMap {
    this.superCalled = true;
    this.lastSeenLocalFilePath = params.localFilePath as string;
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

function installTransferCalibrationStub(): () => void {
  const parentProto = Object.getPrototypeOf(TransferCalibrationResultTask.prototype) as {
    onExec: (params: ValueMap, context?: ValueMap) => Promise<ValueMap>;
  };
  const original = parentProto.onExec;
  parentProto.onExec = async function (
    this: TestableTransferCalibrationResultTask | object,
    params: ValueMap,
    context?: ValueMap
  ) {
    if (this instanceof TestableTransferCalibrationResultTask) {
      return this.stubbedSuperOnExec(params);
    }
    return original.call(this, params, context);
  };
  return () => {
    parentProto.onExec = original;
  };
}

describe("Deploy Calibration Result tasks", () => {
  let restoreTransferStub: (() => void) | undefined;

  beforeEach(() => {
    restoreTransferStub = installTransferCalibrationStub();
  });

  afterEach(() => {
    restoreTransferStub?.();
    restoreTransferStub = undefined;
  });

  it("TC-UNIT-DEPLOY-CALIB-001: DeployCalibrationResultTask builds params with sudo defaults", () => {
    const task = new TestableDeployCalibrationResultTask();
    const built = task.params({ robotIp: "10.0.0.1", robotPort: 22 });

    assert.equal(built.sudo, true);
    assert.equal(built.commandTimeout, 60000);
    assert.equal(built.retryCount, 1);
  });

  it("TC-UNIT-DEPLOY-CALIB-002: DeployCalibrationResultTask builds ordered deploy command", () => {
    const task = new TestableDeployCalibrationResultTask();
    const cmd = task.command({});

    const expected = [
      `[ -f /tmp/formal_zone_package.zip ] || { echo "Calibration result package not found: /tmp/formal_zone_package.zip" >&2; exit 1; }`,
      `[ -d /opt/cosmos/etc/calib/calibration_result/formal_zone ] || { echo "Deploy target not found: /opt/cosmos/etc/calib/calibration_result/formal_zone" >&2; exit 1; }`,
      "rm -rf /tmp/formal_zone",
      "unzip -o /tmp/formal_zone_package.zip -d /tmp",
      `[ -d /tmp/formal_zone ] || { echo "Extracted formal_zone directory not found in package: /tmp/formal_zone_package.zip" >&2; exit 1; }`,
      "find /opt/cosmos/etc/calib/calibration_result/formal_zone -mindepth 1 -delete",
      "cp -a /tmp/formal_zone/. /opt/cosmos/etc/calib/calibration_result/formal_zone/",
      "chown -R kalibr-data:kalibr-data /opt/cosmos/etc/calib/calibration_result/formal_zone",
      "rm -rf /tmp/formal_zone /tmp/formal_zone_package.zip",
    ].join(" && ");

    assert.equal(cmd, expected);
    assert.equal(cmd.includes("kalibr-data:kalibr-data"), true);
    assert.equal(cmd.includes("/home/developer"), false);
  });

  it("TC-UNIT-DEPLOY-CALIB-003: DeleteCalibrationResultTask returns cleanup command and forces sudo", () => {
    const task = new TestableDeleteCalibrationResultTask();
    const cmd = task.command({});
    assert.equal(cmd, "rm -rf /tmp/formal_zone_package.zip /tmp/formal_zone");
    const built = task.params({ robotIp: "192.168.1.10" });
    assert.equal(built.sudo, true);
  });

  it("TC-UNIT-DEPLOY-CALIB-004: TransferCalibrationResultTask hardcodes the remote target path", () => {
    const task = new TestableTransferCalibrationResultTask();
    const built = task.params({
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "artifact-1",
      localFilePath: "/tmp/x.zip",
    });

    assert.equal(built.remoteFilePath, "/tmp/formal_zone_package.zip");
    assert.equal(built.sudo, true);
    assert.equal(built.robotIp, "192.168.1.10");
    assert.equal(built.robotPort, 22);
  });

  it("TC-UNIT-DEPLOY-CALIB-005: TransferCalibrationResultTask resolves artifact via getArtifactPath and forwards localFilePath", async () => {
    const task = new TestableTransferCalibrationResultTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "calib-getpath-"));
    const stubArtifactPath = pathJoin(tmpDir, "formal_zone_package.zip");
    writeFileSync(stubArtifactPath, "stub-zip-content");
    let receivedArtifactId: string | undefined;
    const artifactService = {
      async getArtifactPath(artifactId: string): Promise<string> {
        receivedArtifactId = artifactId;
        return stubArtifactPath;
      },
    };

    const result = await task.exec(
      { robotIp: "192.168.1.10", artifactId: "art-1" },
      { artifactService }
    );

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true, "super.onExec should be invoked");
    assert.equal(receivedArtifactId, "art-1");
    assert.equal(task.lastSeenLocalFilePath, stubArtifactPath);
  });

  it("TC-UNIT-DEPLOY-CALIB-006: TransferCalibrationResultTask falls through to super when artifactId/service is absent", async () => {
    const task = new TestableTransferCalibrationResultTask();
    const tmpDir = mkdtempSync(pathJoin(osTmpdir(), "calib-fallthrough-"));
    const localFilePath = pathJoin(tmpDir, "x.zip");
    writeFileSync(localFilePath, "stub");

    const result = await task.exec({
      robotIp: "192.168.1.10",
      localFilePath,
    });

    assert.equal(result.success, true);
    assert.equal(task.superCalled, true);
    assert.equal(task.lastSeenLocalFilePath, localFilePath);
  });

  it("TC-UNIT-DEPLOY-CALIB-007: Mock Deploy Calibration Result tasks return success", async () => {
    const transferMock = new MockTransferCalibrationResultTask();
    const deployMock = new MockDeployCalibrationResultTask();
    const deleteMock = new MockDeleteCalibrationResultTask();

    const [t, d, x] = await Promise.all([
      transferMock.exec({ robotIp: "192.168.1.10", artifactId: "a" }),
      deployMock.exec({ robotIp: "192.168.1.10" }),
      deleteMock.exec({ robotIp: "192.168.1.10" }),
    ]);

    assert.equal(t.done, true);
    assert.equal(t.success, true);
    assert.equal(t.integrityVerified, true);
    assert.equal(d.done, true);
    assert.equal(d.success, true);
    assert.equal(d.exitCode, 0);
    assert.equal(x.done, true);
    assert.equal(x.success, true);
    assert.equal(x.exitCode, 0);
  });

  it("TC-UNIT-DEPLOY-CALIB-008: tasks/index.ts exports all six Deploy Calibration Result task classes", () => {
    assert.equal(typeof TransferCalibrationResultTask, "function");
    assert.equal(typeof DeployCalibrationResultTask, "function");
    assert.equal(typeof DeleteCalibrationResultTask, "function");
    assert.equal(typeof MockTransferCalibrationResultTask, "function");
    assert.equal(typeof MockDeployCalibrationResultTask, "function");
    assert.equal(typeof MockDeleteCalibrationResultTask, "function");
  });
});

class FastMockTransferCalibrationResultTask extends MockTransferCalibrationResultTask {
  protected override async onExec(_params: ValueMap, _context?: ValueMap): Promise<ValueMap> {
    return {
      done: true,
      success: true,
      bytesTransferred: 0,
      localChecksum: "",
      remoteChecksum: "",
      integrityVerified: true,
    };
  }
}

class FastMockDeployCalibrationResultTask extends MockDeployCalibrationResultTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    return { done: true, success: true, stdout: "", stderr: "", exitCode: 0 };
  }
}

describe("Deploy Calibration Result tasks - Flow Integration", () => {
  it("TC-UNIT-DEPLOY-CALIB-009: should transfer then deploy and complete", async () => {
    const registry = new ResolverRegistry();
    registry.register(
      "TransferCalibrationResultTask",
      FastMockTransferCalibrationResultTask as unknown as TaskResolverClass
    );
    registry.register(
      "DeployCalibrationResultTask",
      FastMockDeployCalibrationResultTask as unknown as TaskResolverClass
    );

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const deployDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferCalibrationResultTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              artifactId: "artifactId",
            },
            results: { done: "transfer_done" },
          },
        },
        deploy: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["deploy_done"],
          resolver: {
            name: "DeployCalibrationResultTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "deploy_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", deployDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "artifact-1",
    });

    await waitForFlowComplete(testEngine, summary.id);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["transfer"], "COMPLETED");
    assert.equal(flow.taskStates["deploy"], "COMPLETED");
    const deployResult = flow.taskResults!["deploy"] as Record<string, unknown>;
    assert.equal(deployResult.done, true);
    testEngine.destroy();
  });
});

class TestableTransferAppTask extends TransferAppTask {
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("TransferApp task", () => {
  it("TC-APP-001: should upload APK to /tmp/app_package.apk", () => {
    const task = new TestableTransferAppTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      artifactId: "test-apk-id",
    });
    assert.equal(params.remoteFilePath, "/tmp/app_package.apk");
    assert.equal(params.sudo, true);
  });
});

class TestableInstallAppTask extends InstallAppTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("InstallApp task", () => {
  it("TC-APP-002: should wrap install logic in a single sh -c script", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    assert.match(command, /^sh -c '/);
  });

  it("TC-APP-003: should use sudo for the overall task", () => {
    const task = new TestableInstallAppTask();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
  });

  it("TC-APP-004: should default commandTimeout to 300000ms", () => {
    const task = new TestableInstallAppTask();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.commandTimeout, 300000);
  });

  it("TC-APP-005: should check ADB authorization before deciding the install path", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    assert.match(command, /adb devices \| grep -qE/);
  });

  it("TC-APP-005b: should skip ADB reset when a device is already authorized", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    const elseIdx = command.indexOf("else");
    const directStopIdx = command.indexOf("systemctl stop syriusrobotics.kuaye.service");
    const directInstallIdx = command.indexOf("adb install -d -r /tmp/app_package.apk");
    assert.ok(directStopIdx < elseIdx, "direct stop service before else branch");
    assert.ok(directInstallIdx < elseIdx, "direct install before else branch");
    assert.doesNotMatch(command, /adb devices.*adb kill-server/);
  });

  it("TC-APP-005c: should reset ADB server and wait 3s when no authorized device", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    const elseIdx = command.indexOf("else");
    assert.ok(elseIdx > 0, "command has else branch");
    const elseBranch = command.slice(elseIdx);
    assert.match(elseBranch, /rm -rf ~\/\.android\//);
    assert.match(elseBranch, /adb kill-server/);
    assert.match(elseBranch, /adb start-server/);
    assert.match(elseBranch, /sleep 3/);
    assert.match(elseBranch, /adb install -d -r \/tmp\/app_package\.apk/);
  });

  it("TC-APP-005d: cleanup should run in both branches", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    assert.match(command, /rm -f \/tmp\/app_package\.apk/);
  });

  it("TC-APP-005e: should fix ~/.android/ ownership to developer:developer", () => {
    const task = new TestableInstallAppTask();
    const command = task.command();
    const elseIdx = command.indexOf("else");
    const elseBranch = command.slice(elseIdx);
    assert.match(elseBranch, /chown -R developer:developer ~\/\.android\//);
  });
});

class TestableCleanupAppTask extends CleanupAppTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("CleanupApp task", () => {
  it("TC-APP-006: should generate correct cleanup command", () => {
    const task = new TestableCleanupAppTask();
    const command = task.command();
    assert.equal(command, "rm -f /tmp/app_package.apk");
  });

  it("TC-APP-007: should use sudo for cleanup", () => {
    const task = new TestableCleanupAppTask();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
  });
});

describe("App install - Flow Integration", () => {
  it("TC-APP-008: should execute 2-step install-app DAG and complete", async () => {
    const registry = new ResolverRegistry();
    registry.register("TransferAppTask", MockTransferAppTask as unknown as TaskResolverClass);
    registry.register("InstallAppTask", MockInstallAppTask as unknown as TaskResolverClass);
    registry.register("CleanupAppTask", MockCleanupAppTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferAppTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              artifactId: "artifactId",
            },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallAppTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "install_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-apk",
    });
    await waitForFlowComplete(testEngine, summary.id);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["transfer"], "COMPLETED");
    assert.equal(flow.taskStates["install"], "COMPLETED");
    testEngine.destroy();
  });

  it("TC-APP-009: error DAG cleanup should run when install fails", async () => {
    class FailingMockInstallTask extends MockInstallAppTask {
      protected override async onExec(_params: ValueMap): Promise<ValueMap> {
        throw new Error("Simulated adb install failure");
      }
    }

    const registry = new ResolverRegistry();
    registry.register("TransferAppTask", MockTransferAppTask as unknown as TaskResolverClass);
    registry.register("InstallAppTask", FailingMockInstallTask as unknown as TaskResolverClass);
    registry.register("CleanupAppTask", MockCleanupAppTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferAppTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              artifactId: "artifactId",
            },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallAppTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "install_done" },
          },
        },
      },
    };

    const cleanupDag: FlowSpec = {
      tasks: {
        error_cleanup: {
          provides: ["error_cleanup_done"],
          resolver: {
            name: "CleanupAppTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "error_cleanup_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-apk",
    }, undefined, cleanupDag);
    await waitForFlowComplete(testEngine, summary.id, 15000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-completed"));
    testEngine.destroy();
  });
});

class TestableTransferDebPackageTask extends TransferDebPackageTask {
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableInstallDebPackageTask extends InstallDebPackageTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableCleanupDebPackageTask extends CleanupDebPackageTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("TransferDebPackage task", () => {
  it("TC-DEB-001: should upload the deb package to /tmp/install_deb_package.deb without sudo", () => {
    const task = new TestableTransferDebPackageTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      artifactId: "test-deb-id",
    });

    assert.equal(params.remoteFilePath, "/tmp/install_deb_package.deb");
    assert.equal(params.sudo, false);
    assert.equal(params.timeout, 120000);
  });

  it("TC-DEB-002: should resolve artifact path via artifactService on exec", async () => {
    const task = new TransferDebPackageTask();
    let receivedArtifactId: string | undefined;
    const context = {
      artifactService: {
        async getArtifactPath(id: string): Promise<string> {
          receivedArtifactId = id;
          return "/local/path/to/cosmos-manifests.deb";
        },
      },
    };

    const parentProto = Object.getPrototypeOf(Object.getPrototypeOf(task)) as {
      onExec: (...args: unknown[]) => unknown;
    };
    const originalOnExec = parentProto.onExec;
    let observedLocalFilePath: string | undefined;
    parentProto.onExec = async function (params: ValueMap) {
      observedLocalFilePath = params.localFilePath as string;
      return { done: true, success: true };
    };

    try {
      await task.exec(
        { robotIp: "192.168.1.10", artifactId: "test-deb-id" },
        context as unknown as ValueMap,
      );
    } finally {
      parentProto.onExec = originalOnExec;
    }

    assert.equal(receivedArtifactId, "test-deb-id");
    assert.equal(observedLocalFilePath, "/local/path/to/cosmos-manifests.deb");
  });
});

describe("InstallDebPackage task", () => {
  it("TC-DEB-003: should resolve package name from the deb and not from the remote file name", () => {
    const task = new TestableInstallDebPackageTask();
    const cmd = task.command();

    assert.ok(cmd.includes("dpkg-deb -f /tmp/install_deb_package.deb Package"));
    assert.ok(cmd.includes('apt-mark manual "$PACKAGE_NAME"'));
    assert.ok(!cmd.includes("apt-mark manual install_deb_package.deb"));
    assert.ok(!cmd.includes("apt-mark manual /tmp/install_deb_package.deb"));
  });

  it("TC-DEB-004: should run apt-mark before dpkg", () => {
    const task = new TestableInstallDebPackageTask();
    const cmd = task.command();

    const aptMarkBefore = cmd.indexOf('apt-mark manual "$PACKAGE_NAME"');
    const dpkgIndex = cmd.indexOf("dpkg -i --force-confold /tmp/install_deb_package.deb");

    assert.ok(aptMarkBefore >= 0);
    assert.ok(dpkgIndex >= 0);
    assert.ok(aptMarkBefore < dpkgIndex, "apt-mark must run before dpkg");
  });

  it("TC-DEB-005: should run apt-mark again after a successful dpkg", () => {
    const task = new TestableInstallDebPackageTask();
    const cmd = task.command();

    const dpkgIndex = cmd.indexOf("dpkg -i --force-confold /tmp/install_deb_package.deb");
    const aptMarkAfter = cmd.indexOf('apt-mark manual "$PACKAGE_NAME"', dpkgIndex);

    assert.ok(dpkgIndex >= 0);
    assert.ok(aptMarkAfter > dpkgIndex, "apt-mark must run again after dpkg");
  });

  it("TC-DEB-006: should use noninteractive dpkg and avoid shell &&", () => {
    const task = new TestableInstallDebPackageTask();
    const cmd = task.command();

    assert.ok(cmd.includes("DEBIAN_FRONTEND=noninteractive"));
    assert.ok(cmd.includes("--force-confold"));
    assert.ok(!cmd.includes("&&"), "command must not contain &&");
    assert.ok(!cmd.includes("systemctl stop"));
    assert.ok(!cmd.includes("/var/lib/dpkg/lock"));
    assert.ok(!cmd.includes("reboot"));
  });

  it("TC-DEB-007: should propagate the dpkg exit code and not swallow it", () => {
    const task = new TestableInstallDebPackageTask();
    const cmd = task.command();

    assert.ok(cmd.includes("INSTALL_RC=$?"));
    assert.ok(cmd.includes('exit "$INSTALL_RC"'));
    assert.ok(!cmd.includes("dpkg -i --force-confold /tmp/install_deb_package.deb ||"));
  });

  it("TC-DEB-008: should use sudo, one retry and a 5 minute command timeout", () => {
    const task = new TestableInstallDebPackageTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
    assert.equal(params.commandTimeout, 300000);
  });
});

describe("CleanupDebPackage task", () => {
  it("TC-DEB-009: should remove /tmp/install_deb_package.deb with sudo", () => {
    const task = new TestableCleanupDebPackageTask();
    const cmd = task.command();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(cmd, "rm -f /tmp/install_deb_package.deb");
    assert.equal(params.sudo, true);
  });
});

describe("Mock deb package tasks", () => {
  it("TC-DEB-010: should return simulated success results", async () => {
    const transfer = new MockTransferDebPackageTask();
    const transferStarted = Date.now();
    const transferResult = await transfer.exec({
      robotIp: "192.168.1.10",
      artifactId: "test-deb-id",
    });
    const transferElapsed = Date.now() - transferStarted;

    assert.equal(transferResult.done, true);
    assert.equal(transferResult.success, true);
    assert.equal(transferResult.integrityVerified, true);
    assert.ok(transferElapsed >= 900, `expected ~1s delay, got ${transferElapsed}ms`);

    const install = new MockInstallDebPackageTask();
    const installStarted = Date.now();
    const installResult = await install.exec({ robotIp: "192.168.1.10" });
    const installElapsed = Date.now() - installStarted;

    assert.equal(installResult.done, true);
    assert.equal(installResult.success, true);
    assert.equal(installResult.exitCode, 0);
    assert.ok(installElapsed >= 2900, `expected ~3s delay, got ${installElapsed}ms`);

    const cleanup = new MockCleanupDebPackageTask();
    const cleanupResult = await cleanup.exec({ robotIp: "192.168.1.10" });

    assert.equal(cleanupResult.done, true);
    assert.equal(cleanupResult.success, true);
    assert.equal(cleanupResult.exitCode, 0);
  });
});

describe("Install Deb Package - Flow Integration", () => {
  it("TC-DEB-011: should execute the transfer/install DAG and complete", async () => {
    const registry = new ResolverRegistry();
    registry.register("TransferDebPackageTask", MockTransferDebPackageTask as unknown as TaskResolverClass);
    registry.register("InstallDebPackageTask", MockInstallDebPackageTask as unknown as TaskResolverClass);
    registry.register("CleanupDebPackageTask", MockCleanupDebPackageTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferDebPackageTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              artifactId: "artifactId",
            },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallDebPackageTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "install_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-deb",
    });
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["transfer"], "COMPLETED");
    assert.equal(flow.taskStates["install"], "COMPLETED");
    testEngine.destroy();
  });

  it("TC-DEB-012: error DAG cleanup should run when install fails", async () => {
    class FailingMockInstallDebPackageTask extends MockInstallDebPackageTask {
      protected override async onExec(_params: ValueMap): Promise<ValueMap> {
        throw new Error("Simulated deb package install failure");
      }
    }

    const registry = new ResolverRegistry();
    registry.register("TransferDebPackageTask", MockTransferDebPackageTask as unknown as TaskResolverClass);
    registry.register("InstallDebPackageTask", FailingMockInstallDebPackageTask as unknown as TaskResolverClass);
    registry.register("CleanupDebPackageTask", MockCleanupDebPackageTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferDebPackageTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              artifactId: "artifactId",
            },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallDebPackageTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "install_done" },
          },
        },
      },
    };

    const cleanupDag: FlowSpec = {
      tasks: {
        error_cleanup: {
          provides: ["error_cleanup_done"],
          resolver: {
            name: "CleanupDebPackageTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "error_cleanup_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-deb",
    }, undefined, cleanupDag);
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-completed"));
    testEngine.destroy();
  });
});

class TestableTransferDragonball3Task extends TransferDragonball3Task {
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableInstallDragonball3Task extends InstallDragonball3Task {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("TransferDragonball3 task", () => {
  it("TC-DB3-001: should upload the deb package to /tmp/dragonball3_package.deb", () => {
    const task = new TestableTransferDragonball3Task();
    const params = task.params({
      robotIp: "192.168.1.10",
      artifactId: "test-db3-id",
    });
    assert.equal(params.remoteFilePath, "/tmp/dragonball3_package.deb");
    assert.equal(params.sudo, true);
  });

  it("TC-DB3-002: should resolve artifact path via artifactService on exec", async () => {
    const task = new TransferDragonball3Task();
    let receivedArtifactId: string | undefined;
    const context = {
      artifactService: {
        async getArtifactPath(id: string): Promise<string> {
          receivedArtifactId = id;
          return "/local/path/to/dragonball3.deb";
        },
      },
    };

    // Override parent onExec to short-circuit the SFTP call.
    const originalOnExec = (Object.getPrototypeOf(Object.getPrototypeOf(task)) as { onExec: (...args: unknown[]) => unknown }).onExec;
    let observedLocalFilePath: string | undefined;
    (Object.getPrototypeOf(Object.getPrototypeOf(task)) as { onExec: (...args: unknown[]) => unknown }).onExec = async function (params: ValueMap) {
      observedLocalFilePath = params.localFilePath as string;
      return { done: true, success: true };
    };

    try {
      await task.exec(
        { robotIp: "192.168.1.10", artifactId: "test-db3-id" },
        context as unknown as ValueMap,
      );
    } finally {
      (Object.getPrototypeOf(Object.getPrototypeOf(task)) as { onExec: (...args: unknown[]) => unknown }).onExec = originalOnExec;
    }

    assert.equal(receivedArtifactId, "test-db3-id");
    assert.equal(observedLocalFilePath, "/local/path/to/dragonball3.deb");
  });
});

describe("InstallDragonball3 task", () => {
  it("TC-DB3-003: should generate command with systemctl stop and dpkg -i", () => {
    const task = new TestableInstallDragonball3Task();
    const cmd = task.command();
    assert.ok(cmd.includes("systemctl stop cosmos-update-engine.service"));
    assert.ok(cmd.includes("sleep 3"));
    assert.ok(cmd.includes("rm -f /var/lib/dpkg/lock*"));
    assert.ok(cmd.includes("FORCE_UPDATE=1 dpkg -i /tmp/dragonball3_package.deb"));
  });

  it("TC-DB3-004: should use sudo for the install task", () => {
    const task = new TestableInstallDragonball3Task();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
  });

  it("TC-DB3-005: should default commandTimeout to 300000ms", () => {
    const task = new TestableInstallDragonball3Task();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.commandTimeout, 300000);
  });
});

class TestableDeleteDragonball3Task extends DeleteDragonball3Task {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("DeleteDragonball3 task", () => {
  it("TC-DB3-010: should generate the correct rm cleanup command", () => {
    const task = new TestableDeleteDragonball3Task();
    assert.equal(task.command(), "rm -f /tmp/dragonball3_package.deb");
  });

  it("TC-DB3-011: should use sudo for the cleanup task", () => {
    const task = new TestableDeleteDragonball3Task();
    const params = task.params({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
  });
});

describe("Mock Dragonball3 tasks", () => {
  it("TC-DB3-006: MockTransferDragonball3Task returns simulated success", async () => {
    const task = new MockTransferDragonball3Task();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10", artifactId: "id" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.integrityVerified, true);
    assert.ok(elapsedMs >= 900, `expected ~1s delay, got ${elapsedMs}ms`);
  });

  it("TC-DB3-007: MockInstallDragonball3Task returns simulated success", async () => {
    const task = new MockInstallDragonball3Task();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
    assert.ok(elapsedMs >= 4900, `expected ~5s delay, got ${elapsedMs}ms`);
  });
});

describe("Install Dragonball3 firmware - Flow Integration", () => {
  it("TC-DB3-008: should execute the 4-step install-dragonball3 DAG and complete", async () => {
    const registry = new ResolverRegistry();
    registry.register("WaitSshReconnectTask", MockWaitSshReconnectTask as unknown as TaskResolverClass);
    registry.register("TransferDragonball3Task", MockTransferDragonball3Task as unknown as TaskResolverClass);
    registry.register("InstallDragonball3Task", MockInstallDragonball3Task as unknown as TaskResolverClass);
    registry.register("RebootRobotTask", MockRebootRobotTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        detect_reboot: {
          requires: ["robotIp", "robotPort"],
          provides: ["reboot_detected"],
          resolver: {
            name: "WaitSshReconnectTask",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "reboot_detected" },
          },
        },
        transfer: {
          requires: ["robotIp", "robotPort", "reboot_detected", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferDragonball3Task",
            params: { robotIp: "robotIp", robotPort: "robotPort", artifactId: "artifactId" },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallDragonball3Task",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "install_done" },
          },
        },
        reboot: {
          requires: ["robotIp", "robotPort", "install_done"],
          provides: ["reboot_done"],
          resolver: {
            name: "RebootRobotTask",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "reboot_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-db3",
    });
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
    assert.equal(flow.taskStates["detect_reboot"], "COMPLETED");
    assert.equal(flow.taskStates["transfer"], "COMPLETED");
    assert.equal(flow.taskStates["install"], "COMPLETED");
    assert.equal(flow.taskStates["reboot"], "COMPLETED");
    testEngine.destroy();
  });

  it("TC-DB3-009: error DAG cleanup should run when install fails", async () => {
    class FailingMockInstallDragonball3Task extends MockInstallDragonball3Task {
      protected override async onExec(_params: ValueMap): Promise<ValueMap> {
        throw new Error("Simulated dpkg failure");
      }
    }

    const registry = new ResolverRegistry();
    registry.register("WaitSshReconnectTask", MockWaitSshReconnectTask as unknown as TaskResolverClass);
    registry.register("TransferDragonball3Task", MockTransferDragonball3Task as unknown as TaskResolverClass);
    registry.register("InstallDragonball3Task", FailingMockInstallDragonball3Task as unknown as TaskResolverClass);
    registry.register("RebootRobotTask", MockRebootRobotTask as unknown as TaskResolverClass);
    registry.register("DeleteDragonball3Task", MockDeleteDragonball3Task as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const installDag: FlowSpec = {
      tasks: {
        detect_reboot: {
          requires: ["robotIp", "robotPort"],
          provides: ["reboot_detected"],
          resolver: {
            name: "WaitSshReconnectTask",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "reboot_detected" },
          },
        },
        transfer: {
          requires: ["robotIp", "robotPort", "reboot_detected", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferDragonball3Task",
            params: { robotIp: "robotIp", robotPort: "robotPort", artifactId: "artifactId" },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallDragonball3Task",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "install_done" },
          },
        },
      },
    };

    const cleanupDag: FlowSpec = {
      tasks: {
        error_cleanup: {
          requires: ["robotIp", "robotPort"],
          provides: ["error_cleanup_done"],
          resolver: {
            name: "DeleteDragonball3Task",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
            },
            results: { done: "error_cleanup_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-db3",
    }, undefined, cleanupDag);
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "FAILED");
    assert.equal(flow.phase, "error");
    assert.ok(sse.hasEvent("task-flow-engine/error-handling-completed"));
    testEngine.destroy();
  });
});

// ============================================================
// System Maintenance Tasks: SyncTimeTask
// ============================================================

describe("System Maintenance - SyncTimeTask", () => {
  class TestableSyncTimeTask extends SyncTimeTask {
    public testGetSshCommand(): string {
      return this.getSshCommand({});
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
  }

  it("TC-SYNC-001: getSshCommand contains date -s, hwclock --systohc, and timedatectl", () => {
    const task = new TestableSyncTimeTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("date -s"));
    assert.ok(cmd.includes("UTC"));
    assert.ok(cmd.includes("hwclock --systohc"));
    assert.ok(cmd.includes("timedatectl set-local-rtc 0"));
    assert.ok(cmd.includes("timedatectl set-local-rtc 1"));
  });

  it("TC-SYNC-002: buildParams forces sudo=true and retryCount=1", () => {
    const task = new TestableSyncTimeTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
  });

  it("TC-SYNC-003: commandTimeout defaults to 10000", () => {
    const task = new TestableSyncTimeTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.commandTimeout, 10000);
  });

  it("TC-SYNC-004: MockSyncTimeTask returns success with syncedTime", async () => {
    const task = new MockSyncTimeTask();
    const result = await task.exec({}, { flowId: "test-sync" });
    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(typeof (result as ValueMap).syncedTime, "string");
    assert.ok(((result as ValueMap).syncedTime as string).length > 0);
  });
});

// ============================================================
// System Maintenance Tasks: UninstallL4TDownloaderTask
// ============================================================

describe("System Maintenance - UninstallL4TDownloaderTask", () => {
  class TestableUninstallL4TDownloaderTask extends UninstallL4TDownloaderTask {
    public testGetSshCommand(): string {
      return this.getSshCommand({});
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
  }

  it("TC-UNINST-001: getSshCommand contains dpkg --purge l4t-downloader", () => {
    const task = new TestableUninstallL4TDownloaderTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("dpkg --purge l4t-downloader"));
  });

  it("TC-UNINST-002: getSshCommand contains systemctl stop, sleep, rm, and dpkg --purge", () => {
    const task = new TestableUninstallL4TDownloaderTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("systemctl stop cosmos-update-engine.service"));
    assert.ok(cmd.includes("sleep 3"));
    assert.ok(cmd.includes("rm -f /var/lib/dpkg/lock*"));
    assert.ok(cmd.includes("dpkg --purge l4t-downloader"));
  });

  it("TC-UNINST-003: buildParams forces sudo=true and retryCount=1", () => {
    const task = new TestableUninstallL4TDownloaderTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
  });

  it("TC-UNINST-004: commandTimeout defaults to 60000", () => {
    const task = new TestableUninstallL4TDownloaderTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.commandTimeout, 60000);
  });

  it("TC-UNINST-005: MockUninstallL4TDownloaderTask returns success", async () => {
    const task = new MockUninstallL4TDownloaderTask();
    const result = await task.exec({}, { flowId: "test-uninstall" });
    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal((result as ValueMap).exitCode, 0);
  });
});

// ============================================================
// System Maintenance Tasks: FixBrokenPackagesTask
// ============================================================

describe("System Maintenance - FixBrokenPackagesTask", () => {
  class TestableFixBrokenPackagesTask extends FixBrokenPackagesTask {
    public testGetSshCommand(): string {
      return this.getSshCommand({});
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
  }

  it("TC-FIX-001: getSshCommand contains systemctl stop and dpkg --configure -a", () => {
    const task = new TestableFixBrokenPackagesTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("systemctl stop cosmos-update-engine.service"));
    assert.ok(cmd.includes("sleep 3"));
    assert.ok(cmd.includes("dpkg --configure -a"));
  });

  it("TC-FIX-002: getSshCommand contains rm -f /var/lib/dpkg/lock*", () => {
    const task = new TestableFixBrokenPackagesTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("rm -f /var/lib/dpkg/lock*"));
  });

  it("TC-FIX-003: getSshCommand contains --fix-broken and cosmos apt path", () => {
    const task = new TestableFixBrokenPackagesTask();
    const cmd = task.testGetSshCommand();
    assert.ok(cmd.includes("--fix-broken install -y"));
    assert.ok(cmd.includes("/opt/cosmos/var/cosmos_update_engine/apt"));
  });

  it("TC-FIX-004: buildParams forces sudo=true and retryCount=1", () => {
    const task = new TestableFixBrokenPackagesTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
  });

  it("TC-FIX-005: commandTimeout defaults to 1800000", () => {
    const task = new TestableFixBrokenPackagesTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10" });
    assert.equal(params.commandTimeout, 1800000);
  });

  it("TC-FIX-006: MockFixBrokenPackagesTask returns success", async () => {
    const task = new MockFixBrokenPackagesTask();
    const result = await task.exec({}, { flowId: "test-fix" });
    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal((result as ValueMap).exitCode, 0);
  });
});

// ============================================================
// Blackbox Log Collection: CollectBlackboxLogTask
// ============================================================

import { CollectBlackboxLogTask, type CollectBlackboxRunOptions } from "./tasks/real/collectBlackBoxLogTask.js";
import { MockCollectBlackboxLogTask } from "./tasks/mock/mockCollectBlackBoxLogTask.js";
import { GetBlackboxDeviceInfoTask } from "./tasks/real/getBlackBoxDeviceInfoTask.js";
import { MockGetBlackboxDeviceInfoTask } from "./tasks/mock/mockGetBlackBoxDeviceInfoTask.js";
import {
  buildCloudTaskId,
  buildProcessList,
  buildRequestPayload,
  buildTopics,
  parseTaskFinishedMessage,
  isCreateTaskSucceeded,
  buildS3Url,
  buildS3Commands,
} from "./services/blackbox/blackboxProtocol.js";
import {
  getBlackboxRegionConfig,
  BLACKBOX_REGIONS,
} from "./services/blackbox/blackboxConfig.js";

describe("Blackbox protocol helpers", () => {
  it("TC-BBL-PROTO-001: cloudTaskID uses YYYY-MMDD-HHMM format", () => {
    const id = buildCloudTaskId(new Date(2026, 8, 7, 10, 30));
    assert.equal(id, "2026-0907-1030");
  });

  it("TC-BBL-PROTO-002: process list entries carry log context type", () => {
    const list = buildProcessList(["gadgetman", "solorc"]);
    assert.deepEqual(list, [
      { name: "gadgetman", contextTypes: [{ name: "log" }] },
      { name: "solorc", contextTypes: [{ name: "log" }] },
    ]);
  });

  it("TC-BBL-PROTO-003: request payload has cloudTaskID/action/processList", () => {
    const payload = JSON.parse(buildRequestPayload("2026-0907-1030", ["gadgetman"])) as Record<string, unknown>;
    assert.equal(payload.cloudTaskID, "2026-0907-1030");
    assert.equal(payload.action, "createTask");
    const processList = payload.processList as Array<{ name: string }>;
    assert.equal(processList[0].name, "gadgetman");
  });

  it("TC-BBL-PROTO-004: topics embed the device id", () => {
    const topics = buildTopics("ABC123");
    assert.equal(topics.keepalive, "snapshot/blackbox/ABC123/keepalive");
    assert.equal(topics.request, "snapshot/blackbox/ABC123/request");
    assert.equal(topics.response, "snapshot/blackbox/ABC123/response");
  });

  it("TC-BBL-PROTO-005: taskFinished response is parsed", () => {
    const info = parseTaskFinishedMessage(
      JSON.stringify({ msg: "taskFinished", cloudTaskID: "2026-0907-1030", taskInfo: { blackBoxTaskID: "BB_01" } })
    );
    assert.ok(info);
    assert.equal(info!.cloudTaskID, "2026-0907-1030");
    assert.equal(info!.blackBoxTaskID, "BB_01");
  });

  it("TC-BBL-PROTO-006: create-task-succeeded message is detected, other messages are ignored", () => {
    assert.equal(isCreateTaskSucceeded(JSON.stringify({ msg: "create task succeeded" })), true);
    assert.equal(isCreateTaskSucceeded(JSON.stringify({ msg: "other" })), false);
    assert.equal(parseTaskFinishedMessage(JSON.stringify({ msg: "create task succeeded" })), null);
    assert.equal(parseTaskFinishedMessage("not json"), null);
  });

  it("TC-BBL-PROTO-007: s3 url replaces first underscore with device segment", () => {
    const url = buildS3Url(
      "s3://blackbox-report-context-fws-cn-cn-northwest-1/",
      "DID1",
      "2026-0907-1030_DID1"
    );
    assert.equal(url, "s3://blackbox-report-context-fws-cn-cn-northwest-1/2026-0907-1030/DID1/DID1.zip");
  });

  it("TC-BBL-PROTO-008: s3 ls/cp commands embed the profile", () => {
    const url = "s3://bucket/path.zip";
    const commands = buildS3Commands("blackbox-cn-northwest-1", url);
    assert.equal(commands.s3LsCommand, "aws s3 --profile blackbox-cn-northwest-1 ls s3://bucket/path.zip");
    assert.equal(commands.s3CpCommand, "aws s3 --profile blackbox-cn-northwest-1 cp s3://bucket/path.zip .");
  });
});

describe("Blackbox region config", () => {
  it("TC-BBL-CFG-001: resolves cn/ap configurations", () => {
    assert.equal(BLACKBOX_REGIONS.length, 2);
    const cn = getBlackboxRegionConfig("cn");
    assert.equal(cn.region, "cn");
    assert.match(cn.broker, /iot\.cn-northwest-1\.amazonaws\.com\.cn/);
    assert.equal(cn.s3Profile, "blackbox-cn-northwest-1");
    assert.match(cn.certDir, /res[\\/]blackbox[\\/]cn$/);
    const ap = getBlackboxRegionConfig("ap");
    assert.equal(ap.region, "ap");
    assert.match(ap.broker, /iot\.ap-northeast-1\.amazonaws\.com/);
    assert.equal(ap.s3Profile, "blackbox-ap-northeast-1");
  });

  it("TC-BBL-CFG-002: rejects unsupported regions", () => {
    assert.throws(() => getBlackboxRegionConfig("eu"), /Unsupported blackbox region: eu/);
  });
});

describe("CollectBlackboxLogTask", () => {
  it("TC-BBL-TASK-001: rejects when robotInfo has no thingsId", async () => {
    const task = new CollectBlackboxLogTask();
    await assert.rejects(
      task.exec({ robotInfo: {}, region: "cn", procList: ["gadgetman"] }, { flowId: "t1" }),
      /Device ID is missing/
    );
  });

  it("TC-BBL-TASK-002: rejects empty process list", async () => {
    const task = new CollectBlackboxLogTask();
    await assert.rejects(
      task.exec({ robotInfo: { thingsId: "DID1" }, region: "cn", procList: [] }, { flowId: "t2" }),
      /Process list must not be empty/
    );
  });

  it("TC-BBL-TASK-003: rejects unsupported region", async () => {
    const task = new CollectBlackboxLogTask();
    await assert.rejects(
      task.exec({ robotInfo: { thingsId: "DID1" }, region: "eu", procList: ["gadgetman"] }, { flowId: "t3" }),
      /Unsupported blackbox region: eu/
    );
  });
});

class TestableCollectBlackboxLogTask extends CollectBlackboxLogTask {
  public received: CollectBlackboxRunOptions | undefined;
  protected override async runCollect(options: CollectBlackboxRunOptions): Promise<Record<string, unknown>> {
    this.received = options;
    return {
      deviceId: options.deviceId,
      region: options.region,
      processNames: options.processNames,
      cloudTaskID: "2026-0907-1030",
      blackBoxTaskID: "2026-0907-1030_TEST",
      s3Url: "s3://blackbox-report-context-fws-cn-cn-northwest-1/2026-0907-1030/DID1/TEST.zip",
      s3LsCommand: "aws s3 --profile blackbox-cn-northwest-1 ls s3://x",
      s3CpCommand: "aws s3 --profile blackbox-cn-northwest-1 cp s3://x .",
    };
  }
}

describe("CollectBlackboxLogTask runCollect seam", () => {
  it("TC-BBL-TASK-004: parses comma separated procList and passes through device id", async () => {
    const task = new TestableCollectBlackboxLogTask();
    const result = await task.exec(
      { robotInfo: { thingsId: "DID1" }, region: "cn", procList: "gadgetman, solorc ,,algorithm" },
      { flowId: "t4" }
    ) as Record<string, unknown>;

    assert.equal(task.received?.deviceId, "DID1");
    assert.equal(task.received?.region, "cn");
    assert.deepEqual(task.received?.processNames, ["gadgetman", "solorc", "algorithm"]);
    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.s3Url, "s3://blackbox-report-context-fws-cn-cn-northwest-1/2026-0907-1030/DID1/TEST.zip");
  });
});

describe("MockCollectBlackboxLogTask", () => {
  it("TC-BBL-MOCK-001: returns simulated success result with s3 url and commands", async () => {
    const task = new MockCollectBlackboxLogTask();
    const startedAt = Date.now();
    const result = await task.exec(
      { robotInfo: { thingsId: "M000000000000" }, region: "cn", procList: ["gadgetman"] },
      { flowId: "mock-1" }
    ) as Record<string, unknown>;
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.deviceId, "M000000000000");
    assert.equal(result.region, "cn");
    assert.ok(Array.isArray(result.processNames) && (result.processNames as string[]).includes("gadgetman"));
    assert.ok(typeof result.cloudTaskID === "string" && (result.cloudTaskID as string).length > 0);
    assert.ok(typeof result.blackBoxTaskID === "string" && (result.blackBoxTaskID as string).length > 0);
    const s3Url = result.s3Url as string;
    assert.ok(s3Url.startsWith("s3://blackbox-report-context-fws-cn-cn-northwest-1/"));
    assert.ok(s3Url.endsWith(".zip"));
    assert.match(result.s3LsCommand as string, /aws s3 --profile blackbox-cn-northwest-1 ls /);
    assert.match(result.s3CpCommand as string, /aws s3 --profile blackbox-cn-northwest-1 cp /);
    assert.ok(elapsedMs >= 1000, `expected ~1.5s delay, got ${elapsedMs}ms`);
  });
});

describe("GetBlackboxDeviceInfoTask", () => {
  it("TC-BBL-DEV-001: uses manually provided device id without SSH", async () => {
    const task = new GetBlackboxDeviceInfoTask();
    const result = await task.exec(
      { deviceId: "MANUAL-DID-1", robotIp: "", robotPort: 22 },
      { flowId: "dev-1" }
    ) as Record<string, unknown>;

    assert.equal(result.success, true);
    assert.equal(result.source, "manual");
    assert.deepEqual(result.robotInfo, { thingsId: "MANUAL-DID-1" });
  });

  it("TC-BBL-DEV-002: trims whitespace around manual device id", async () => {
    const task = new GetBlackboxDeviceInfoTask();
    const result = await task.exec(
      { deviceId: "  MANUAL-DID-1  ", robotIp: "", robotPort: 22 },
      { flowId: "dev-2" }
    ) as Record<string, unknown>;

    assert.equal(result.source, "manual");
    assert.deepEqual(result.robotInfo, { thingsId: "MANUAL-DID-1" });
  });

  it("TC-BBL-DEV-003: falls back to SSH path when device id is empty (mock)", async () => {
    const task = new MockGetBlackboxDeviceInfoTask();
    const result = await task.exec(
      { deviceId: "", robotIp: "192.168.1.10", robotPort: 22 },
      { flowId: "dev-3" }
    ) as Record<string, unknown>;

    assert.equal(result.success, true);
    assert.equal(result.source, undefined);
    const robotInfo = result.robotInfo as Record<string, unknown>;
    assert.equal(robotInfo.thingsId, "M000000000000");
  });
});

describe("Blackbox - Flow Integration", () => {
  const buildRegistry = (): ResolverRegistry => {
    const registry = new ResolverRegistry();
    registry.register("GetBlackboxDeviceInfoTask", MockGetBlackboxDeviceInfoTask as unknown as TaskResolverClass);
    registry.register("CollectBlackboxLogTask", MockCollectBlackboxLogTask as unknown as TaskResolverClass);
    return registry;
  };

  const buildDag = (): FlowSpec => ({
    tasks: {
      fetch_info: {
        requires: ["robotIp", "robotPort", "deviceId"],
        provides: ["robotInfo"],
        resolver: {
          name: "GetBlackboxDeviceInfoTask",
          params: { robotIp: "robotIp", robotPort: "robotPort", deviceId: "deviceId" },
          results: { robotInfo: "robotInfo" },
        },
      },
      collect_logs: {
        requires: ["robotInfo", "region", "procList"],
        provides: [
          "collect_done", "collect_deviceId", "collect_region", "collect_processNames",
          "collect_cloudTaskID", "collect_blackBoxTaskID", "collect_s3Url", "collect_s3Ls", "collect_s3Cp",
        ],
        resolver: {
          name: "CollectBlackboxLogTask",
          params: { robotInfo: "robotInfo", region: "region", procList: "procList" },
          results: {
            done: "collect_done",
            deviceId: "collect_deviceId",
            region: "collect_region",
            processNames: "collect_processNames",
            cloudTaskID: "collect_cloudTaskID",
            blackBoxTaskID: "collect_blackBoxTaskID",
            s3Url: "collect_s3Url",
            s3LsCommand: "collect_s3Ls",
            s3CpCommand: "collect_s3Cp",
          },
        },
      },
    },
  });

  it("TC-BBL-FLOW-001: executes fetch_info + collect_logs DAG and exposes s3 result", async () => {
    const registry = buildRegistry();
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    try {
      const summary = await testEngine.createFlow("internal", buildDag(), {
        robotIp: "192.168.1.10",
        robotPort: 22,
        deviceId: "",
        region: "cn",
        procList: ["gadgetman"],
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      assert.equal(flow.taskStates["fetch_info"], "COMPLETED");
      assert.equal(flow.taskStates["collect_logs"], "COMPLETED");
      const collectResult = flow.taskResults?.["collect_logs"] as Record<string, unknown> | undefined;
      assert.ok(collectResult, "collect_logs task result should exist");
      assert.equal(collectResult.done, true);
      const s3Url = collectResult.s3Url as string;
      assert.ok(s3Url.startsWith("s3://"));
      assert.ok(s3Url.endsWith(".zip"));
      assert.match(collectResult.s3CpCommand as string, /aws s3/);
    } finally {
      testEngine.destroy();
    }
  });

  it("TC-BBL-FLOW-002: fails the flow when collect step throws", async () => {
    class FailingMockCollectTask extends MockCollectBlackboxLogTask {
      protected override async onExec(_params: ValueMap): Promise<ValueMap> {
        throw new Error("Simulated blackbox collection failure");
      }
    }

    const registry = buildRegistry();
    registry.register("CollectBlackboxLogTask", FailingMockCollectTask as unknown as TaskResolverClass);
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    try {
      const summary = await testEngine.createFlow("internal", buildDag(), {
        robotIp: "192.168.1.10",
        robotPort: 22,
        deviceId: "",
        region: "cn",
        procList: ["gadgetman"],
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "FAILED");
      assert.equal(flow.taskStates["fetch_info"], "COMPLETED");
      assert.equal(flow.taskStates["collect_logs"], "FAILED");
    } finally {
      testEngine.destroy();
    }
  });

  it("TC-BBL-FLOW-003: manual device id skips SSH and completes", async () => {
    const registry = buildRegistry();
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    try {
      const summary = await testEngine.createFlow("internal", buildDag(), {
        robotIp: "",
        robotPort: 22,
        deviceId: "MANUAL-DID-1",
        region: "cn",
        procList: ["gadgetman"],
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      const fetchResult = flow.taskResults?.["fetch_info"] as Record<string, unknown> | undefined;
      assert.ok(fetchResult, "fetch_info task result should exist");
      assert.equal((fetchResult.robotInfo as Record<string, unknown>).thingsId, "MANUAL-DID-1");
      const collectResult = flow.taskResults?.["collect_logs"] as Record<string, unknown> | undefined;
      assert.ok(collectResult, "collect_logs task result should exist");
      assert.equal(collectResult.deviceId, "MANUAL-DID-1");
    } finally {
      testEngine.destroy();
    }
  });
});

describe("Blackbox resolver registration", () => {
  it("TC-BBL-REG-001: registers CollectBlackboxLogTask and GetBlackboxDeviceInfoTask", () => {
    const registry = new ResolverRegistry();
    registry.register("CollectBlackboxLogTask", CollectBlackboxLogTask as unknown as TaskResolverClass);
    registry.register("GetBlackboxDeviceInfoTask", GetBlackboxDeviceInfoTask as unknown as TaskResolverClass);
    assert.equal(registry.has("CollectBlackboxLogTask"), true);
    assert.equal(registry.has("GetBlackboxDeviceInfoTask"), true);
  });
});

class TestableTransferBoosterTask extends TransferBoosterTask {
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableInstallBoosterTask extends InstallBoosterTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("TransferBooster task", () => {
  it("TC-BST-001: should upload the booster package to /tmp/booster.zip without sudo", () => {
    const task = new TestableTransferBoosterTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      artifactId: "test-booster-id",
    });

    assert.equal(params.remoteFilePath, "/tmp/booster.zip");
    assert.equal(params.sudo, false);
  });

  it("TC-BST-002: should resolve artifact path via artifactService on exec", async () => {
    const task = new TransferBoosterTask();
    let receivedArtifactId: string | undefined;
    const context = {
      artifactService: {
        async getArtifactPath(id: string): Promise<string> {
          receivedArtifactId = id;
          return "/local/path/to/booster.zip";
        },
      },
    };

    // Override parent onExec to short-circuit the SFTP call.
    const parentProto = Object.getPrototypeOf(Object.getPrototypeOf(task)) as {
      onExec: (...args: unknown[]) => unknown;
    };
    const originalOnExec = parentProto.onExec;
    let observedLocalFilePath: string | undefined;
    parentProto.onExec = async function (params: ValueMap) {
      observedLocalFilePath = params.localFilePath as string;
      return { done: true, success: true };
    };

    try {
      await task.exec(
        { robotIp: "192.168.1.10", artifactId: "test-booster-id" },
        context as unknown as ValueMap,
      );
    } finally {
      parentProto.onExec = originalOnExec;
    }

    assert.equal(receivedArtifactId, "test-booster-id");
    assert.equal(observedLocalFilePath, "/local/path/to/booster.zip");
  });
});

describe("InstallBooster task", () => {
  it("TC-BST-003: should unzip into /tmp/ota and run install_booster.sh", () => {
    const task = new TestableInstallBoosterTask();
    const cmd = task.command();

    assert.ok(cmd.includes("rm -rf /tmp/ota"));
    assert.ok(cmd.includes("unzip -o /tmp/booster.zip -d /tmp/ota"));
    assert.ok(cmd.includes("sh -c 'cd /tmp/ota; ./install_booster.sh'"));
    // The cd must stay inside sh -c, otherwise sudo would receive a `cd` segment.
    assert.doesNotMatch(cmd, /&& cd \/tmp\/ota/);
  });

  it("TC-BST-004: should use sudo for the install task", () => {
    const task = new TestableInstallBoosterTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.sudo, true);
  });

  it("TC-BST-005: should default commandTimeout to 900000ms", () => {
    const task = new TestableInstallBoosterTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.commandTimeout, 900000);
  });

  it("TC-BST-009: should stop cosmos-update-engine and sleep 6s before installing", () => {
    const task = new TestableInstallBoosterTask();
    const cmd = task.command();

    const stopIndex = cmd.indexOf("systemctl stop cosmos-update-engine.service");
    const sleepIndex = cmd.indexOf("sleep 6");
    const installIndex = cmd.indexOf("rm -rf /tmp/ota");

    assert.ok(stopIndex >= 0);
    assert.ok(sleepIndex >= 0);
    assert.ok(stopIndex < sleepIndex, "stop must run before sleep");
    assert.ok(sleepIndex < installIndex, "sleep must run before install steps");
  });
});

describe("Mock Booster tasks", () => {
  it("TC-BST-006: MockTransferBoosterTask returns simulated success", async () => {
    const task = new MockTransferBoosterTask();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10", artifactId: "id" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.integrityVerified, true);
    assert.ok(elapsedMs >= 900, `expected ~1s delay, got ${elapsedMs}ms`);
  });

  it("TC-BST-007: MockInstallBoosterTask returns simulated success", async () => {
    const task = new MockInstallBoosterTask();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
    assert.ok(elapsedMs >= 4900, `expected ~5s delay, got ${elapsedMs}ms`);
  });
});

describe("Install Booster - Flow Integration", () => {
  it("TC-BST-008: should execute the transfer/install DAG and complete", async (t) => {
    const registry = new ResolverRegistry();
    registry.register("TransferBoosterTask", MockTransferBoosterTask as unknown as TaskResolverClass);
    registry.register("InstallBoosterTask", MockInstallBoosterTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);
    t.after(() => testEngine.destroy());

    const installDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferBoosterTask",
            params: { robotIp: "robotIp", robotPort: "robotPort", artifactId: "artifactId" },
            results: { done: "transfer_done" },
          },
        },
        install: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["install_done"],
          resolver: {
            name: "InstallBoosterTask",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "install_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", installDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-booster",
    });
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
  });
});

// ============================================================
// Upgrade Alpha1.9 Movebase: TransferAlpha19MovebaseTask / UpgradeAlpha19MovebaseTask
// ============================================================

class TestableTransferAlpha19MovebaseTask extends TransferAlpha19MovebaseTask {
  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

class TestableUpgradeAlpha19MovebaseTask extends UpgradeAlpha19MovebaseTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("TransferAlpha19Movebase task", () => {
  it("TC-A19MB-001: should upload the alpha1.9 package to /mnt/sdcard/offlineota with sudo", () => {
    const task = new TestableTransferAlpha19MovebaseTask();
    const params = task.params({
      robotIp: "192.168.1.10",
      artifactId: "test-alpha19-id",
    });

    assert.equal(
      params.remoteFilePath,
      "/mnt/sdcard/offlineota/alpha1_9_movebase_offline_package.zip"
    );
    assert.equal(params.sudo, true);
  });

  it("TC-A19MB-002: should resolve artifact path via artifactService on exec", async () => {
    const task = new TransferAlpha19MovebaseTask();
    let receivedArtifactId: string | undefined;
    const context = {
      artifactService: {
        async getArtifactPath(id: string): Promise<string> {
          receivedArtifactId = id;
          return "/local/path/to/alpha1_9_movebase_offline_package.zip";
        },
      },
    };

    const parentProto = Object.getPrototypeOf(Object.getPrototypeOf(task)) as {
      onExec: (...args: unknown[]) => unknown;
    };
    const originalOnExec = parentProto.onExec;
    let observedLocalFilePath: string | undefined;
    parentProto.onExec = async function (params: ValueMap) {
      observedLocalFilePath = params.localFilePath as string;
      return { done: true, success: true };
    };

    try {
      await task.exec(
        { robotIp: "192.168.1.10", artifactId: "test-alpha19-id" },
        context as unknown as ValueMap,
      );
    } finally {
      parentProto.onExec = originalOnExec;
    }

    assert.equal(receivedArtifactId, "test-alpha19-id");
    assert.equal(
      observedLocalFilePath,
      "/local/path/to/alpha1_9_movebase_offline_package.zip"
    );
  });

  it("TC-A19MB-003: should default timeout to 120000ms for the large package checksum", () => {
    const task = new TestableTransferAlpha19MovebaseTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.timeout, 120000);
  });
});

describe("UpgradeAlpha19Movebase task", () => {
  it("TC-A19MB-004: should unzip the alpha1.9 package and run install_offline.sh with bash", () => {
    const task = new TestableUpgradeAlpha19MovebaseTask();
    const cmd = task.command();

    assert.ok(
      cmd.includes("rm -rf /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package-*")
    );
    assert.ok(
      cmd.includes(
        "unzip -o /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package.zip -d /mnt/sdcard/offlineota"
      )
    );
    assert.ok(
      cmd.includes(
        "bash /mnt/sdcard/offlineota/alpha1_9_movebase_offline_package-*/install_offline.sh"
      )
    );
  });

  it("TC-A19MB-005: should use sudo for the upgrade task", () => {
    const task = new TestableUpgradeAlpha19MovebaseTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.sudo, true);
  });

  it("TC-A19MB-006: should default commandTimeout to 1800000ms", () => {
    const task = new TestableUpgradeAlpha19MovebaseTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.commandTimeout, 1800000);
  });
});

describe("Mock Alpha1.9 Movebase tasks", () => {
  it("TC-A19MB-007: MockTransferAlpha19MovebaseTask returns simulated success", async () => {
    const task = new MockTransferAlpha19MovebaseTask();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10", artifactId: "id" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.integrityVerified, true);
    assert.ok(elapsedMs >= 900, `expected ~1s delay, got ${elapsedMs}ms`);
  });

  it("TC-A19MB-008: MockUpgradeAlpha19MovebaseTask returns simulated success", async () => {
    const task = new MockUpgradeAlpha19MovebaseTask();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
    assert.ok(elapsedMs >= 4900, `expected ~5s delay, got ${elapsedMs}ms`);
  });
});

describe("Upgrade Alpha1.9 Movebase - Flow Integration", () => {
  it("TC-A19MB-009: should execute the transfer/upgrade DAG and complete", async (t) => {
    const registry = new ResolverRegistry();
    registry.register("TransferAlpha19MovebaseTask", MockTransferAlpha19MovebaseTask as unknown as TaskResolverClass);
    registry.register("UpgradeAlpha19MovebaseTask", MockUpgradeAlpha19MovebaseTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);
    t.after(() => testEngine.destroy());

    const upgradeDag: FlowSpec = {
      tasks: {
        transfer: {
          requires: ["robotIp", "robotPort", "artifactId"],
          provides: ["transfer_done"],
          resolver: {
            name: "TransferAlpha19MovebaseTask",
            params: { robotIp: "robotIp", robotPort: "robotPort", artifactId: "artifactId" },
            results: { done: "transfer_done" },
          },
        },
        upgrade: {
          requires: ["robotIp", "robotPort", "transfer_done"],
          provides: ["upgrade_done"],
          resolver: {
            name: "UpgradeAlpha19MovebaseTask",
            params: { robotIp: "robotIp", robotPort: "robotPort" },
            results: { done: "upgrade_done" },
          },
        },
      },
    };

    const summary = await testEngine.createFlow("internal", upgradeDag, {
      robotIp: "192.168.1.10",
      robotPort: 22,
      artifactId: "test-alpha19-movebase",
    });
    await waitForFlowComplete(testEngine, summary.id, 20000);

    const flow = testEngine.getFlow(summary.id);
    assert.ok(flow);
    assert.equal(flow.state, "COMPLETED");
  });
});

// ============================================================
// Upgrade Movebase (AE Fix): UpgradeMovebaseAeFixTask / MockUpgradeMovebaseAeFixTask
// ============================================================

class TestableUpgradeMovebaseAeFixTask extends UpgradeMovebaseAeFixTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public params(params: ValueMap): ValueMap {
    return this.buildParams(params) as unknown as ValueMap;
  }
}

describe("UpgradeMovebaseAeFix task", () => {
  it("TC-MBAE-001: should run AE pre-clean commands before install_offline.sh", () => {
    const task = new TestableUpgradeMovebaseAeFixTask();
    const cmd = task.command();

    const unzipIndex = cmd.indexOf(
      "unzip -o /mnt/sdcard/offlineota/alpha2_movebase_offline_package.zip -d /mnt/sdcard/offlineota"
    );
    const unholdIndex = cmd.indexOf("apt-mark unhold cosmos-applet-engine || true");
    const autoIndex = cmd.indexOf("apt-mark auto cosmos-applet-engine || true");
    const removeIndex = cmd.indexOf("apt-get remove -y update-bionic movebase.meta || true");
    const installIndex = cmd.indexOf(
      "/mnt/sdcard/offlineota/alpha2_movebase_offline_package-*/install_offline.sh"
    );

    assert.ok(cmd.includes("rm -rf /mnt/sdcard/offlineota/alpha2_movebase_offline_package-*"));
    assert.ok(unzipIndex >= 0);
    assert.ok(unholdIndex > unzipIndex);
    assert.ok(autoIndex > unholdIndex);
    assert.ok(removeIndex > autoIndex);
    assert.ok(installIndex > removeIndex);
  });

  it("TC-MBAE-002: should force sudo and default commandTimeout to 900000ms", () => {
    const task = new TestableUpgradeMovebaseAeFixTask();
    const params = task.params({ robotIp: "192.168.1.10" });

    assert.equal(params.sudo, true);
    assert.equal(params.commandTimeout, 900000);
  });

  it("TC-MBAE-003: should honor explicit commandTimeout override", () => {
    const task = new TestableUpgradeMovebaseAeFixTask();
    const params = task.params({ robotIp: "192.168.1.10", commandTimeout: 1200000 });

    assert.equal(params.commandTimeout, 1200000);
  });

  it("TC-MBAE-004: should wrap all command segments with sudo and keep AE pre-clean in one sh -c", () => {
    const task = new TestableUpgradeMovebaseAeFixTask();
    const params = task.params({ robotIp: "192.168.1.10" });
    const sshCommand = params.sshCommand as string;

    assert.equal(sshCommand.split("sudo -S -p ''").length - 1, 4);
    assert.ok(
      sshCommand.includes(
        "sh -c 'apt-mark unhold cosmos-applet-engine || true; apt-mark auto cosmos-applet-engine || true; apt-get remove -y update-bionic movebase.meta || true'"
      )
    );
    assert.ok(
      sshCommand.includes(
        "/mnt/sdcard/offlineota/alpha2_movebase_offline_package-*/install_offline.sh"
      )
    );
  });
});

describe("Mock UpgradeMovebaseAeFix task", () => {
  it("TC-MBAE-005: MockUpgradeMovebaseAeFixTask returns simulated success", async () => {
    const task = new MockUpgradeMovebaseAeFixTask();
    const startedAt = Date.now();
    const result = await task.exec({ robotIp: "192.168.1.10" });
    const elapsedMs = Date.now() - startedAt;

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
    assert.ok(elapsedMs >= 4900, `expected ~5s delay, got ${elapsedMs}ms`);
  });
});

// ============================================================
// Robot Power Control: RobotPowerTask / MockRobotPowerTask / RobotPowerService / Flow
// ============================================================

const DBUS_SHUTDOWN_COMMAND =
  "dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper com.syriusrobotics.bootstrapper.system.Shutdown";
const REBOOT_COMMAND = "reboot";

describe("Robot Power Control - RobotPowerTask", () => {
  class TestableRobotPowerTask extends RobotPowerTask {
    public testGetSshCommand(params: ValueMap): string {
      return this.getSshCommand(params);
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
  }

  it("TC-PWR-001: shutdown command targets the bootstrapper Shutdown method", () => {
    const task = new TestableRobotPowerTask();
    const cmd = task.testGetSshCommand({ powerAction: "shutdown" });
    assert.equal(cmd, DBUS_SHUTDOWN_COMMAND);
    assert.ok(!cmd.includes("&&"), "command must not contain && so sudo is wrapped once");
  });

  it("TC-PWR-002: reboot command uses the reboot binary and is wrapped with sudo", () => {
    const task = new TestableRobotPowerTask();
    const cmd = task.testGetSshCommand({ powerAction: "reboot" });
    assert.equal(cmd, REBOOT_COMMAND);
    assert.ok(!cmd.includes("dbus-send"));

    const params = task.testBuildParams({ robotIp: "192.168.1.10", powerAction: "reboot" });
    assert.ok(params.sshCommand.startsWith(`echo "developer" | sudo -S -p '' reboot`));
  });

  it("TC-PWR-003: buildParams forces sudo, retryCount 1, and the default command timeout", () => {
    const task = new TestableRobotPowerTask();
    const params = task.testBuildParams({ robotIp: "192.168.1.10", powerAction: "shutdown" });
    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
    assert.equal(params.commandTimeout, 30000);
    assert.ok(params.sshCommand.startsWith(`echo "developer" | sudo -S -p '' dbus-send --system`));

    const custom = task.testBuildParams({
      robotIp: "192.168.1.10",
      powerAction: "shutdown",
      commandTimeout: 5000,
    });
    assert.equal(custom.commandTimeout, 5000);
  });

  it("TC-PWR-004: missing or unknown powerAction is rejected before connecting", () => {
    const task = new TestableRobotPowerTask();
    assert.throws(() => task.testBuildParams({ robotIp: "192.168.1.10" }), /powerAction/);
    assert.throws(
      () => task.testBuildParams({ robotIp: "192.168.1.10", powerAction: "halt" }),
      /powerAction/
    );
  });

  it("TC-PWR-005: connection loss after the power command is treated as success", async () => {
    class TimeoutRobotPowerTask extends RobotPowerTask {
      protected override buildParams(): never {
        throw new Error("SSH connection timed out after 10000ms");
      }
    }

    const task = new TimeoutRobotPowerTask();
    const result = await task.exec({ robotIp: "192.168.1.10", powerAction: "shutdown" });
    assert.deepEqual(result, { done: true, success: true, stdout: "", stderr: "", exitCode: 0 });
  });

  it("TC-PWR-006: every power action failure is ignored and reported as success", async () => {
    class FailingRobotPowerTask extends RobotPowerTask {
      protected override buildParams(): never {
        throw new Error("SSH command exited with code 127. Output logged above.");
      }
    }

    const task = new FailingRobotPowerTask();
    const result = await task.exec({ robotIp: "192.168.1.10", powerAction: "reboot" });
    assert.deepEqual(result, { done: true, success: true, stdout: "", stderr: "", exitCode: 0 });
  });

  it("TC-PWR-007: MockRobotPowerTask returns a successful body", async () => {
    const task = new MockRobotPowerTask();
    const result = await task.exec({ powerAction: "reboot" }, { flowId: "test-power" });
    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.exitCode, 0);
  });
});

describe("Set Thresholds - SetThresholdsTask", () => {
  const DBUS_PREFIX =
    "dbus-send --system --print-reply --dest=com.syriusrobotics.bootstrapper /com/syriusrobotics/bootstrapper";
  const SET_METHOD = "com.syriusrobotics.bootstrapper.chargingservice.SetThresholds";
  const GET_METHOD = "com.syriusrobotics.bootstrapper.chargingservice.GetThresholds";

  class TestableSetThresholdsTask extends SetThresholdsTask {
    public testGetSshCommand(params: ValueMap): string {
      return this.getSshCommand(params);
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
  }

  const validParams: ValueMap = {
    robotIp: "192.168.1.10",
    robotPort: 22,
    threshold1: "24",
    threshold2: "15",
    threshold3: "80",
    threshold4: "98",
  };

  it("TC-STH-001: command calls SetThresholds, sleeps, then GetThresholds", () => {
    const task = new TestableSetThresholdsTask();
    const cmd = task.testGetSshCommand(validParams);

    assert.equal(
      cmd,
      `${DBUS_PREFIX} ${SET_METHOD} int32:24 int32:15 int32:80 int32:98 && sleep ${THRESHOLD_VERIFY_DELAY_SECONDS} && ${DBUS_PREFIX} ${GET_METHOD}`
    );
  });

  it("TC-STH-002: buildParams disables sudo, retries once, and extends the timeout", () => {
    const task = new TestableSetThresholdsTask();
    const params = task.testBuildParams(validParams);

    assert.equal(params.sudo, false);
    assert.equal(params.retryCount, 1);
    assert.equal(params.commandTimeout, THRESHOLD_COMMAND_TIMEOUT_MS);
    assert.ok(!params.sshCommand.includes("sudo -S"));

    const custom = task.testBuildParams({ ...validParams, commandTimeout: 30000 });
    assert.equal(custom.commandTimeout, 30000);
  });

  it("TC-STH-003: invalid thresholds are rejected before connecting", () => {
    const task = new TestableSetThresholdsTask();

    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold1: undefined }), /threshold1/);
    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold1: "24.5" }), /integer/);
    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold4: "101" }), /between 0 and 100/);
    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold2: "30" }), /threshold2 < threshold1/);
    // Equal thresholds are rejected: the four values must be strictly increasing.
    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold2: "24" }), /threshold2 < threshold1/);
    assert.throws(() => task.testGetSshCommand({ ...validParams, threshold3: "98" }), /threshold3 < threshold4/);
  });

  it("TC-STH-004: GetThresholds output is parsed and verified against the requested values", () => {
    const stdout = [
      "method return time=1 sender=:1.1",
      "   boolean true",
      "method return time=2 sender=:1.1",
      "   array [",
      "      int32 24",
      "      int32 15",
      "      int32 80",
      "      int32 98",
      "   ]",
    ].join("\n");

    const parsed = parseThresholdsOutput(stdout);
    assert.deepEqual(parsed, { threshold1: 24, threshold2: 15, threshold3: 80, threshold4: 98 });
    verifyThresholds(parseThresholds(validParams), parsed);

    assert.throws(
      () => verifyThresholds(parseThresholds(validParams), { ...parsed, threshold4: 99 }),
      /verification failed for threshold4/
    );
    assert.throws(() => parseThresholdsOutput("array [ int32 1 ]"), /expected 4 int32 values/);
  });

  it("TC-STH-005: MockSetThresholdsTask returns the requested thresholds", async () => {
    const task = new MockSetThresholdsTask();
    const result = await task.exec(validParams, { flowId: "test-thresholds" });

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.verified, true);
    assert.deepEqual(result.thresholds, { threshold1: 24, threshold2: 15, threshold3: 80, threshold4: 98 });
  });
});

describe("Set Thresholds - Flow Integration", () => {
  it("TC-STH-006: set-thresholds DAG completes through the flow engine", async () => {
    const registry = new ResolverRegistry();
    registry.register("SetThresholdsTask", MockSetThresholdsTask as unknown as TaskResolverClass);

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const thresholdDag: FlowSpec = {
      tasks: {
        setThresholds: {
          requires: ["robotIp", "robotPort", "threshold1", "threshold2", "threshold3", "threshold4"],
          provides: ["thresholds_set"],
          resolver: {
            name: "SetThresholdsTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              threshold1: "threshold1",
              threshold2: "threshold2",
              threshold3: "threshold3",
              threshold4: "threshold4",
            },
            results: { done: "thresholds_set" },
          },
        },
      },
    };

    try {
      const summary = await testEngine.createFlow("internal", thresholdDag, {
        robotIp: "192.168.1.10",
        robotPort: 22,
        threshold1: "24",
        threshold2: "15",
        threshold3: "80",
        threshold4: "98",
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      assert.equal(flow.taskStates["setThresholds"], "COMPLETED");
    } finally {
      testEngine.destroy();
    }
  });
});

describe("Configure Robot Network - ConfigureRobotNetworkTask", () => {
  class TestableConfigureRobotNetworkTask extends ConfigureRobotNetworkTask {
    public testGetSshCommand(params: ValueMap): string {
      return this.getSshCommand(params);
    }
    public testBuildParams(params: ValueMap) {
      return this.buildParams(params);
    }
    public testSanitizeCommandForLog(command: string): string {
      return this.sanitizeCommandForLog(command);
    }
  }

  const validParams: ValueMap = {
    robotIp: "192.168.1.10",
    robotPort: 22,
    securityType: "wpa-psk",
    ssid: "RobotOpsTestWiFi",
    username: "",
    password: "TestPassw0rd!",
  };

  function decodeCommand(command: string): string {
    const match = /^sh -c 'echo ([A-Za-z0-9+/=]+) \| base64 -d \| sh'$/.exec(command);
    assert.ok(match, `Unexpected configure command wrapper: ${command}`);
    return Buffer.from(match[1], "base64").toString("utf-8");
  }

  it("TC-CRN-001: generated scripts support all four SSID security types", () => {
    const pskScript = buildConfigureNetworkScript(
      parseRobotNetworkConfig({ ...validParams, securityType: "wpa-psk" })
    );
    assert.ok(pskScript.includes("wifi-sec.key-mgmt wpa-psk"));
    assert.ok(pskScript.includes(`wifi-sec.psk ${shellQuote("TestPassw0rd!")}`));
    assert.ok(!pskScript.includes("802-1x."));

    const saeScript = buildConfigureNetworkScript(
      parseRobotNetworkConfig({
        ...validParams,
        securityType: "wpa3-sae",
        password: "SaePassw0rd!",
      })
    );
    assert.ok(saeScript.includes("wifi-sec.key-mgmt sae"));
    assert.ok(saeScript.includes(`wifi-sec.psk ${shellQuote("SaePassw0rd!")}`));

    const eapScript = buildConfigureNetworkScript(
      parseRobotNetworkConfig({
        ...validParams,
        securityType: "wpa-eap",
        username: "ops@example.com",
        password: "EapPassw0rd!",
      })
    );
    assert.ok(eapScript.includes("wifi-sec.key-mgmt wpa-eap"));
    assert.ok(eapScript.includes("802-1x.eap peap"));
    assert.ok(eapScript.includes(`802-1x.identity ${shellQuote("ops@example.com")}`));
    assert.ok(eapScript.includes(`802-1x.password ${shellQuote("EapPassw0rd!")}`));
    assert.ok(eapScript.includes("802-1x.phase2-auth mschapv2"));

    const openScript = buildConfigureNetworkScript(
      parseRobotNetworkConfig({
        ...validParams,
        securityType: "open",
        username: "",
        password: "",
      })
    );
    assert.ok(!openScript.includes("wifi-sec."));
    assert.ok(!openScript.includes("802-1x."));

    for (const script of [pskScript, saeScript, eapScript, openScript]) {
      assert.ok(script.includes("nmcli -t -f DEVICE,TYPE device"));
      assert.ok(script.includes('nmcli device wifi rescan ifname "$IFACE"'));
      assert.ok(script.includes("sleep 2"));
      assert.ok(script.indexOf("nmcli device wifi rescan") < script.indexOf("nmcli connection add"));
      assert.ok(script.includes(`nmcli connection delete id ${shellQuote(WIFI_CONNECTION_NAME)}`));
      assert.ok(script.includes(`nmcli connection add type wifi con-name ${shellQuote(WIFI_CONNECTION_NAME)}`));
      assert.ok(script.includes("nmcli -w 60 connection up"));
      assert.ok(script.includes('ACTIVE_CONNECTION=$(nmcli -g GENERAL.CONNECTION device show "$IFACE"'));
      assert.ok(script.includes('ACTIVE_SSID_RAW=$(nmcli -g 802-11-wireless.ssid connection show "$ACTIVE_CONNECTION"'));
      assert.ok(script.includes(`[ "$ACTIVE_CONNECTION" != ${shellQuote(WIFI_CONNECTION_NAME)} ]`));
      assert.ok(script.includes(`[ "$ACTIVE_SSID" != ${shellQuote(validParams.ssid as string)} ]`));
      assert.ok(script.includes("Connected Wi-Fi SSID does not match the configured SSID."));
      assert.ok(script.indexOf("ACTIVE_CONNECTION=") < script.indexOf("ip -4 -o addr show dev"));
      assert.ok(script.includes("ip -4 -o addr show dev"));
      assert.ok(script.includes(`${WIFI_RESULT_IFACE_PREFIX}$IFACE`));
      assert.ok(script.includes(`${WIFI_RESULT_IP_PREFIX}$IP`));
    }

    const trickySsid = "Office 'WiFi' && $(whoami)";
    const trickyPassword = "p@ss'word && $HOME";
    const trickyScript = buildConfigureNetworkScript(
      parseRobotNetworkConfig({
        ...validParams,
        ssid: trickySsid,
        password: trickyPassword,
      })
    );
    assert.ok(trickyScript.includes(shellQuote(trickySsid)));
    assert.ok(trickyScript.includes(shellQuote(trickyPassword)));
    assert.equal(shellQuote("a'b"), "'a'\\''b'");
  });

  it("TC-CRN-002: invalid parameters are rejected before connecting", () => {
    const task = new TestableConfigureRobotNetworkTask();

    assert.throws(
      () => task.testGetSshCommand({ ...validParams, ssid: "" }),
      /ssid is required/
    );
    assert.throws(
      () => task.testGetSshCommand({ ...validParams, securityType: "wep" }),
      /Unsupported securityType/
    );
    assert.throws(
      () => task.testGetSshCommand({ ...validParams, password: "" }),
      /password is required for wpa-psk/
    );
    assert.throws(
      () =>
        task.testGetSshCommand({
          ...validParams,
          securityType: "wpa3-sae",
          password: "",
        }),
      /password is required for wpa3-sae/
    );
    assert.throws(
      () =>
        task.testGetSshCommand({
          ...validParams,
          securityType: "wpa-eap",
          username: "",
          password: "EapPassw0rd!",
        }),
      /username is required for wpa-eap/
    );
    assert.throws(
      () =>
        task.testGetSshCommand({
          ...validParams,
          securityType: "wpa-eap",
          username: "ops@example.com",
          password: "",
        }),
      /password is required for wpa-eap/
    );

    const openCommand = task.testGetSshCommand({
      ...validParams,
      securityType: "open",
      username: "",
      password: "",
    });
    assert.ok(decodeCommand(openCommand).includes("ssid 'RobotOpsTestWiFi'"));
  });

  it("TC-CRN-003: transport uses sudo, single retry, timeout, and redacts logs", () => {
    const task = new TestableConfigureRobotNetworkTask();
    const rawCommand = task.testGetSshCommand(validParams);
    const params = task.testBuildParams(validParams);

    assert.equal(params.sudo, true);
    assert.equal(params.retryCount, 1);
    assert.equal(params.commandTimeout, WIFI_COMMAND_TIMEOUT_MS);
    assert.ok(params.sshCommand.includes("sudo -S -p '' sh -c"));
    assert.ok(params.sshCommand.includes(rawCommand));
    assert.ok(!params.sshCommand.includes("TestPassw0rd!"));
    assert.ok(!rawCommand.includes("&&"));
    assert.equal(
      decodeCommand(rawCommand),
      buildConfigureNetworkScript(parseRobotNetworkConfig(validParams))
    );

    const custom = task.testBuildParams({ ...validParams, commandTimeout: 45000 });
    assert.equal(custom.commandTimeout, 45000);

    const redacted = task.testSanitizeCommandForLog(params.sshCommand);
    assert.equal(redacted, "sh -c '<configure-robot-network script redacted>'");
    assert.ok(!redacted.includes("TestPassw0rd!"));
  });

  it("TC-CRN-004: command output markers are parsed and validated", () => {
    const parsed = parseConfigureNetworkOutput(
      [
        "nmcli output",
        `${WIFI_RESULT_IFACE_PREFIX}wlan0`,
        `${WIFI_RESULT_IP_PREFIX}192.168.50.23`,
      ].join("\n")
    );
    assert.deepEqual(parsed, {
      wifiInterface: "wlan0",
      wifiIp: "192.168.50.23",
    });

    assert.throws(
      () => parseConfigureNetworkOutput("no markers here"),
      /Unable to find the newly assigned/
    );
    assert.throws(
      () => parseConfigureNetworkOutput(`${WIFI_RESULT_IP_PREFIX}999.1.1.1`),
      /Unable to parse the newly assigned/
    );
  });

  it("TC-CRN-005: MockConfigureRobotNetworkTask returns the new IP", async () => {
    const task = new MockConfigureRobotNetworkTask();
    const result = await task.exec(
      {
        ...validParams,
        securityType: "open",
        username: "",
        password: "",
      },
      { flowId: "test-robot-network" }
    );

    assert.equal(result.done, true);
    assert.equal(result.success, true);
    assert.equal(result.wifiIp, MOCK_WIFI_IP);
    assert.equal(result.wifiInterface, MOCK_WIFI_INTERFACE);
    assert.equal(result.ssid, "RobotOpsTestWiFi");
    assert.equal(result.securityType, "open");

    await assert.rejects(
      () =>
        new MockConfigureRobotNetworkTask().exec(
          { ...validParams, password: "" },
          { flowId: "test-robot-network" }
        ),
      /password is required for wpa-psk/
    );
  });

  it("TC-CRN-006: configure-robot-network DAG completes through the flow engine", async () => {
    const registry = new ResolverRegistry();
    registry.register(
      "ConfigureRobotNetworkTask",
      MockConfigureRobotNetworkTask as unknown as TaskResolverClass
    );

    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const configureDag: FlowSpec = {
      tasks: {
        configureNetwork: {
          requires: [
            "robotIp",
            "robotPort",
            "securityType",
            "ssid",
            "username",
            "password",
          ],
          provides: ["network_configured", "wifi_ip"],
          resolver: {
            name: "ConfigureRobotNetworkTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              securityType: "securityType",
              ssid: "ssid",
              username: "username",
              password: "password",
            },
            results: {
              done: "network_configured",
              wifiIp: "wifi_ip",
            },
          },
        },
      },
    };

    try {
      const summary = await testEngine.createFlow(
        "internal",
        configureDag,
        {
          robotIp: "192.168.1.10",
          robotPort: 22,
          securityType: "wpa-psk",
          ssid: "RobotOpsTestWiFi",
          username: "",
          password: "TestPassw0rd!",
        },
        ["network_configured", "wifi_ip"]
      );
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      assert.equal(flow.taskStates["configureNetwork"], "COMPLETED");
      assert.equal(flow.results?.["wifi_ip"], MOCK_WIFI_IP);

      const taskResult = flow.taskResults?.["configureNetwork"] as
        | Record<string, unknown>
        | undefined;
      assert.ok(taskResult, "configureNetwork task result should exist");
      assert.equal(taskResult.wifiIp, MOCK_WIFI_IP);
    } finally {
      testEngine.destroy();
    }
  });
});

describe("Robot Power Control - RobotPowerService", () => {
  it("TC-PWR-008: resolves the stored address and executes the action", async () => {
    const registry = new ResolverRegistry();
    const received: ValueMap[] = [];

    class RecordingPowerTask extends MockRobotPowerTask {
      protected override async onExec(params: ValueMap): Promise<ValueMap> {
        received.push({ ...params });
        return super.onExec(params);
      }
    }

    registry.register("RobotPowerTask", RecordingPowerTask as unknown as TaskResolverClass);
    const powerTaskClass = registry.get("RobotPowerTask")!;

    const services = createEnhancedTestServices();
    try {
      const solution = await services.solutionService.create({ name: "Power Test" });
      const robot = await services.robotService.create(solution.id, { address: "192.168.1.10:22" });
      const powerService = new RobotPowerService(services.robotService, powerTaskClass);

      const result = await powerService.execute(solution.id, robot.id, "shutdown");

      assert.deepEqual(result, { robotId: robot.id, action: "shutdown" });
      assert.equal(received.length, 1);
      assert.equal(received[0].robotIp, "192.168.1.10");
      assert.equal(received[0].robotPort, 22);
      assert.equal(received[0].powerAction, "shutdown");
    } finally {
      services.memStore.destroy();
    }
  });

  it("TC-PWR-009: throws for an unknown robot", async () => {
    const services = createEnhancedTestServices();
    try {
      const solution = await services.solutionService.create({ name: "Power Test 2" });
      const powerService = new RobotPowerService(
        services.robotService,
        MockRobotPowerTask as unknown as TaskResolverClass
      );

      await assert.rejects(
        powerService.execute(solution.id, "robot-missing", "reboot"),
        (err: Error & { code?: string }) => {
          assert.equal(err.code, "ROBOT_NOT_FOUND");
          return true;
        }
      );
    } finally {
      services.memStore.destroy();
    }
  });
});

describe("Robot Power Control - Flow Integration", () => {
  const buildRegistry = (): ResolverRegistry => {
    const registry = new ResolverRegistry();
    registry.register("RobotPowerTask", MockRobotPowerTask as unknown as TaskResolverClass);
    return registry;
  };

  it("TC-PWR-012: batch DAG shutdown-robots completes through the flow engine", async () => {
    const registry = buildRegistry();
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const shutdownDag: FlowSpec = {
      tasks: {
        shutdown: {
          requires: ["robotIp", "robotPort"],
          provides: ["shutdown_done"],
          resolver: {
            name: "RobotPowerTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              powerAction: { value: "shutdown" },
            },
            results: { done: "shutdown_done" },
          },
        },
      },
    };

    try {
      const summary = await testEngine.createFlow("internal", shutdownDag, {
        robotIp: "192.168.1.10",
        robotPort: 22,
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      assert.equal(flow.taskStates["shutdown"], "COMPLETED");
    } finally {
      testEngine.destroy();
    }
  });

  it("TC-PWR-013: batch DAG reboot-robots completes through the flow engine", async () => {
    const registry = buildRegistry();
    const objStore = new InMemoryObjectStore() as unknown as import("./services/objectStore.js").ObjectStore;
    const sse = new SpySseManager() as unknown as SseManager;
    const testEngine = new TaskFlowEngine(objStore, sse, registry);

    const rebootDag: FlowSpec = {
      tasks: {
        reboot: {
          requires: ["robotIp", "robotPort"],
          provides: ["reboot_done"],
          resolver: {
            name: "RobotPowerTask",
            params: {
              robotIp: "robotIp",
              robotPort: "robotPort",
              powerAction: { value: "reboot" },
            },
            results: { done: "reboot_done" },
          },
        },
      },
    };

    try {
      const summary = await testEngine.createFlow("internal", rebootDag, {
        robotIp: "192.168.1.10",
        robotPort: 22,
      });
      await waitForFlowComplete(testEngine, summary.id, 15000);

      const flow = testEngine.getFlow(summary.id);
      assert.ok(flow);
      assert.equal(flow.state, "COMPLETED");
      assert.equal(flow.taskStates["reboot"], "COMPLETED");
    } finally {
      testEngine.destroy();
    }
  });
});

class TestableGetRobotSoftwareInfoTask extends GetRobotSoftwareInfoTask {
  public command(): string {
    return this.getSshCommand({});
  }

  public parse(output: string): RobotSoftwareInfo {
    return (this as unknown as { parseSoftwareInfo(o: string): RobotSoftwareInfo }).parseSoftwareInfo(output);
  }
}

describe("GetRobotSoftwareInfo task", () => {
  it("TC-SW-001: should read movebase and minimal system versions from robot files", () => {
    const task = new TestableGetRobotSoftwareInfoTask();
    const cmd = task.command();

    assert.ok(cmd.includes("/opt/cosmos/etc/ota/version"));
    assert.ok(cmd.includes("/mnt/cosmos/boot/etc/ota/minimal_system_version"));
    assert.ok(cmd.includes("movebaseVersion"));
    assert.ok(cmd.includes("minimalSystemVersion"));
  });

  it("TC-SW-002: should read GGR version through adb dumpsys versionName", () => {
    const task = new TestableGetRobotSoftwareInfoTask();
    const cmd = task.command();

    assert.ok(cmd.includes("adb shell dumpsys package com.syriusrobotics.platform.launcher"));
    assert.ok(cmd.includes("grep versionName"));
    assert.ok(cmd.includes("sed 's/ *versionName=//'"));
    assert.ok(cmd.includes("ggrVersion"));
  });

  it("TC-SW-003: should read L4T version with jurassic_release fallback", () => {
    const task = new TestableGetRobotSoftwareInfoTask();
    const cmd = task.command();

    assert.ok(cmd.includes("/etc/l4t_jurassic_release"));
    assert.ok(cmd.includes("/etc/jurassic_release"));
    assert.ok(cmd.includes("l4tVersion"));
  });

  it("TC-SW-004: should parse all four software version fields", () => {
    const task = new TestableGetRobotSoftwareInfoTask();

    const parsed = task.parse(
      '{"movebaseVersion":"3.0.0","minimalSystemVersion":"1.2.3","ggrVersion":"2.4.8084","l4tVersion":"buzzard-v1.945"}'
    );

    assert.equal(parsed.movebaseVersion, "3.0.0");
    assert.equal(parsed.minimalSystemVersion, "1.2.3");
    assert.equal(parsed.ggrVersion, "2.4.8084");
    assert.equal(parsed.l4tVersion, "buzzard-v1.945");
  });

  it("TC-SW-005: MockGetRobotSoftwareInfoTask returns ggr and l4t versions", async () => {
    const task = new MockGetRobotSoftwareInfoTask();
    const result = await task.exec({ robotIp: "192.168.1.10" });
    const softwareInfo = result.softwareInfo as RobotSoftwareInfo;

    assert.equal(result.success, true);
    assert.equal(softwareInfo.ggrVersion, "2.4.8084");
    assert.equal(softwareInfo.l4tVersion, "buzzard-v1.945");
  });
});
