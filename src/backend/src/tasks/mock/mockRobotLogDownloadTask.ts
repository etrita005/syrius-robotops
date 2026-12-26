import type { ValueMap } from "flowed";
import { MockSshFileDownloadTask } from "./mockSshFileDownloadTask.js";
import { applyRobotLogDownloadParams } from "../real/robotLogDownloadTask.js";
import type { SshFileDownloadParams } from "../real/sshFileDownloadTask.js";

export class MockRobotLogDownloadTask extends MockSshFileDownloadTask {
  public override buildParams(params: ValueMap): SshFileDownloadParams {
    return applyRobotLogDownloadParams(super.buildParams(params), params);
  }
}
