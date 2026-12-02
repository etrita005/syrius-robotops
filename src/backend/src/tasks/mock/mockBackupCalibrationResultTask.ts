import type { ValueMap } from "flowed";
import { MockSshFileDownloadTask } from "./mockSshFileDownloadTask.js";
import {
  applyCalibrationBackupParams,
} from "../real/backupCalibrationResultTask.js";
import type { SshFileDownloadParams } from "../real/sshFileDownloadTask.js";

export class MockBackupCalibrationResultTask extends MockSshFileDownloadTask {
  public override buildParams(params: ValueMap): SshFileDownloadParams {
    return applyCalibrationBackupParams(super.buildParams(params), params);
  }
}
