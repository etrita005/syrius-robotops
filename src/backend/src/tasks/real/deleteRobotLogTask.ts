import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";
import { ROBOT_LOG_ARCHIVE_PATH } from "./robotLogDownloadTask.js";

const CLEANUP_COMMAND = `rm -f ${ROBOT_LOG_ARCHIVE_PATH}`;

export class DeleteRobotLogTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({ ...params, sudo: true, retryCount: 1 });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return CLEANUP_COMMAND;
  }
}
