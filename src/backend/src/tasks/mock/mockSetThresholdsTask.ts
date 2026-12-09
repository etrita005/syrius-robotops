import type { ValueMap } from "flowed";
import { SetThresholdsTask, parseThresholds } from "../real/setThresholdsTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockSetThresholdsTask extends SetThresholdsTask {
  protected override async onExec(params: ValueMap): Promise<ValueMap> {
    const thresholds = parseThresholds(params);

    this.log.info({ thresholds }, "Simulating charging threshold update (mock)");

    await sleep(1000);

    this.log.info({ thresholds }, "Charging thresholds applied and verified (mock)");

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
      thresholds,
      verified: true,
    };
  }
}
