import type { ValueMap } from "flowed";
import { DeleteRobotLogTask } from "../real/deleteRobotLogTask.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockDeleteRobotLogTask extends DeleteRobotLogTask {
  protected override async onExec(_params: ValueMap): Promise<ValueMap> {
    this.log.info("Simulating robot log cleanup (mock)");

    await sleep(1000);

    this.log.info("Cleanup completed (mock)");

    return {
      done: true,
      success: true,
      stdout: "",
      stderr: "",
      exitCode: 0,
    };
  }
}
