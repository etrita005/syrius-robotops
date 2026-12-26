import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";
import { ROBOT_LOG_ARCHIVE_PATH } from "./robotLogDownloadTask.js";

export const DATA_COLLECTION_SCRIPT_PATH = "/mnt/cosmos/boot/bin/data_collection.sh";
export const DATA_COLLECTION_TIMEOUT_MS = 1800000;
export const DATA_COLLECTION_COMMAND =
  `sh -c 'rm -f ${ROBOT_LOG_ARCHIVE_PATH}; ${DATA_COLLECTION_SCRIPT_PATH} -p ${ROBOT_LOG_ARCHIVE_PATH}'`;

export class DataCollectionTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: true,
      retryCount: 1,
      commandTimeout: DATA_COLLECTION_TIMEOUT_MS,
    });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return DATA_COLLECTION_COMMAND;
  }
}
