import type { ValueMap } from "flowed";
import { UpdateFlagfileConfigTask } from "../real/updateFlagfileConfigTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockUpdateFlagfileConfigTask extends UpdateFlagfileConfigTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info('Simulating flagfile config update (mock)');

    await sleep(5000);

    this.log.info('Flagfile config update completed (mock)');

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
