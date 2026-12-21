import type { ValueMap } from "flowed";
import { DeployCalibrationResultTask } from "../real/deployCalibrationResultTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockDeployCalibrationResultTask extends DeployCalibrationResultTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info("Simulating calibration result deploy (mock)");

    await sleep(5000);

    this.log.info("Deploy completed (mock)");

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
