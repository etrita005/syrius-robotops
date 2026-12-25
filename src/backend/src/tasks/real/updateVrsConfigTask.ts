import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

const REMOTE_ZIP_PATH = "/tmp/vrs_config_package.zip";
const REMOTE_DEPLOY_ROOT_DIR = "/opt/cosmos/usr";
const REMOTE_VRS_DIR = `${REMOTE_DEPLOY_ROOT_DIR}/vrs`;

export class UpdateVrsConfigTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: true,
      commandTimeout: (params.commandTimeout as number) ?? 60000,
      retryCount: 1,
    });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return [
      `unzip -o ${REMOTE_ZIP_PATH} -d ${REMOTE_DEPLOY_ROOT_DIR}`,
      `chown root:root ${REMOTE_VRS_DIR}`,
      `chown -R cosmos:cosmos ${REMOTE_VRS_DIR}/behavior`,
      `chown -R root:root ${REMOTE_VRS_DIR}/device`,
    ].join(" && ");
  }
}
