import type { ValueMap } from "flowed";
import { UpdateVrsConfigTask } from "../real/updateVrsConfigTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockUpdateVrsConfigTask extends UpdateVrsConfigTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info('Simulating VRS config update (mock)');

    await sleep(5000);

    this.log.info('VRS config update completed (mock)');

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
