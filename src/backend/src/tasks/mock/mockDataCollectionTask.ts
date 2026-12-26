import type { ValueMap } from "flowed";
import { DataCollectionTask } from "../real/dataCollectionTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockDataCollectionTask extends DataCollectionTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info("Simulating data collection script execution (mock)");

    await sleep(2000);

    this.log.info("Data collection completed (mock)");

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
