import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

const VRS_SERVICE_NAME = "cosmos-vrs.service";

export class RestartVrsServiceTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: true,
      commandTimeout: (params.commandTimeout as number) ?? 180000,
      retryCount: 1,
    });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return [
      `systemctl restart ${VRS_SERVICE_NAME}`,
      "sleep 2",
      `systemctl is-active --quiet ${VRS_SERVICE_NAME}`,
    ].join(" && ");
  }
}
