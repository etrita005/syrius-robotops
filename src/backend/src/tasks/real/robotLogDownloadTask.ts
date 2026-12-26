import type { ValueMap } from "flowed";
import { SshFileDownloadTask, type SshFileDownloadParams } from "./sshFileDownloadTask.js";

export const ROBOT_LOG_ARCHIVE_PATH = "/mnt/sdcard/log.zip";

const INVALID_FILE_NAME_CHARS = /[\\/:*?"<>|\s]+/g;

export function buildRobotLogFileName(
  alias: string | undefined,
  robotIp: string | undefined
): string {
  const sanitizedAlias = (alias ?? "")
    .trim()
    .replace(INVALID_FILE_NAME_CHARS, "_")
    .replace(/^_+|_+$/g, "");
  const prefix = sanitizedAlias || (robotIp ?? "").trim() || "robot";
  return `${prefix}_log.zip`;
}

export function applyRobotLogDownloadParams(
  base: SshFileDownloadParams,
  params: ValueMap
): SshFileDownloadParams {
  return {
    ...base,
    remoteFilePath: ROBOT_LOG_ARCHIVE_PATH,
    localFileName: buildRobotLogFileName(
      params.robotAlias as string | undefined,
      base.robotIp
    ),
  };
}

export class RobotLogDownloadTask extends SshFileDownloadTask {
  public override buildParams(params: ValueMap): SshFileDownloadParams {
    return applyRobotLogDownloadParams(super.buildParams(params), params);
  }
}
