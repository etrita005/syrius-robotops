import type { ValueMap } from "flowed";
import { SshFileTransferTask, type SshFileTransferParams } from "./sshFileTransferTask.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "res", "upgrade_bup.sh");
const REMOTE_SCRIPT_PATH = "/tmp/upgrade_bup.sh";

export class TransferBUPScriptTask extends SshFileTransferTask {
  protected override buildParams(params: ValueMap): SshFileTransferParams {
    return {
      ...super.buildParams({
        ...params,
        sudo: true,
        verifyChecksum: false,
        retryCount: 1,
      }),
      localFilePath: SCRIPT_PATH,
      remoteFilePath: REMOTE_SCRIPT_PATH,
    };
  }

  protected override async onExec(params: ValueMap, context?: ValueMap): Promise<ValueMap> {
    this.log.info({ localFilePath: SCRIPT_PATH, remoteFilePath: REMOTE_SCRIPT_PATH }, 'Transferring upgrade_bup.sh');
    return super.onExec(params, context);
  }
}
