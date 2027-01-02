import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

const AE_FIX_PRECLEAN_COMMAND = [
  "apt-mark unhold cosmos-applet-engine || true",
  "apt-mark auto cosmos-applet-engine || true",
  "apt-get remove -y update-bionic movebase.meta || true",
].join("; ");

export class UpgradeMovebaseAeFixTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: true,
      commandTimeout: (params.commandTimeout as number) ?? 900000,
    });
  }

  protected override getSshCommand(_params: ValueMap): string {
    return [
      "rm -rf /mnt/sdcard/offlineota/alpha2_movebase_offline_package-*",
      "unzip -o /mnt/sdcard/offlineota/alpha2_movebase_offline_package.zip -d /mnt/sdcard/offlineota",
      `sh -c '${AE_FIX_PRECLEAN_COMMAND}'`,
      "/mnt/sdcard/offlineota/alpha2_movebase_offline_package-*/install_offline.sh",
    ].join(" && ");
  }
}
