import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

export const CALIBRATION_RESULT_PACKAGE_PATH = "/tmp/formal_zone_package.zip";
export const CALIBRATION_RESULT_EXTRACT_DIR = "/tmp/formal_zone";
export const CALIBRATION_RESULT_DEPLOY_DIR =
  "/opt/cosmos/etc/calib/calibration_result/formal_zone";
const DEPLOY_OWNER = "kalibr-data:kalibr-data";

export class DeployCalibrationResultTask extends SshCommandTask {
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
      `[ -f ${CALIBRATION_RESULT_PACKAGE_PATH} ] || { echo "Calibration result package not found: ${CALIBRATION_RESULT_PACKAGE_PATH}" >&2; exit 1; }`,
      `[ -d ${CALIBRATION_RESULT_DEPLOY_DIR} ] || { echo "Deploy target not found: ${CALIBRATION_RESULT_DEPLOY_DIR}" >&2; exit 1; }`,
      `rm -rf ${CALIBRATION_RESULT_EXTRACT_DIR}`,
      `unzip -o ${CALIBRATION_RESULT_PACKAGE_PATH} -d /tmp`,
      `[ -d ${CALIBRATION_RESULT_EXTRACT_DIR} ] || { echo "Extracted formal_zone directory not found in package: ${CALIBRATION_RESULT_PACKAGE_PATH}" >&2; exit 1; }`,
      `find ${CALIBRATION_RESULT_DEPLOY_DIR} -mindepth 1 -delete`,
      `cp -a ${CALIBRATION_RESULT_EXTRACT_DIR}/. ${CALIBRATION_RESULT_DEPLOY_DIR}/`,
      `chown -R ${DEPLOY_OWNER} ${CALIBRATION_RESULT_DEPLOY_DIR}`,
      `rm -rf ${CALIBRATION_RESULT_EXTRACT_DIR} ${CALIBRATION_RESULT_PACKAGE_PATH}`,
    ].join(" && ");
  }
}
