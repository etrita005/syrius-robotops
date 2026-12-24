import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

const REMOTE_ZIP_PATH = "/tmp/flagfile_config_package.zip";
const REMOTE_EXTRACT_TMP_DIR = "/tmp/flagfile_config_extract";
const REMOTE_CONFIG_ROOT_DIR = "/opt/cosmos/etc/rdconf";
const REMOTE_DESTINY_BOX_DIR = `${REMOTE_CONFIG_ROOT_DIR}/destiny_box`;

export class UpdateFlagfileConfigTask extends SshCommandTask {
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
      `rm -rf ${REMOTE_EXTRACT_TMP_DIR}`,
      `mkdir -p ${REMOTE_EXTRACT_TMP_DIR}`,
      `unzip -o ${REMOTE_ZIP_PATH} -d ${REMOTE_EXTRACT_TMP_DIR}`,
      `find ${REMOTE_EXTRACT_TMP_DIR} -type l -delete`,
      `cp -R ${REMOTE_EXTRACT_TMP_DIR}/. ${REMOTE_CONFIG_ROOT_DIR}/`,
      `rm -rf ${REMOTE_EXTRACT_TMP_DIR}`,
      `chown -R cosmos:cosmos ${REMOTE_DESTINY_BOX_DIR}`,
    ].join(" && ");
  }
}
