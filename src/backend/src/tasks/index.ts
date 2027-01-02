export { BaseTask } from "./baseTask.js";
export type { BaseTaskFailureBody } from "./baseTask.js";
export { SshCommandTask } from "./real/sshCommandTask.js";
export type { SshCommandParams, SshCommandResult } from "./real/sshCommandTask.js";
export { MockSshCommandTask } from "./mock/mockSshCommandTask.js";
export { SshFileTransferTask } from "./real/sshFileTransferTask.js";
export type { SshFileTransferParams, SshFileTransferResult } from "./real/sshFileTransferTask.js";
export { MockSshFileTransferTask } from "./mock/mockSshFileTransferTask.js";
export { GetRobotBasicInfoTask } from "./real/getRobotBasicInfoTask.js";
export type { RobotBasicInfo } from "./real/getRobotBasicInfoTask.js";
export { MockGetRobotBasicInfoTask } from "./mock/mockGetRobotBasicInfoTask.js";
export { GetBlackboxDeviceInfoTask } from "./real/getBlackBoxDeviceInfoTask.js";
export { MockGetBlackboxDeviceInfoTask } from "./mock/mockGetBlackBoxDeviceInfoTask.js";
export { GetRobotSoftwareInfoTask } from "./real/getRobotSoftwareInfoTask.js";
export type { RobotSoftwareInfo } from "./real/getRobotSoftwareInfoTask.js";
export { MockGetRobotSoftwareInfoTask } from "./mock/mockGetRobotSoftwareInfoTask.js";
export { UpdateRobotBasicInfoTask } from "./real/updateRobotBasicInfoTask.js";
export { MockUpdateRobotBasicInfoTask } from "./mock/mockUpdateRobotBasicInfoTask.js";
export { UpdateRobotSoftwareInfoTask } from "./real/updateRobotSoftwareInfoTask.js";
export { MockUpdateRobotSoftwareInfoTask } from "./mock/mockUpdateRobotSoftwareInfoTask.js";
export { UpgradeMovebaseTask } from "./real/upgradeMovebaseTask.js";
export { MockUpgradeMovebaseTask } from "./mock/mockUpgradeMovebaseTask.js";
export { UpgradeMovebaseAeFixTask } from "./real/upgradeMovebaseAeFixTask.js";
export { MockUpgradeMovebaseAeFixTask } from "./mock/mockUpgradeMovebaseAeFixTask.js";
export { TransferAlpha19MovebaseTask } from "./real/transferAlpha19MovebaseTask.js";
export { MockTransferAlpha19MovebaseTask } from "./mock/mockTransferAlpha19MovebaseTask.js";
export { UpgradeAlpha19MovebaseTask } from "./real/upgradeAlpha19MovebaseTask.js";
export { MockUpgradeAlpha19MovebaseTask } from "./mock/mockUpgradeAlpha19MovebaseTask.js";
export { DeleteRemotePathTask } from "./real/deleteRemotePathTask.js";
export type { DeleteRemotePathParams } from "./real/deleteRemotePathTask.js";
export { TransferMovebaseTask } from "./real/transferMovebaseTask.js";
export { MockTransferMovebaseTask } from "./mock/mockTransferMovebaseTask.js";
export { DeleteMovebaseTask } from "./real/deleteMovebaseTask.js";
export { MockDeleteMovebaseTask } from "./mock/mockDeleteMovebaseTask.js";
export { RebootRobotTask } from "./real/rebootRobotTask.js";
export { MockRebootRobotTask } from "./mock/mockRebootRobotTask.js";
export { MatchFileContentTask } from "./real/matchFileContentTask.js";
export { MockMatchFileContentTask } from "./mock/mockMatchFileContentTask.js";
export { MatchMovebaseVersionTask } from "./real/matchMovebaseVersionTask.js";
export { MockMatchMovebaseVersionTask } from "./mock/mockMatchMovebaseVersionTask.js";
export { TransferBUPTask } from "./real/transferBUPTask.js";
export { MockTransferBUPTask } from "./mock/mockTransferBUPTask.js";
export { TransferBUPScriptTask } from "./real/transferBUPScriptTask.js";
export { MockTransferBUPScriptTask } from "./mock/mockTransferBUPScriptTask.js";
export { UpgradeBUPTask } from "./real/upgradeBUPTask.js";
export { MockUpgradeBUPTask } from "./mock/mockUpgradeBUPTask.js";
export { MatchBUPVersionTask } from "./real/matchBUPVersionTask.js";
export { MockMatchBUPVersionTask } from "./mock/mockMatchBUPVersionTask.js";
export { DeleteBUPTask } from "./real/deleteBUPTask.js";
export { MockDeleteBUPTask } from "./mock/mockDeleteBUPTask.js";
export { MovebaseDiskCleanupTask } from "./real/movebaseDiskCleanupTask.js";
export type { MovebaseDiskCleanupParams } from "./real/movebaseDiskCleanupTask.js";
export { MockMovebaseDiskCleanupTask } from "./mock/mockMovebaseDiskCleanupTask.js";
export { TransferAlpha2MapTask } from "./real/transferAlpha2MapTask.js";
export { MockTransferAlpha2MapTask } from "./mock/mockTransferAlpha2MapTask.js";
export { ApplyAlpha2MapTask } from "./real/applyAlpha2MapTask.js";
export { MockApplyAlpha2MapTask } from "./mock/mockApplyAlpha2MapTask.js";
export { DeleteAlpha2MapTask } from "./real/deleteAlpha2MapTask.js";
export { MockDeleteAlpha2MapTask } from "./mock/mockDeleteAlpha2MapTask.js";
export { TransferAlgorithmConfigTask } from "./real/transferAlgorithmConfigTask.js";
export { MockTransferAlgorithmConfigTask } from "./mock/mockTransferAlgorithmConfigTask.js";
export { UpdateAlgorithmConfigTask } from "./real/updateAlgorithmConfigTask.js";
export { MockUpdateAlgorithmConfigTask } from "./mock/mockUpdateAlgorithmConfigTask.js";
export { DeleteAlgorithmConfigTask } from "./real/deleteAlgorithmConfigTask.js";
export { MockDeleteAlgorithmConfigTask } from "./mock/mockDeleteAlgorithmConfigTask.js";
export { TransferVrsConfigTask } from "./real/transferVrsConfigTask.js";
export { MockTransferVrsConfigTask } from "./mock/mockTransferVrsConfigTask.js";
export { UpdateVrsConfigTask } from "./real/updateVrsConfigTask.js";
export { MockUpdateVrsConfigTask } from "./mock/mockUpdateVrsConfigTask.js";
export { RestartVrsServiceTask } from "./real/restartVrsServiceTask.js";
export { MockRestartVrsServiceTask } from "./mock/mockRestartVrsServiceTask.js";
export { DeleteVrsConfigTask } from "./real/deleteVrsConfigTask.js";
export { MockDeleteVrsConfigTask } from "./mock/mockDeleteVrsConfigTask.js";
export { TransferFlagfileConfigTask } from "./real/transferFlagfileConfigTask.js";
export { MockTransferFlagfileConfigTask } from "./mock/mockTransferFlagfileConfigTask.js";
export { UpdateFlagfileConfigTask } from "./real/updateFlagfileConfigTask.js";
export { MockUpdateFlagfileConfigTask } from "./mock/mockUpdateFlagfileConfigTask.js";
export { DeleteFlagfileConfigTask } from "./real/deleteFlagfileConfigTask.js";
export { MockDeleteFlagfileConfigTask } from "./mock/mockDeleteFlagfileConfigTask.js";
export { SleepTask } from "./real/sleepTask.js";
export { MockSleepTask } from "./mock/mockSleepTask.js";
export { WaitSshConnectedTask } from "./real/waitSshConnectedTask.js";
export { MockWaitSshConnectedTask } from "./mock/mockWaitSshConnectedTask.js";
export { WaitSshDisconnectedTask } from "./real/waitSshDisconnectedTask.js";
export { MockWaitSshDisconnectedTask } from "./mock/mockWaitSshDisconnectedTask.js";
export { WaitSshReconnectTask } from "./real/waitSshReconnectTask.js";
export { MockWaitSshReconnectTask } from "./mock/mockWaitSshReconnectTask.js";
export type { SshConnectionProbe, SshConnectionProbeParams, SshConnectionProbeResult, SshConnectionWaitParams, SshConnectionWaitResult } from "./real/sshConnectionWait.js";
export { setSshConnectionProbeForTest, resetSshConnectionProbeForTest } from "./real/sshConnectionWait.js";
export { TransferIotGatewayConfigTask } from "./real/transferIotGatewayConfigTask.js";
export { MockTransferIotGatewayConfigTask } from "./mock/mockTransferIotGatewayConfigTask.js";
export { UpdateIotGatewayConfigTask } from "./real/updateIotGatewayConfigTask.js";
export { MockUpdateIotGatewayConfigTask } from "./mock/mockUpdateIotGatewayConfigTask.js";
export { SshFileDownloadTask } from "./real/sshFileDownloadTask.js";
export type { SshFileDownloadParams, SshFileDownloadResult } from "./real/sshFileDownloadTask.js";
export { MockSshFileDownloadTask } from "./mock/mockSshFileDownloadTask.js";
export {
  BackupCalibrationResultTask,
  CALIBRATION_RESULT_DIR,
  CALIBRATION_RESULT_ARCHIVE_PATH,
  buildCalibrationArchiveFileName,
} from "./real/backupCalibrationResultTask.js";
export { MockBackupCalibrationResultTask } from "./mock/mockBackupCalibrationResultTask.js";
export {
  RobotLogDownloadTask,
  ROBOT_LOG_ARCHIVE_PATH,
  buildRobotLogFileName,
} from "./real/robotLogDownloadTask.js";
export { MockRobotLogDownloadTask } from "./mock/mockRobotLogDownloadTask.js";
export {
  DataCollectionTask,
  DATA_COLLECTION_SCRIPT_PATH,
  DATA_COLLECTION_TIMEOUT_MS,
  DATA_COLLECTION_COMMAND,
} from "./real/dataCollectionTask.js";
export { MockDataCollectionTask } from "./mock/mockDataCollectionTask.js";
export { DeleteRobotLogTask } from "./real/deleteRobotLogTask.js";
export { MockDeleteRobotLogTask } from "./mock/mockDeleteRobotLogTask.js";
export { TransferCalibrationResultTask } from "./real/transferCalibrationResultTask.js";
export { MockTransferCalibrationResultTask } from "./mock/mockTransferCalibrationResultTask.js";
export {
  DeployCalibrationResultTask,
  CALIBRATION_RESULT_PACKAGE_PATH,
  CALIBRATION_RESULT_EXTRACT_DIR,
  CALIBRATION_RESULT_DEPLOY_DIR,
} from "./real/deployCalibrationResultTask.js";
export { MockDeployCalibrationResultTask } from "./mock/mockDeployCalibrationResultTask.js";
export { DeleteCalibrationResultTask } from "./real/deleteCalibrationResultTask.js";
export { MockDeleteCalibrationResultTask } from "./mock/mockDeleteCalibrationResultTask.js";
export { TransferAppletEngineConfigTask } from "./real/transferAppletEngineConfigTask.js";
export { MockTransferAppletEngineConfigTask } from "./mock/mockTransferAppletEngineConfigTask.js";
export { DeployAppletEngineConfigTask } from "./real/deployAppletEngineConfigTask.js";
export { MockDeployAppletEngineConfigTask } from "./mock/mockDeployAppletEngineConfigTask.js";
export { DeleteAppletEngineConfigTask } from "./real/deleteAppletEngineConfigTask.js";
export { MockDeleteAppletEngineConfigTask } from "./mock/mockDeleteAppletEngineConfigTask.js";
export { TransferGGR3ConfigTask } from "./real/transferGGR3ConfigTask.js";
export { MockTransferGGR3ConfigTask } from "./mock/mockTransferGGR3ConfigTask.js";
export { DeployGGR3ConfigTask } from "./real/deployGGR3ConfigTask.js";
export { MockDeployGGR3ConfigTask } from "./mock/mockDeployGGR3ConfigTask.js";
export { DeleteGGR3ConfigTask } from "./real/deleteGGR3ConfigTask.js";
export { MockDeleteGGR3ConfigTask } from "./mock/mockDeleteGGR3ConfigTask.js";
export { TransferAppTask } from "./real/transferAppTask.js";
export { MockTransferAppTask } from "./mock/mockTransferAppTask.js";
export { InstallAppTask } from "./real/installAppTask.js";
export { MockInstallAppTask } from "./mock/mockInstallAppTask.js";
export { CleanupAppTask } from "./real/cleanupAppTask.js";
export { MockCleanupAppTask } from "./mock/mockCleanupAppTask.js";
export { TransferDebPackageTask } from "./real/transferDebPackageTask.js";
export { MockTransferDebPackageTask } from "./mock/mockTransferDebPackageTask.js";
export { InstallDebPackageTask } from "./real/installDebPackageTask.js";
export { MockInstallDebPackageTask } from "./mock/mockInstallDebPackageTask.js";
export { CleanupDebPackageTask } from "./real/cleanupDebPackageTask.js";
export { MockCleanupDebPackageTask } from "./mock/mockCleanupDebPackageTask.js";
export { TransferDragonball3Task } from "./real/transferDragonball3Task.js";
export { MockTransferDragonball3Task } from "./mock/mockTransferDragonball3Task.js";
export { InstallDragonball3Task } from "./real/installDragonball3Task.js";
export { MockInstallDragonball3Task } from "./mock/mockInstallDragonball3Task.js";
export { DeleteDragonball3Task } from "./real/deleteDragonball3Task.js";
export { MockDeleteDragonball3Task } from "./mock/mockDeleteDragonball3Task.js";
export { TransferBoosterTask } from "./real/transferBoosterTask.js";
export { MockTransferBoosterTask } from "./mock/mockTransferBoosterTask.js";
export { InstallBoosterTask } from "./real/installBoosterTask.js";
export { MockInstallBoosterTask } from "./mock/mockInstallBoosterTask.js";
export { SyncTimeTask } from "./real/syncTimeTask.js";
export { MockSyncTimeTask } from "./mock/mockSyncTimeTask.js";
export { UninstallL4TDownloaderTask } from "./real/uninstallL4TDownloaderTask.js";
export { MockUninstallL4TDownloaderTask } from "./mock/mockUninstallL4TDownloaderTask.js";
export { FixBrokenPackagesTask } from "./real/fixBrokenPackagesTask.js";
export { MockFixBrokenPackagesTask } from "./mock/mockFixBrokenPackagesTask.js";
export { CollectBlackboxLogTask } from "./real/collectBlackBoxLogTask.js";
export { MockCollectBlackboxLogTask } from "./mock/mockCollectBlackBoxLogTask.js";
export { RobotPowerTask } from "./real/robotPowerTask.js";
export type { PowerAction } from "./real/robotPowerTask.js";
export { MockRobotPowerTask } from "./mock/mockRobotPowerTask.js";
export {
  SetThresholdsTask,
  parseThresholds,
  parseThresholdsOutput,
  verifyThresholds,
  buildSetThresholdsCommand,
  THRESHOLD_VERIFY_DELAY_SECONDS,
  THRESHOLD_COMMAND_TIMEOUT_MS,
} from "./real/setThresholdsTask.js";
export type { ChargingThresholds } from "./real/setThresholdsTask.js";
export { MockSetThresholdsTask } from "./mock/mockSetThresholdsTask.js";
export {
  ConfigureRobotNetworkTask,
  ROBOT_NETWORK_SECURITY_TYPES,
  WIFI_CONNECTION_NAME,
  WIFI_CONNECT_WAIT_SECONDS,
  WIFI_IP_POLL_ATTEMPTS,
  WIFI_COMMAND_TIMEOUT_MS,
  WIFI_RESULT_IFACE_PREFIX,
  WIFI_RESULT_IP_PREFIX,
  parseRobotNetworkConfig,
  buildConfigureNetworkScript,
  buildConfigureNetworkCommand,
  parseConfigureNetworkOutput,
} from "./real/configureRobotNetworkTask.js";
export type {
  RobotNetworkConfig,
  RobotNetworkSecurityType,
  RobotNetworkCommandOutput,
} from "./real/configureRobotNetworkTask.js";
export { MockConfigureRobotNetworkTask, MOCK_WIFI_IP, MOCK_WIFI_INTERFACE } from "./mock/mockConfigureRobotNetworkTask.js";
