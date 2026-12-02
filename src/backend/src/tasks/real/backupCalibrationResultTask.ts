import type { ValueMap } from "flowed";
import { SshFileDownloadTask, type SshFileDownloadParams } from "./sshFileDownloadTask.js";

export const CALIBRATION_RESULT_DIR = "/opt/cosmos/etc/calib/calibration_result";
export const CALIBRATION_RESULT_ARCHIVE_PATH = "/tmp/formal_zone_backup.zip";

const INVALID_FILE_NAME_CHARS = /[\\/:*?"<>|\s]+/g;

export function buildCalibrationArchiveFileName(
  alias: string | undefined,
  robotIp: string | undefined
): string {
  const sanitizedAlias = (alias ?? "")
    .trim()
    .replace(INVALID_FILE_NAME_CHARS, "_")
    .replace(/^_+|_+$/g, "");
  const prefix = sanitizedAlias || (robotIp ?? "").trim() || "robot";
  return `${prefix}_formal_zone.zip`;
}

export function applyCalibrationBackupParams(
  base: SshFileDownloadParams,
  params: ValueMap
): SshFileDownloadParams {
  return {
    ...base,
    remoteFilePath: CALIBRATION_RESULT_ARCHIVE_PATH,
    localFileName: buildCalibrationArchiveFileName(
      params.robotAlias as string | undefined,
      base.robotIp
    ),
  };
}

export class BackupCalibrationResultTask extends SshFileDownloadTask {
  public override buildParams(params: ValueMap): SshFileDownloadParams {
    return applyCalibrationBackupParams(super.buildParams(params), params);
  }
}
