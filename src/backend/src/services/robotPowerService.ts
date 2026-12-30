import { AppError } from "../errors/appErrors.js";
import type { TaskResolverClass } from "flowed";
import type { RobotService } from "./robotService.js";
import { createLogger } from "../logger/index.js";

const log = createLogger("RobotPowerService");

export type RobotPowerAction = "shutdown" | "reboot";

export interface RobotPowerResult {
  robotId: string;
  action: RobotPowerAction;
}

export class RobotPowerService {
  guard?: (key: string) => void;
  readonly pending = new Set<string>();

  constructor(
    private readonly robotService: RobotService,
    private readonly powerTaskClass: TaskResolverClass
  ) {}

  async execute(
    solutionId: string,
    robotId: string,
    action: RobotPowerAction
  ): Promise<RobotPowerResult> {
    const robot = await this.robotService.get(solutionId, robotId);

    log.info({ solutionId, robotId, action, address: robot.address, port: robot.port }, "Executing robot power action");

    const task = new this.powerTaskClass();
    const key = JSON.stringify([robot.address.toLowerCase(), robot.port]);
    this.guard?.(key);
    if (this.pending.has(key)) throw new AppError("POWER_BUSY", "Power action already in progress.", 409);
    this.pending.add(key);
    try {
      await task.exec(
        { robotIp: robot.address, robotPort: robot.port, powerAction: action },
        { flowId: `robot-power-${robotId}` }
      );
    } finally {
      this.pending.delete(key);
    }

    log.info({ solutionId, robotId, action }, "Robot power action completed");

    return { robotId, action };
  }
}
