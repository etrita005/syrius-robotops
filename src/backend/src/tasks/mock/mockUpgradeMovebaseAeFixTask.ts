import type { ValueMap } from "flowed";
import { UpgradeMovebaseAeFixTask } from "../real/upgradeMovebaseAeFixTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockUpgradeMovebaseAeFixTask extends UpgradeMovebaseAeFixTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info("Simulating Movebase AE-fix upgrade (mock)");

    await sleep(5000);

    this.log.info("Movebase AE-fix upgrade completed (mock)");

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
