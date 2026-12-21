import type { ValueMap } from "flowed";
import { SshFileTransferTask, type SshFileTransferParams } from "./sshFileTransferTask.js";
import { CALIBRATION_RESULT_PACKAGE_PATH } from "./deployCalibrationResultTask.js";

export class TransferCalibrationResultTask extends SshFileTransferTask {
  protected override buildParams(params: ValueMap): SshFileTransferParams {
    return {
      ...super.buildParams({ ...params, sudo: true }),
      remoteFilePath: CALIBRATION_RESULT_PACKAGE_PATH,
    };
  }

  protected override async onExec(params: ValueMap, context?: ValueMap): Promise<ValueMap> {
    const artifactService = context?.artifactService as { getArtifactPath(artifactId: string): Promise<string> } | undefined;
    const artifactId = params.artifactId as string | undefined;

    if (artifactId && artifactService) {
      const localFilePath = await artifactService.getArtifactPath(artifactId);
      this.log.info({ artifactId, localFilePath }, "Resolved calibration result artifact path");
      const augmentedParams = { ...params, localFilePath };
      return super.onExec(augmentedParams, context);
    }

    return super.onExec(params, context);
  }
}
