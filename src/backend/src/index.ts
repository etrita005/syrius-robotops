import { Hono, type Context, type MiddlewareHandler } from "hono";
import { serve } from "@hono/node-server";
import { ObjectStore } from "./services/objectStore.js";
import { ChecksumService } from "./services/checksumService.js";
import { ArtifactService } from "./services/artifactService.js";
import { SolutionService } from "./services/solutionService.js";
import { RobotService } from "./services/robotService.js";
import { RobotPowerService } from "./services/robotPowerService.js";
import { createObjectStoreRoutes } from "./routes/objectStoreRoutes.js";
import { createArtifactRoutes } from "./routes/artifactRoutes.js";
import { createSolutionRoutes } from "./routes/solutionRoutes.js";
import { createRobotRoutes } from "./routes/robotRoutes.js";
import { createRobotVisualizationRoutes, isVisualizationSessionPath } from "./routes/robotVisualizationRoutes.js";
import { RobotVisualizationService } from "./services/robotVisualizationService.js";
import { MappingService } from "./services/mapping/service.js";
import { MockDevice } from "./services/mapping/mock.js";
import { SshDevice, toolsBundle } from "./services/mapping/ssh.js";
import { mappingRoutes } from "./routes/mappingRoutes.js";
import { NavigationService } from "./services/navigation/service.js";
import { createNavigationRoutes } from "./routes/navigationRoutes.js";
import { SshTunnelManager, type TunnelManager } from "./services/sshTunnelManager.js";
import { MockSshTunnelManager } from "./services/mockSshTunnelManager.js";
import { createMemStoreRoutes } from "./routes/memStoreRoutes.js";
import { createTaskFlowRoutes } from "./routes/taskFlowRoutes.js";
import { createSseRoutes } from "./routes/sseRoutes.js";
import { createSystemLogRoutes } from "./routes/systemLogRoutes.js";
import { AppError } from "./errors/appErrors.js";
import * as store from "./objectStore/store.js";
import { TaskFlowEngine, ResolverRegistry, SseManager } from "./services/taskFlowEngine/index.js";
import type { TaskResolverClass } from "flowed";
import {
  SshCommandTask, MockSshCommandTask,
  GetRobotBasicInfoTask, MockGetRobotBasicInfoTask,
  GetBlackboxDeviceInfoTask, MockGetBlackboxDeviceInfoTask,
  GetRobotSoftwareInfoTask, MockGetRobotSoftwareInfoTask,
  UpdateRobotBasicInfoTask, MockUpdateRobotBasicInfoTask,
  UpdateRobotSoftwareInfoTask, MockUpdateRobotSoftwareInfoTask,
  SshFileTransferTask, MockSshFileTransferTask,
  UpgradeMovebaseTask, MockUpgradeMovebaseTask,
  UpgradeMovebaseAeFixTask, MockUpgradeMovebaseAeFixTask,
  TransferAlpha19MovebaseTask, MockTransferAlpha19MovebaseTask,
  UpgradeAlpha19MovebaseTask, MockUpgradeAlpha19MovebaseTask,
  TransferMovebaseTask, MockTransferMovebaseTask,
  DeleteMovebaseTask, MockDeleteMovebaseTask,
  RebootRobotTask, MockRebootRobotTask,
  MatchFileContentTask, MockMatchFileContentTask,
  MatchMovebaseVersionTask, MockMatchMovebaseVersionTask,
  TransferBUPTask, MockTransferBUPTask,
  TransferBUPScriptTask, MockTransferBUPScriptTask,
  UpgradeBUPTask, MockUpgradeBUPTask,
  MatchBUPVersionTask, MockMatchBUPVersionTask,
  DeleteBUPTask, MockDeleteBUPTask,
  MovebaseDiskCleanupTask, MockMovebaseDiskCleanupTask,
  TransferAlpha2MapTask, MockTransferAlpha2MapTask,
  ApplyAlpha2MapTask, MockApplyAlpha2MapTask,
  DeleteAlpha2MapTask, MockDeleteAlpha2MapTask,
  TransferAlgorithmConfigTask, MockTransferAlgorithmConfigTask,
  UpdateAlgorithmConfigTask, MockUpdateAlgorithmConfigTask,
  DeleteAlgorithmConfigTask, MockDeleteAlgorithmConfigTask,
  TransferVrsConfigTask, MockTransferVrsConfigTask,
  UpdateVrsConfigTask, MockUpdateVrsConfigTask,
  RestartVrsServiceTask, MockRestartVrsServiceTask,
  DeleteVrsConfigTask, MockDeleteVrsConfigTask,
  TransferFlagfileConfigTask, MockTransferFlagfileConfigTask,
  UpdateFlagfileConfigTask, MockUpdateFlagfileConfigTask,
  DeleteFlagfileConfigTask, MockDeleteFlagfileConfigTask,
  SleepTask, MockSleepTask,
  WaitSshConnectedTask, MockWaitSshConnectedTask,
  WaitSshDisconnectedTask, MockWaitSshDisconnectedTask,
  WaitSshReconnectTask, MockWaitSshReconnectTask,
  TransferIotGatewayConfigTask, MockTransferIotGatewayConfigTask,
  UpdateIotGatewayConfigTask, MockUpdateIotGatewayConfigTask,
  SshFileDownloadTask, MockSshFileDownloadTask,
  BackupCalibrationResultTask, MockBackupCalibrationResultTask,
  DataCollectionTask, MockDataCollectionTask,
  RobotLogDownloadTask, MockRobotLogDownloadTask,
  DeleteRobotLogTask, MockDeleteRobotLogTask,
  TransferCalibrationResultTask, MockTransferCalibrationResultTask,
  DeployCalibrationResultTask, MockDeployCalibrationResultTask,
  DeleteCalibrationResultTask, MockDeleteCalibrationResultTask,
  TransferAppletEngineConfigTask, MockTransferAppletEngineConfigTask,
  DeployAppletEngineConfigTask, MockDeployAppletEngineConfigTask,
  DeleteAppletEngineConfigTask, MockDeleteAppletEngineConfigTask,
  TransferGGR3ConfigTask, MockTransferGGR3ConfigTask,
  DeployGGR3ConfigTask, MockDeployGGR3ConfigTask,
  DeleteGGR3ConfigTask, MockDeleteGGR3ConfigTask,
  TransferAppTask, MockTransferAppTask,
  InstallAppTask, CleanupAppTask, MockInstallAppTask, MockCleanupAppTask,
  TransferDebPackageTask, MockTransferDebPackageTask,
  InstallDebPackageTask, MockInstallDebPackageTask,
  CleanupDebPackageTask, MockCleanupDebPackageTask,
  TransferDragonball3Task, MockTransferDragonball3Task,
  InstallDragonball3Task, MockInstallDragonball3Task,
  DeleteDragonball3Task, MockDeleteDragonball3Task,
  TransferBoosterTask, MockTransferBoosterTask,
  InstallBoosterTask, MockInstallBoosterTask,
  SyncTimeTask, MockSyncTimeTask,
  UninstallL4TDownloaderTask, MockUninstallL4TDownloaderTask,
  FixBrokenPackagesTask, MockFixBrokenPackagesTask,
  CollectBlackboxLogTask, MockCollectBlackboxLogTask,
  RobotPowerTask, MockRobotPowerTask,
  SetThresholdsTask, MockSetThresholdsTask,
  ConfigureRobotNetworkTask, MockConfigureRobotNetworkTask,
} from "./tasks/index.js";
import { MemStore } from "./memStore/index.js";
import { SystemLogService } from "./services/systemLogService.js";
import { getVisualizationSshHostVerifier, SSH_USERNAME, SSH_PASSWORD } from "./config.js";
import { configureLogger, createLogger } from "./logger/index.js";
import { loadAppConfig, parseCliArgs, resolveRuntimePaths, isPkgRuntime } from "./runtime/appConfig.js";
import { StaticAssetService } from "./static/staticAssetService.js";
import { createStaticRoutes } from "./static/staticRoutes.js";
import { exec } from "node:child_process";

const startupLog = createLogger("App");

const cors = (): MiddlewareHandler => async (c, next) => {
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Access-Control-Allow-Methods", "GET,HEAD,PUT,POST,DELETE,PATCH");
  if (c.req.method === "OPTIONS") {
    const requested = c.req.header("Access-Control-Request-Headers");
    if (requested) {
      c.header("Access-Control-Allow-Headers", requested.split(/\s*,\s*/).join(","));
      c.header("Vary", "Access-Control-Request-Headers");
    }
    return c.body(null, 204);
  }
  await next();
};

function getNodePeerAddress(c: Context): string | undefined {
  const env = c.env as {
    server?: { incoming?: { socket?: { remoteAddress?: string } } };
    incoming?: { socket?: { remoteAddress?: string } };
  } | undefined;
  const bindings = env?.server ?? env;
  return bindings?.incoming?.socket?.remoteAddress;
}

function openBrowser(url: string): void {
  const platform = process.platform;
  let command: string;
  if (platform === "win32") {
    command = `start "" "${url}"`;
  } else if (platform === "darwin") {
    command = `open "${url}"`;
  } else {
    command = `xdg-open "${url}"`;
  }
  exec(command, (err) => {
    if (err) {
      startupLog.warn({ err: err.message, url }, "Failed to open browser");
    }
  });
}

async function main(): Promise<void> {
  const cliOverrides = parseCliArgs();
  const runtimePaths = resolveRuntimePaths();

  if (cliOverrides.version) {
    process.stdout.write("1.0.0\n");
    process.exit(0);
  }

  const { config, configLoaded } = await loadAppConfig(runtimePaths, cliOverrides);
  configureLogger({ level: config.logs.level, logsDir: config.logs.dir });
  const log = createLogger("App");

  log.info({ configPath: runtimePaths.configPath, configLoaded, dataDir: config.database.path, logsDir: config.logs.dir }, "Configuration loaded");

  const staticAssetService = await StaticAssetService.create(runtimePaths.staticRoot);
  if (staticAssetService.isAvailable()) {
    log.info({ staticRoot: runtimePaths.staticRoot }, "Static assets loaded");
  } else {
    log.warn({ staticRoot: runtimePaths.staticRoot }, "Static assets not found, running in API-only mode");
  }
  if (cliOverrides.healthCheck) {
    if (isPkgRuntime()) {
      if (!staticAssetService.hasAsset("index.html") || !(await staticAssetService.readIndexHtml()).length)
        throw new Error("Missing packaged frontend");
    }
    toolsBundle();
    log.info({ staticRoot: runtimePaths.staticRoot }, "Health check passed");
    process.exit(0);
  }

  store.configure(config.database.path);

  const objectStore = new ObjectStore();
  const checksumService = new ChecksumService();
  const artifactService = new ArtifactService(objectStore, checksumService);
  const solutionService = new SolutionService(objectStore, artifactService);

  const sseManager = new SseManager();
  const resolverRegistry = new ResolverRegistry();

  type TaskRegEntry = {
    name: string;
    real: TaskResolverClass;
    mock?: TaskResolverClass;
  };

  function registerTasks(
    registry: ResolverRegistry,
    mockMode: boolean,
    entries: TaskRegEntry[]
  ): void {
    for (const entry of entries) {
      const cls = mockMode && entry.mock ? entry.mock : entry.real;
      registry.register(entry.name, cls);
    }
  }

  registerTasks(resolverRegistry, config.runtime.mock, [
    { name: "SshCommandTask", real: SshCommandTask, mock: MockSshCommandTask },
    { name: "GetRobotBasicInfoTask", real: GetRobotBasicInfoTask, mock: MockGetRobotBasicInfoTask },
    { name: "GetBlackboxDeviceInfoTask", real: GetBlackboxDeviceInfoTask, mock: MockGetBlackboxDeviceInfoTask },
    { name: "GetRobotSoftwareInfoTask", real: GetRobotSoftwareInfoTask, mock: MockGetRobotSoftwareInfoTask },
    { name: "UpdateRobotBasicInfoTask", real: UpdateRobotBasicInfoTask, mock: MockUpdateRobotBasicInfoTask },
    { name: "UpdateRobotSoftwareInfoTask", real: UpdateRobotSoftwareInfoTask, mock: MockUpdateRobotSoftwareInfoTask },
    { name: "SshFileTransferTask", real: SshFileTransferTask, mock: MockSshFileTransferTask },
    { name: "UpgradeMovebaseTask", real: UpgradeMovebaseTask, mock: MockUpgradeMovebaseTask },
    { name: "UpgradeMovebaseAeFixTask", real: UpgradeMovebaseAeFixTask, mock: MockUpgradeMovebaseAeFixTask },
    { name: "TransferAlpha19MovebaseTask", real: TransferAlpha19MovebaseTask, mock: MockTransferAlpha19MovebaseTask },
    { name: "UpgradeAlpha19MovebaseTask", real: UpgradeAlpha19MovebaseTask, mock: MockUpgradeAlpha19MovebaseTask },
    { name: "TransferMovebaseTask", real: TransferMovebaseTask, mock: MockTransferMovebaseTask },
    { name: "DeleteMovebaseTask", real: DeleteMovebaseTask, mock: MockDeleteMovebaseTask },
    { name: "RebootRobotTask", real: RebootRobotTask, mock: MockRebootRobotTask },
    { name: "MatchFileContentTask", real: MatchFileContentTask, mock: MockMatchFileContentTask },
    { name: "MatchMovebaseVersionTask", real: MatchMovebaseVersionTask, mock: MockMatchMovebaseVersionTask },
    { name: "TransferBUPTask", real: TransferBUPTask, mock: MockTransferBUPTask },
    { name: "TransferBUPScriptTask", real: TransferBUPScriptTask, mock: MockTransferBUPScriptTask },
    { name: "UpgradeBUPTask", real: UpgradeBUPTask, mock: MockUpgradeBUPTask },
    { name: "MatchBUPVersionTask", real: MatchBUPVersionTask, mock: MockMatchBUPVersionTask },
    { name: "DeleteBUPTask", real: DeleteBUPTask, mock: MockDeleteBUPTask },
    { name: "MovebaseDiskCleanupTask", real: MovebaseDiskCleanupTask, mock: MockMovebaseDiskCleanupTask },
    { name: "TransferAlpha2MapTask", real: TransferAlpha2MapTask, mock: MockTransferAlpha2MapTask },
    { name: "ApplyAlpha2MapTask", real: ApplyAlpha2MapTask, mock: MockApplyAlpha2MapTask },
    { name: "DeleteAlpha2MapTask", real: DeleteAlpha2MapTask, mock: MockDeleteAlpha2MapTask },
    { name: "TransferAlgorithmConfigTask", real: TransferAlgorithmConfigTask, mock: MockTransferAlgorithmConfigTask },
    { name: "UpdateAlgorithmConfigTask", real: UpdateAlgorithmConfigTask, mock: MockUpdateAlgorithmConfigTask },
    { name: "DeleteAlgorithmConfigTask", real: DeleteAlgorithmConfigTask, mock: MockDeleteAlgorithmConfigTask },
    { name: "TransferVrsConfigTask", real: TransferVrsConfigTask, mock: MockTransferVrsConfigTask },
    { name: "UpdateVrsConfigTask", real: UpdateVrsConfigTask, mock: MockUpdateVrsConfigTask },
    { name: "RestartVrsServiceTask", real: RestartVrsServiceTask, mock: MockRestartVrsServiceTask },
    { name: "DeleteVrsConfigTask", real: DeleteVrsConfigTask, mock: MockDeleteVrsConfigTask },
    { name: "TransferFlagfileConfigTask", real: TransferFlagfileConfigTask, mock: MockTransferFlagfileConfigTask },
    { name: "UpdateFlagfileConfigTask", real: UpdateFlagfileConfigTask, mock: MockUpdateFlagfileConfigTask },
    { name: "DeleteFlagfileConfigTask", real: DeleteFlagfileConfigTask, mock: MockDeleteFlagfileConfigTask },
    { name: "SleepTask", real: SleepTask, mock: MockSleepTask },
    { name: "WaitSshConnectedTask", real: WaitSshConnectedTask, mock: MockWaitSshConnectedTask },
    { name: "WaitSshDisconnectedTask", real: WaitSshDisconnectedTask, mock: MockWaitSshDisconnectedTask },
    { name: "WaitSshReconnectTask", real: WaitSshReconnectTask, mock: MockWaitSshReconnectTask },
    { name: "TransferIotGatewayConfigTask", real: TransferIotGatewayConfigTask, mock: MockTransferIotGatewayConfigTask },
    { name: "UpdateIotGatewayConfigTask", real: UpdateIotGatewayConfigTask, mock: MockUpdateIotGatewayConfigTask },
    { name: "SshFileDownloadTask", real: SshFileDownloadTask, mock: MockSshFileDownloadTask },
    { name: "BackupCalibrationResultTask", real: BackupCalibrationResultTask, mock: MockBackupCalibrationResultTask },
    { name: "DataCollectionTask", real: DataCollectionTask, mock: MockDataCollectionTask },
    { name: "RobotLogDownloadTask", real: RobotLogDownloadTask, mock: MockRobotLogDownloadTask },
    { name: "DeleteRobotLogTask", real: DeleteRobotLogTask, mock: MockDeleteRobotLogTask },
    { name: "TransferCalibrationResultTask", real: TransferCalibrationResultTask, mock: MockTransferCalibrationResultTask },
    { name: "DeployCalibrationResultTask", real: DeployCalibrationResultTask, mock: MockDeployCalibrationResultTask },
    { name: "DeleteCalibrationResultTask", real: DeleteCalibrationResultTask, mock: MockDeleteCalibrationResultTask },
    { name: "TransferAppletEngineConfigTask", real: TransferAppletEngineConfigTask, mock: MockTransferAppletEngineConfigTask },
    { name: "DeployAppletEngineConfigTask", real: DeployAppletEngineConfigTask, mock: MockDeployAppletEngineConfigTask },
    { name: "DeleteAppletEngineConfigTask", real: DeleteAppletEngineConfigTask, mock: MockDeleteAppletEngineConfigTask },
    { name: "TransferGGR3ConfigTask", real: TransferGGR3ConfigTask, mock: MockTransferGGR3ConfigTask },
    { name: "DeployGGR3ConfigTask", real: DeployGGR3ConfigTask, mock: MockDeployGGR3ConfigTask },
    { name: "DeleteGGR3ConfigTask", real: DeleteGGR3ConfigTask, mock: MockDeleteGGR3ConfigTask },
    { name: "TransferAppTask", real: TransferAppTask, mock: MockTransferAppTask },
    { name: "InstallAppTask", real: InstallAppTask, mock: MockInstallAppTask },
    { name: "CleanupAppTask", real: CleanupAppTask, mock: MockCleanupAppTask },
    { name: "TransferDebPackageTask", real: TransferDebPackageTask, mock: MockTransferDebPackageTask },
    { name: "InstallDebPackageTask", real: InstallDebPackageTask, mock: MockInstallDebPackageTask },
    { name: "CleanupDebPackageTask", real: CleanupDebPackageTask, mock: MockCleanupDebPackageTask },
    { name: "TransferDragonball3Task", real: TransferDragonball3Task, mock: MockTransferDragonball3Task },
    { name: "InstallDragonball3Task", real: InstallDragonball3Task, mock: MockInstallDragonball3Task },
    { name: "DeleteDragonball3Task", real: DeleteDragonball3Task, mock: MockDeleteDragonball3Task },
    { name: "TransferBoosterTask", real: TransferBoosterTask, mock: MockTransferBoosterTask },
    { name: "InstallBoosterTask", real: InstallBoosterTask, mock: MockInstallBoosterTask },
    { name: "SyncTimeTask", real: SyncTimeTask, mock: MockSyncTimeTask },
    { name: "UninstallL4TDownloaderTask", real: UninstallL4TDownloaderTask, mock: MockUninstallL4TDownloaderTask },
    { name: "FixBrokenPackagesTask", real: FixBrokenPackagesTask, mock: MockFixBrokenPackagesTask },
    { name: "CollectBlackboxLogTask", real: CollectBlackboxLogTask, mock: MockCollectBlackboxLogTask },
    { name: "RobotPowerTask", real: RobotPowerTask, mock: MockRobotPowerTask },
    { name: "SetThresholdsTask", real: SetThresholdsTask, mock: MockSetThresholdsTask },
    { name: "ConfigureRobotNetworkTask", real: ConfigureRobotNetworkTask, mock: MockConfigureRobotNetworkTask },
  ]);

  const taskFlowEngine = new TaskFlowEngine(objectStore, sseManager, resolverRegistry);

  const memStoreInstance = new MemStore();

  const robotService = new RobotService(objectStore, taskFlowEngine, sseManager, memStoreInstance, {
    sshUsername: SSH_USERNAME,
    sshPassword: SSH_PASSWORD,
  });

  const robotPowerTaskClass = config.runtime.mock ? MockRobotPowerTask : RobotPowerTask;
  const robotPowerService = new RobotPowerService(robotService, robotPowerTaskClass);
  const verifyVisualizationHost = config.runtime.mock
    ? undefined : getVisualizationSshHostVerifier(process.env.ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS);
  const tunnelManager: TunnelManager = config.runtime.mock
    ? new MockSshTunnelManager()
    : new SshTunnelManager({ username: SSH_USERNAME, password: SSH_PASSWORD, verifyHost: verifyVisualizationHost });
  const navigation = new NavigationService({
    robots: robotService,
    mock: config.runtime.mock,
    directory: config.database.path,
    verifyHost: verifyVisualizationHost,
    broadcast: (status) => sseManager.broadcast("navigation.status", status),
  });
  const mapping = new MappingService({
    mock: config.runtime.mock,
    directory: config.database.path + (config.runtime.mock ? ".mock-mapping" : ".mapping"),
    device: config.runtime.mock ? new MockDevice() : new SshDevice(verifyVisualizationHost),
    knownRobots: () => robotService.knownRobotEndpoints(),
    notify: event => sseManager.broadcast("mapping.status", event),
  });
  await mapping.reconcileTargets(async ({ solutionId, robotId }) => {
    try {
      return await robotService.get(solutionId, robotId);
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 404) return undefined;
      throw err;
    }
  });
  mapping.monitor();
  const mappingTransport = new RobotVisualizationService(robotService, tunnelManager, undefined, undefined, "mapping:");
  const robotVisualizationService = new RobotVisualizationService(
    robotService,
    tunnelManager,
    navigation.closePage.bind(navigation),
    navigation.openPage.bind(navigation),
  );
  robotService.onIdentityChange = (solutionId, robotId, replacement) => {
    mapping.detach(solutionId, robotId, replacement);
    void tunnelManager.closeSolution(solutionId, "robot-changed", robotId).catch(() => {
      log.warn({ solutionId, robotId }, "Robot tunnel cleanup failed");
    });
    navigation.closeSolution(solutionId, robotId);
    navigation.catalog.cleanup(solutionId, robotId);
  };

  taskFlowEngine.setFlowContext({ memStore: memStoreInstance, artifactService });

  solutionService.onSolutionRemove((solutionId: string) => {
    mapping.detach(solutionId);
    navigation.closeSolution(solutionId);
    navigation.catalog.cleanup(solutionId);
    robotService.removeSolutionCache(solutionId);
    void tunnelManager.closeSolution(solutionId, "solution-removed").catch((err: unknown) => {
      log.warn({ solutionId, err: err instanceof Error ? err.message : String(err) }, "Visualization tunnel cleanup failed");
    });
  });
  solutionService.onSolutionClose((solutionId: string) => {
    navigation.detachSolution(solutionId);
    robotService.removeSolutionCache(solutionId);
    void tunnelManager.closeSolution(solutionId, "solution-closed").catch((err: unknown) => {
      log.warn({ solutionId, err: err instanceof Error ? err.message : String(err) }, "Visualization tunnel cleanup failed");
    });
  });

  const app = new Hono();

  const defaultCors = cors();
  app.use("*", (c, next) =>
    isVisualizationSessionPath(c.req.path) || c.req.path.includes("/mapping/") || c.req.path.includes("/navigation/") || c.req.path.startsWith("/api/site-objects")
      ? next()
      : defaultCors(c, next),
  );

  app.use("*", async (c, next) => {
    const start = Date.now();
    await next();
    const duration = Date.now() - start;
    const status = c.res.status;
    const method = c.req.method;
    const path = isVisualizationSessionPath(c.req.path)
      ? c.req.path.replace(/(\/visualization\/session\/)[0-9a-f-]{36}(?=\/|$)/i, "$1:sessionId")
      : c.req.path;
    log.info({ method, path, status, durationMs: duration }, "HTTP request");
  });

  app.get("/api/health", (c) => c.json({ status: "ok" }));

  let shutdown: Promise<void> | undefined;
  const notifyShutdown = (reason: string): Promise<void> => {
    return shutdown ??= Promise.all([
      mapping.close(),
      navigation.shutdown(),
      tunnelManager.closeAll(reason).catch(() => { log.warn({ reason }, "Visualization tunnel shutdown cleanup failed"); }),
    ]).then(() => undefined);
  };
  process.once("SIGINT", () => {
    void notifyShutdown("signal-sigint").finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void notifyShutdown("signal-sigterm").finally(() => process.exit(0));
  });

  app.post("/api/shutdown", async (c) => {
    log.info("Shutdown requested via API");
    await notifyShutdown("api-shutdown");
    setTimeout(() => process.exit(0), 100);
    return c.json({ message: "Server shutting down..." });
  });

  const systemLogService = new SystemLogService({
    logsDir: config.logs.dir,
    studioVersion: "1.0.0",
  });

  app.route("/api/system-logs", createSystemLogRoutes(systemLogService));

  app.route("/api/objects", createObjectStoreRoutes(objectStore, config.database.path));
  app.route("/api/artifacts", createArtifactRoutes(artifactService));
  app.route("/api/solutions", createSolutionRoutes(solutionService));
  app.route("/", createNavigationRoutes(navigation, getNodePeerAddress));
  app.route("/api/solutions/:solutionId/robots", createRobotRoutes(robotService, robotPowerService));
  app.route(
    "/api/solutions/:solutionId/robots",
    createRobotVisualizationRoutes(robotVisualizationService, getNodePeerAddress)
  );
  app.route("/api/solutions/:solutionId/robots", createRobotVisualizationRoutes(mappingTransport, getNodePeerAddress, "mapping"));
  app.route("/api/solutions/:solutionId/robots", mappingRoutes(mapping, robotService, getNodePeerAddress));
  app.route("/api/memstore", createMemStoreRoutes(memStoreInstance));
  app.route("/api/sse", createSseRoutes(sseManager));

  await taskFlowEngine.loadPersistedFlows();

  app.route("/api/flows", createTaskFlowRoutes(taskFlowEngine));
  app.route("/", createStaticRoutes(staticAssetService));

  app.notFound((c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "NOT_FOUND", message: "API route not found." }, 404);
    }
    return c.text("Not found", 404);
  });

  app.onError((err, c) => {
    if (err instanceof AppError) {
      log.warn({ code: err.code, message: err.message, statusCode: err.statusCode }, "Application error");
      return c.json({ error: err.code, message: err.message }, err.statusCode);
    }
    log.error({ err: err.message }, "Unhandled error");
    return c.json({ error: "INTERNAL_ERROR", message: "An unexpected error occurred." }, 500);
  });

  if (config.runtime.mock) {
    log.info("Mock mode enabled");
  }
  if (config.server.host === "0.0.0.0") {
    log.warn({ host: config.server.host }, "Server exposed on all interfaces");
  }

  try {
    const server = serve({ fetch: app.fetch, hostname: config.server.host, port: config.server.port });
    server.on("listening", () => {
      const displayHost = config.server.host === "0.0.0.0" ? "127.0.0.1" : config.server.host;
      const url = `http://${displayHost}:${config.server.port}`;
      log.info({ host: config.server.host, port: config.server.port, url }, "RobotOps Studio started");
      process.stdout.write(`\n  RobotOps Studio is running at ${url}\n`);
      process.stdout.write(`  Press Ctrl+C or send POST ${url}/api/shutdown to stop\n\n`);
      if (isPkgRuntime()) {
        openBrowser(url);
      }
    });
    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        log.error({ host: config.server.host, port: config.server.port, code: err.code }, "Port already in use");
        process.exit(1);
      }
      log.error({ err: err.message, code: err.code }, "Server start failed");
      process.exit(1);
    });
  } catch (err) {
    startupLog.error({ err: err instanceof Error ? err.message : String(err) }, "Startup failed");
    process.exit(1);
  }
}

main().catch(err => {
  startupLog.error({ err: err instanceof Error ? err.message : String(err) }, "Startup failed");
  process.exit(1);
});
