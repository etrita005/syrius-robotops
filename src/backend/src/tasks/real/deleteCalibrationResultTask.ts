import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";
import {
  CALIBRATION_RESULT_EXTRACT_DIR,
  CALIBRATION_RESULT_PACKAGE_PATH,
} from "./deployCalibrationResultTask.js";

const CLEANUP_COMMAND = `rm -rf ${CALIBRATION_RESULT_PACKAGE_PATH} ${CALIBRATION_RESULT_EXTRACT_DIR}`;

export class DeleteCalibrationResultTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({ ...params, sudo: true });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return CLEANUP_COMMAND;
  }
}
