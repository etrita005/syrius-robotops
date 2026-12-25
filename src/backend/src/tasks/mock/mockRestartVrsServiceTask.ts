import type { ValueMap } from "flowed";
import { RestartVrsServiceTask } from "../real/restartVrsServiceTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockRestartVrsServiceTask extends RestartVrsServiceTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info('Simulating VRS service restart (mock)');

    await sleep(1000);

    this.log.info('VRS service restart completed (mock)');

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
