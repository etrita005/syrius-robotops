export interface RobotSelection {
  mode: "single" | "multiple";
  description?: string;
}

export interface TaskParamOption {
  label: string;
  value: string;
}

export interface TaskParamVisibility {
  param: string;
  values: string[];
}

export interface TaskParamDescriptor {
  type: "artifact" | "text" | "number" | "password" | "select" | "checkbox" | "multiselect";
  label: string;
  required: boolean;
  description?: string;
  defaultValue?: string;
  options?: (string | TaskParamOption)[];
  visibleWhen?: TaskParamVisibility;
}

export function isParamVisible(
  desc: TaskParamDescriptor,
  params: Record<string, string>
): boolean {
  if (!desc.visibleWhen) {
    return true;
  }
  return desc.visibleWhen.values.includes(params[desc.visibleWhen.param] ?? "");
}

export function getTaskParamOption(
  option: string | TaskParamOption
): TaskParamOption {
  return typeof option === "string" ? { label: option, value: option } : option;
}

export interface DagResolver {
  name: string;
  params: Record<string, string | { value: unknown }>;
  results: Record<string, string>;
}

export interface DagTaskNode {
  requires: string[];
  resolver: DagResolver;
  provides: string[];
}

export interface DagDefinition {
  tasks: Record<string, DagTaskNode>;
}

export interface TaskTypeDefinition {
  type: string;
  name: string;
  description: string;
  robotSelection: RobotSelection;
  dag: DagDefinition;
  expectedResults: string[];
  errorDag?: DagDefinition;
  params: Record<string, TaskParamDescriptor>;
  /**
   * When enabled, the robot selection step also allows entering robot device ids
   * manually (one per line). Manual device ids are collected without an SSH query.
   */
  manualDeviceIdInput?: boolean;
}

export interface TaskRegistry {
  version: string;
  taskTypes: TaskTypeDefinition[];
}

function buildUpgradeMovebaseDag(
  transferTaskName: string,
  upgradeTaskName: string
): DagDefinition {
  return {
    tasks: {
      transfer: {
        requires: ["robotIp", "robotPort", "artifactId"],
        resolver: {
          name: transferTaskName,
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
            artifactId: "artifactId",
          },
          results: { done: "transfer_done" },
        },
        provides: ["transfer_done"],
      },
      upgrade: {
        requires: ["robotIp", "robotPort", "transfer_done"],
        resolver: {
          name: upgradeTaskName,
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
          },
          results: { done: "upgrade_done" },
        },
        provides: ["upgrade_done"],
      },
      reboot: {
        requires: ["robotIp", "robotPort", "upgrade_done"],
        resolver: {
          name: "RebootRobotTask",
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
            ignoreFailure: { value: true },
            retryCount: { value: 1 },
          },
          results: { done: "reboot_done" },
        },
        provides: ["reboot_done"],
      },
      wait_reconnect: {
        requires: ["robotIp", "robotPort", "reboot_done"],
        resolver: {
          name: "WaitSshReconnectTask",
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
            timeout: { value: 360000 },
          },
          results: { done: "reconnect_done" },
        },
        provides: ["reconnect_done"],
      },
      verify_version: {
        requires: ["robotIp", "robotPort", "reconnect_done", "expectedVersion"],
        resolver: {
          name: "MatchMovebaseVersionTask",
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
            expectedContent: "expectedVersion",
          },
          results: { done: "verify_done" },
        },
        provides: ["verify_done"],
      },
      cleanup: {
        requires: ["robotIp", "robotPort", "verify_done"],
        resolver: {
          name: "DeleteMovebaseTask",
          params: {
            robotIp: "robotIp",
            robotPort: "robotPort",
          },
          results: { done: "cleanup_done" },
        },
        provides: ["cleanup_done"],
      },
    },
  };
}

const UPGRADE_MOVEBASE_DAG = buildUpgradeMovebaseDag(
  "TransferMovebaseTask",
  "UpgradeMovebaseTask"
);

const UPGRADE_MOVEBASE_AE_FIX_DAG = buildUpgradeMovebaseDag(
  "TransferMovebaseTask",
  "UpgradeMovebaseAeFixTask"
);

const UPGRADE_ALPHA19_MOVEBASE_DAG = buildUpgradeMovebaseDag(
  "TransferAlpha19MovebaseTask",
  "UpgradeAlpha19MovebaseTask"
);

const UPGRADE_MOVEBASE_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteMovebaseTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const UPGRADE_BUP_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferBUPTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    script_transfer: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "TransferBUPScriptTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "script_transfer_done" },
      },
      provides: ["script_transfer_done"],
    },
    upgrade: {
      requires: ["robotIp", "robotPort", "script_transfer_done"],
      resolver: {
        name: "UpgradeBUPTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "upgrade_done" },
      },
      provides: ["upgrade_done"],
    },
    wait_reconnect: {
      requires: ["robotIp", "robotPort", "upgrade_done"],
      resolver: {
        name: "WaitSshReconnectTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          timeout: { value: 360000 },
        },
        results: { done: "reconnect_done" },
      },
      provides: ["reconnect_done"],
    },
    verify_version: {
      requires: ["robotIp", "robotPort", "reconnect_done", "expectedVersion"],
      resolver: {
        name: "MatchBUPVersionTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          expectedContent: "expectedVersion",
        },
        results: { done: "verify_done" },
      },
      provides: ["verify_done"],
    },
    cleanup: {
      requires: ["robotIp", "robotPort", "verify_done"],
      resolver: {
        name: "DeleteBUPTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "cleanup_done" },
      },
      provides: ["cleanup_done"],
    },
  },
};

const UPGRADE_BUP_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteBUPTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const MOVEBASE_DISK_CLEANUP_DAG: DagDefinition = {
  tasks: {
    cleanup: {
      requires: ["robotIp", "robotPort", "cleanUserHomes"],
      resolver: {
        name: "MovebaseDiskCleanupTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          cleanUserHomes: "cleanUserHomes",
        },
        results: { done: "cleanup_done" },
      },
      provides: ["cleanup_done"],
    },
  },
};

const SSH_FILE_TRANSFER_DAG: DagDefinition = {
  tasks: {
    upgrade: {
      requires: ["robotIp", "robotPort", "localFilePath", "remoteFilePath"],
      resolver: {
        name: "SshFileTransferTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          localFilePath: "localFilePath",
          remoteFilePath: "remoteFilePath",
        },
        results: { done: "upgrade_result" },
      },
      provides: ["upgrade_result"],
    },
  },
};

const APPLY_ALPHA2_MAP_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferAlpha2MapTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    apply: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "ApplyAlpha2MapTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "apply_done" },
      },
      provides: ["apply_done"],
    },
    delete_package: {
      requires: ["robotIp", "robotPort", "apply_done"],
      resolver: {
        name: "DeleteAlpha2MapTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "delete_done" },
      },
      provides: ["delete_done"],
    },
    wait: {
      requires: ["delete_done"],
      resolver: {
        name: "SleepTask",
        params: {
          sleepMs: { value: 30000 },
        },
        results: { done: "wait_done" },
      },
      provides: ["wait_done"],
    },
  },
};

const APPLY_ALPHA2_MAP_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteAlpha2MapTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const UPDATE_ALGORITHM_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferAlgorithmConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    update_config: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "UpdateAlgorithmConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "update_done" },
      },
      provides: ["update_done"],
    },
    delete_package: {
      requires: ["robotIp", "robotPort", "update_done"],
      resolver: {
        name: "DeleteAlgorithmConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "delete_done" },
      },
      provides: ["delete_done"],
    },
  },
};

const UPDATE_ALGORITHM_CONFIG_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteAlgorithmConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const UPDATE_VRS_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferVrsConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    update_config: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "UpdateVrsConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "update_done" },
      },
      provides: ["update_done"],
    },
    restart_service: {
      requires: ["robotIp", "robotPort", "update_done"],
      resolver: {
        name: "RestartVrsServiceTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "restart_done" },
      },
      provides: ["restart_done"],
    },
    delete_package: {
      requires: ["robotIp", "robotPort", "restart_done"],
      resolver: {
        name: "DeleteVrsConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "delete_done" },
      },
      provides: ["delete_done"],
    },
  },
};

const UPDATE_FLAGFILE_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferFlagfileConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    update_config: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "UpdateFlagfileConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "update_done" },
      },
      provides: ["update_done"],
    },
    delete_package: {
      requires: ["robotIp", "robotPort", "update_done"],
      resolver: {
        name: "DeleteFlagfileConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "delete_done" },
      },
      provides: ["delete_done"],
    },
  },
};

const UPDATE_VRS_CONFIG_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteVrsConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const UPDATE_FLAGFILE_CONFIG_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteFlagfileConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const UPDATE_IOT_GATEWAY_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer_config: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "TransferIotGatewayConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    update_config: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "UpdateIotGatewayConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "update_done" },
      },
      provides: ["update_done"],
    },
    reboot: {
      requires: ["robotIp", "robotPort", "update_done"],
      resolver: {
        name: "RebootRobotTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          ignoreFailure: { value: true },
          retryCount: { value: 1 },
        },
        results: { done: "reboot_done" },
      },
      provides: ["reboot_done"],
    },
  },
};

const COLLECT_BLACKBOX_LOGS_DAG: DagDefinition = {
  tasks: {
    fetch_info: {
      requires: ["robotIp", "robotPort", "deviceId"],
      resolver: {
        name: "GetBlackboxDeviceInfoTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          deviceId: "deviceId",
        },
        results: { robotInfo: "robotInfo" },
      },
      provides: ["robotInfo"],
    },
    collect_logs: {
      requires: ["robotInfo", "region", "procList"],
      resolver: {
        name: "CollectBlackboxLogTask",
        params: {
          robotInfo: "robotInfo",
          region: "region",
          procList: "procList",
        },
        results: {
          done: "collect_done",
          deviceId: "collect_deviceId",
          region: "collect_region",
          processNames: "collect_processNames",
          cloudTaskID: "collect_cloudTaskID",
          blackBoxTaskID: "collect_blackBoxTaskID",
          s3Url: "collect_s3Url",
          s3LsCommand: "collect_s3Ls",
          s3CpCommand: "collect_s3Cp",
        },
      },
      provides: [
        "collect_done",
        "collect_deviceId",
        "collect_region",
        "collect_processNames",
        "collect_cloudTaskID",
        "collect_blackBoxTaskID",
        "collect_s3Url",
        "collect_s3Ls",
        "collect_s3Cp",
      ],
    },
  },
};

const DOWNLOAD_ALPHA2_MAP_DAG: DagDefinition = {
  tasks: {
    download: {
      requires: ["robotIp", "robotPort", "localTargetDir"],
      resolver: {
        name: "SshFileDownloadTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          localTargetDir: "localTargetDir",
          remoteFilePath: { value: "/opt/cosmos/map/preview/sketch.zip" },
        },
        results: { done: "download_result" },
      },
      provides: ["download_result"],
    },
  },
};

const BACKUP_CALIBRATION_RESULT_DAG: DagDefinition = {
  tasks: {
    compress: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "SshCommandTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          commandTimeout: { value: 60000 },
          sudo: { value: true },
          sshCommand: {
            value:
              "sh -c 'cd /opt/cosmos/etc/calib/calibration_result; rm -f /tmp/formal_zone_backup.zip; zip -r -q /tmp/formal_zone_backup.zip formal_zone'",
          },
        },
        results: { done: "zip_done" },
      },
      provides: ["zip_done"],
    },
    download: {
      requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "zip_done"],
      resolver: {
        name: "BackupCalibrationResultTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          robotAlias: "robotAlias",
          localTargetDir: "localTargetDir",
        },
        results: { done: "download_result" },
      },
      provides: ["download_result"],
    },
  },
};

const COLLECT_LOGS_WITH_DATA_COLLECTION_DAG: DagDefinition = {
  tasks: {
    collect: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DataCollectionTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "collect_done" },
      },
      provides: ["collect_done"],
    },
    download: {
      requires: ["robotIp", "robotPort", "robotAlias", "localTargetDir", "collect_done"],
      resolver: {
        name: "RobotLogDownloadTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          robotAlias: "robotAlias",
          localTargetDir: "localTargetDir",
          timeout: { value: 120000 },
        },
        results: { done: "download_result" },
      },
      provides: ["download_result"],
    },
    cleanup: {
      requires: ["robotIp", "robotPort", "download_result"],
      resolver: {
        name: "DeleteRobotLogTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "cleanup_done" },
      },
      provides: ["cleanup_done"],
    },
  },
};

const DEPLOY_CALIBRATION_RESULT_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferCalibrationResultTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    deploy: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "DeployCalibrationResultTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "deploy_done" },
      },
      provides: ["deploy_done"],
    },
  },
};

const DEPLOY_CALIBRATION_RESULT_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteCalibrationResultTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const DEPLOY_APPLET_ENGINE_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferAppletEngineConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    deploy: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "DeployAppletEngineConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "deploy_done" },
      },
      provides: ["deploy_done"],
    },
  },
};

const DEPLOY_APPLET_ENGINE_CONFIG_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteAppletEngineConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const INSTALL_APP_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferAppTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    install: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "InstallAppTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "install_done" },
      },
      provides: ["install_done"],
    },
  },
};

const INSTALL_APP_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "CleanupAppTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const INSTALL_DEB_PACKAGE_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferDebPackageTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    install: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "InstallDebPackageTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "install_done" },
      },
      provides: ["install_done"],
    },
  },
};

const INSTALL_DEB_PACKAGE_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "CleanupDebPackageTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const DEPLOY_GGR3_CONFIG_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferGGR3ConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    deploy: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "DeployGGR3ConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "deploy_done" },
      },
      provides: ["deploy_done"],
    },
  },
};

const DEPLOY_GGR3_CONFIG_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteGGR3ConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const INSTALL_DRAGONBALL3_DAG: DagDefinition = {
  tasks: {
    detect_reboot: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "WaitSshReconnectTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          timeout: { value: 600000 },
        },
        results: { done: "reboot_detected" },
      },
      provides: ["reboot_detected"],
    },
    transfer: {
      requires: ["robotIp", "robotPort", "reboot_detected", "artifactId"],
      resolver: {
        name: "TransferDragonball3Task",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    install: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "InstallDragonball3Task",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "install_done" },
      },
      provides: ["install_done"],
    },
    reboot: {
      requires: ["robotIp", "robotPort", "install_done"],
      resolver: {
        name: "RebootRobotTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          ignoreFailure: { value: true },
          retryCount: { value: 1 },
        },
        results: { done: "reboot_done" },
      },
      provides: ["reboot_done"],
    },
  },
};

const INSTALL_DRAGONBALL3_ERROR_DAG: DagDefinition = {
  tasks: {
    error_cleanup: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "DeleteDragonball3Task",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "error_cleanup_done" },
      },
      provides: ["error_cleanup_done"],
    },
  },
};

const INSTALL_BOOSTER_DAG: DagDefinition = {
  tasks: {
    transfer: {
      requires: ["robotIp", "robotPort", "artifactId"],
      resolver: {
        name: "TransferBoosterTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    install: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "InstallBoosterTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "install_done" },
      },
      provides: ["install_done"],
    },
  },
};

const SYNC_TIME_DAG: DagDefinition = {
  tasks: {
    sync: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "SyncTimeTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "sync_done" },
      },
      provides: ["sync_done"],
    },
  },
};

const SHUTDOWN_ROBOTS_DAG: DagDefinition = {
  tasks: {
    shutdown: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "RobotPowerTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          powerAction: { value: "shutdown" },
        },
        results: { done: "shutdown_done" },
      },
      provides: ["shutdown_done"],
    },
  },
};

const REBOOT_ROBOTS_DAG: DagDefinition = {
  tasks: {
    reboot: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "RobotPowerTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          powerAction: { value: "reboot" },
        },
        results: { done: "reboot_done" },
      },
      provides: ["reboot_done"],
    },
  },
};

const SET_THRESHOLDS_DAG: DagDefinition = {
  tasks: {
    setThresholds: {
      requires: [
        "robotIp",
        "robotPort",
        "threshold1",
        "threshold2",
        "threshold3",
        "threshold4",
      ],
      resolver: {
        name: "SetThresholdsTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          threshold1: "threshold1",
          threshold2: "threshold2",
          threshold3: "threshold3",
          threshold4: "threshold4",
        },
        results: { done: "thresholds_set" },
      },
      provides: ["thresholds_set"],
    },
  },
};

const CONFIGURE_ROBOT_NETWORK_DAG: DagDefinition = {
  tasks: {
    configureNetwork: {
      requires: [
        "robotIp",
        "robotPort",
        "securityType",
        "ssid",
        "username",
        "password",
      ],
      resolver: {
        name: "ConfigureRobotNetworkTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          securityType: "securityType",
          ssid: "ssid",
          username: "username",
          password: "password",
        },
        results: {
          done: "network_configured",
          wifiIp: "wifi_ip",
        },
      },
      provides: ["network_configured", "wifi_ip"],
    },
  },
};

const UNINSTALL_L4T_DOWNLOADER_DAG: DagDefinition = {
  tasks: {
    uninstall: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "UninstallL4TDownloaderTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "uninstall_done" },
      },
      provides: ["uninstall_done"],
    },
  },
};

const FIX_BROKEN_PACKAGES_DAG: DagDefinition = {
  tasks: {
    fix: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "FixBrokenPackagesTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "fix_done" },
      },
      provides: ["fix_done"],
    },
  },
};

const FIX_ALPHA19_OTA_DAG: DagDefinition = {
  tasks: {
    detect_reboot: {
      requires: ["robotIp", "robotPort"],
      resolver: {
        name: "WaitSshReconnectTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          timeout: { value: 600000 },
        },
        results: { done: "reboot_detected" },
      },
      provides: ["reboot_detected"],
    },
    transfer: {
      requires: ["robotIp", "robotPort", "reboot_detected", "artifactId"],
      resolver: {
        name: "TransferDragonball3Task",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          artifactId: "artifactId",
        },
        results: { done: "transfer_done" },
      },
      provides: ["transfer_done"],
    },
    install: {
      requires: ["robotIp", "robotPort", "transfer_done"],
      resolver: {
        name: "InstallDragonball3Task",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "install_done" },
      },
      provides: ["install_done"],
    },
    transfer_iot_config: {
      requires: ["robotIp", "robotPort", "install_done"],
      resolver: {
        name: "TransferIotGatewayConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "iot_transfer_done" },
      },
      provides: ["iot_transfer_done"],
    },
    update_iot_config: {
      requires: ["robotIp", "robotPort", "iot_transfer_done"],
      resolver: {
        name: "UpdateIotGatewayConfigTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "iot_update_done" },
      },
      provides: ["iot_update_done"],
    },
    reboot_iot: {
      requires: ["robotIp", "robotPort", "iot_update_done"],
      resolver: {
        name: "RebootRobotTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          ignoreFailure: { value: true },
          retryCount: { value: 1 },
        },
        results: { done: "iot_reboot_done" },
      },
      provides: ["iot_reboot_done"],
    },
    wait_reconnect_iot: {
      requires: ["robotIp", "robotPort", "iot_reboot_done"],
      resolver: {
        name: "WaitSshReconnectTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          timeout: { value: 600000 },
        },
        results: { done: "iot_reconnect_done" },
      },
      provides: ["iot_reconnect_done"],
    },
    sleep_3min: {
      requires: ["iot_reconnect_done"],
      resolver: {
        name: "SleepTask",
        params: {
          sleepMs: { value: 180000 },
        },
        results: { done: "iot_sleep_done" },
      },
      provides: ["iot_sleep_done"],
    },
    fix: {
      requires: ["robotIp", "robotPort", "iot_sleep_done"],
      resolver: {
        name: "FixBrokenPackagesTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "fix_done" },
      },
      provides: ["fix_done"],
    },
    sync_time: {
      requires: ["robotIp", "robotPort", "fix_done"],
      resolver: {
        name: "SyncTimeTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "sync_done" },
      },
      provides: ["sync_done"],
    },
    uninstall_l4t: {
      requires: ["robotIp", "robotPort", "sync_done"],
      resolver: {
        name: "UninstallL4TDownloaderTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
        },
        results: { done: "uninstall_done" },
      },
      provides: ["uninstall_done"],
    },
    reboot: {
      requires: ["robotIp", "robotPort", "uninstall_done"],
      resolver: {
        name: "RebootRobotTask",
        params: {
          robotIp: "robotIp",
          robotPort: "robotPort",
          ignoreFailure: { value: true },
          retryCount: { value: 1 },
        },
        results: { done: "reboot_done" },
      },
      provides: ["reboot_done"],
    },
  },
};

const BLACKBOX_PROCESS_LIST: string[] = [
  "cosmos_update_engine",
  "assisted_teleops",
  "charging_external_device",
  "cleaning_external_device",
  "emergency_stop_device",
  "handle_device",
  "holter",
  "lifting_external_device",
  "motion_controller_server",
  "solorc",
  "gadgetman",
  "vrs",
  "algorithm",
];

export const TASK_REGISTRY: TaskRegistry = {
  version: "1.0.0",
  taskTypes: [
    {
      type: "upgrade-bup",
      name: "Upgrade BUP",
      description: "Upgrade the BUP firmware on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to upgrade BUP firmware.",
      },
      dag: UPGRADE_BUP_DAG,
      expectedResults: ["cleanup_done"],
      errorDag: UPGRADE_BUP_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Artifact file",
          required: true,
        },
        expectedVersion: {
          type: "text",
          label: "Expected version",
          required: true,
        },
      },
    },
    {
      type: "movebase-disk-cleanup",
      name: "Movebase Disk Cleanup",
      description: "Clean residual disk files after Alpha2 Movebase upgrades.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more Alpha2 Movebase robots that require post-upgrade disk cleanup.",
      },
      dag: MOVEBASE_DISK_CLEANUP_DAG,
      expectedResults: ["cleanup_done"],
      params: {
        cleanUserHomes: {
          type: "checkbox",
          label: "Clean /home/developer and /home/factory user-generated files",
          required: true,
          defaultValue: "false",
          description:
            "Disabled by default because home directories may contain FAE or factory files that require confirmation before removal.",
        },
      },
    },
    {
      type: "upgrade-movebase",
      name: "Upgrade Movebase",
      description: "Upgrade the Movebase software on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to upgrade Movebase software.",
      },
      dag: UPGRADE_MOVEBASE_DAG,
      expectedResults: ["cleanup_done"],
      errorDag: UPGRADE_MOVEBASE_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Artifact file",
          required: true,
        },
        expectedVersion: {
          type: "text",
          label: "Expected version",
          required: true,
        },
      },
    },
    {
      type: "upgrade-movebase-ae-fix",
      name: "Upgrade Movebase (AE Fix)",
      description:
        "Upgrade Movebase on robots whose cosmos-applet-engine (AE) version mismatches the installed Movebase metadata. Clears the stale Movebase/AE dependency state before running the offline installer.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots with a mismatched cosmos-applet-engine (AE) version to upgrade Movebase software.",
      },
      dag: UPGRADE_MOVEBASE_AE_FIX_DAG,
      expectedResults: ["cleanup_done"],
      errorDag: UPGRADE_MOVEBASE_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Movebase offline package (.zip)",
          required: true,
        },
        expectedVersion: {
          type: "text",
          label: "Expected Movebase version",
          required: true,
        },
      },
    },
    {
      type: "upgrade-alpha19-movebase",
      name: "Upgrade Alpha1.9 Movebase",
      description: "Upgrade the Alpha1.9 Movebase software on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more Alpha1.9 target robots to upgrade Movebase software.",
      },
      dag: UPGRADE_ALPHA19_MOVEBASE_DAG,
      expectedResults: ["cleanup_done"],
      errorDag: UPGRADE_MOVEBASE_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Alpha1.9 Movebase package (.zip)",
          required: true,
        },
        expectedVersion: {
          type: "text",
          label: "Expected version",
          required: true,
        },
      },
    },
    {
      type: "apply-alpha2-map",
      name: "Apply Alpha2 Map",
      description: "Apply an Alpha2 format map package to selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to apply the Alpha2 map.",
      },
      dag: APPLY_ALPHA2_MAP_DAG,
      expectedResults: ["wait_done"],
      errorDag: APPLY_ALPHA2_MAP_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Artifact file",
          required: true,
        },
      },
    },
    {
      type: "update-iot-gateway-config",
      name: "Update IoT Gateway Config",
      description: "Update iot-gateway configuration and restart related services on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to update iot-gateway configuration.",
      },
      dag: UPDATE_IOT_GATEWAY_CONFIG_DAG,
      expectedResults: ["reboot_done"],
      params: {},
    },
    {
      type: "collect-blackbox-logs",
      name: "Collect BlackBox Logs",
      description:
        "Trigger BlackBox log collection for selected robots or manually entered Thing IDs and obtain the S3 download link.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots (their Thing ID is read over SSH), and/or enter robot Thing IDs manually (used directly without SSH).",
      },
      manualDeviceIdInput: true,
      dag: COLLECT_BLACKBOX_LOGS_DAG,
      expectedResults: [
        "collect_done",
        "collect_deviceId",
        "collect_region",
        "collect_processNames",
        "collect_cloudTaskID",
        "collect_blackBoxTaskID",
        "collect_s3Url",
        "collect_s3Ls",
        "collect_s3Cp",
      ],
      params: {
        region: {
          type: "select",
          label: "Region",
          required: true,
          defaultValue: "cn",
          description:
            "Robot cloud region. cn for mainland China, ap for overseas.",
          options: ["cn", "ap"],
        },
        procList: {
          type: "multiselect",
          label: "Processes",
          required: true,
          description:
            "Select one or more robot processes whose logs should be collected.",
          options: BLACKBOX_PROCESS_LIST,
        },
      },
    },
    {
      type: "download-alpha2-map",
      name: "Download Alpha2 Map",
      description: "Download the Alpha2 map package from the selected robot to a local directory.",
      robotSelection: {
        mode: "single",
        description:
          "Select one target robot to download the map package from.",
      },
      dag: DOWNLOAD_ALPHA2_MAP_DAG,
      expectedResults: ["download_result"],
      params: {
        localTargetDir: {
          type: "text",
          label: "Local target directory",
          required: true,
          defaultValue: "/tmp",
          description:
            "Directory on this machine where map.zip will be saved.",
        },
      },
    },
    {
      type: "backup-calibration-result",
      name: "Backup Calibration Result",
      description:
        "Backup the calibration_result/formal_zone directory from the selected robots to a local directory.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to back up their calibration result.",
      },
      dag: BACKUP_CALIBRATION_RESULT_DAG,
      expectedResults: ["download_result"],
      params: {
        localTargetDir: {
          type: "text",
          label: "Local target directory",
          required: true,
          defaultValue: "/tmp",
          description:
            "Directory on this machine where <robot alias>_formal_zone.zip will be saved.",
        },
      },
    },
    {
      type: "collect-logs-with-data-collection",
      name: "Collect Logs with data_collection",
      description:
        "Collect logs on the selected robots, download them to a local directory, then remove the log archive from the robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to collect logs from.",
      },
      dag: COLLECT_LOGS_WITH_DATA_COLLECTION_DAG,
      expectedResults: ["cleanup_done"],
      params: {
        localTargetDir: {
          type: "text",
          label: "Local target directory",
          required: true,
          defaultValue: "/tmp",
          description:
            "Directory on this machine where <robot alias>_log.zip will be saved.",
        },
      },
    },
    {
      type: "deploy-calibration-result",
      name: "Deploy Calibration Result",
      description: "Apply the backed-up calibration result file.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to deploy the calibration result package.",
      },
      dag: DEPLOY_CALIBRATION_RESULT_DAG,
      expectedResults: ["deploy_done"],
      errorDag: DEPLOY_CALIBRATION_RESULT_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Calibration result package",
          required: true,
        },
      },
    },
    {
      type: "deploy-applet-engine-config",
      name: "Deploy AppletEngine Config",
      description:
        "Deploy an AppletEngine config package to /opt/cosmos/bin/applet-engine and restart the AppletEngine service.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to deploy the AppletEngine config package.",
      },
      dag: DEPLOY_APPLET_ENGINE_CONFIG_DAG,
      expectedResults: ["deploy_done"],
      errorDag: DEPLOY_APPLET_ENGINE_CONFIG_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "AppletEngine config package",
          required: true,
        },
      },
    },
    {
      type: "install-app",
      name: "Install App",
      description: "Install or upgrade an app on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to install the app.",
      },
      dag: INSTALL_APP_DAG,
      expectedResults: ["install_done"],
      errorDag: INSTALL_APP_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Artifact file",
          required: true,
        },
      },
    },
    {
      type: "install-deb-package",
      name: "Install Deb Package",
      description:
        "Install or upgrade a local .deb package on selected robots and mark it as manually installed.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to install the .deb package.",
      },
      dag: INSTALL_DEB_PACKAGE_DAG,
      expectedResults: ["install_done"],
      errorDag: INSTALL_DEB_PACKAGE_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Deb package (.deb)",
          required: true,
          description:
            "Select the .deb package to install. Existing configuration files are preserved when dpkg reports a conffile conflict.",
        },
      },
    },
    {
      type: "deploy-ggr3-config",
      name: "Deploy GGR3 Config",
      description:
        "Upload a GGR3 config package to the robot, extract it, and push it to the Android target directory via ADB.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to deploy the GGR3 config package.",
      },
      dag: DEPLOY_GGR3_CONFIG_DAG,
      expectedResults: ["deploy_done"],
      errorDag: DEPLOY_GGR3_CONFIG_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "GGR3 Config Package",
          required: true,
        },
      },
    },
    {
      type: "install-dragonball3",
      name: "Install Dragonball3 firmware",
      description:
        "Reinstall the dragonball3 firmware on selected robots. The task waits for a manual robot reboot, then transfers, installs, and triggers another reboot.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to reinstall the dragonball3 firmware.",
      },
      dag: INSTALL_DRAGONBALL3_DAG,
      expectedResults: ["reboot_done"],
      errorDag: INSTALL_DRAGONBALL3_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Dragonball3 firmware package (.deb)",
          required: true,
        },
      },
    },
    {
      type: "install-booster",
      name: "Install Minimal System (Booster)",
      description:
        "Install the Booster minimal system on selected robots: upload the zip package, unzip it into /tmp/ota and run install_booster.sh with sudo.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to install the Booster minimal system.",
      },
      dag: INSTALL_BOOSTER_DAG,
      expectedResults: ["install_done"],
      params: {
        artifactId: {
          type: "artifact",
          label: "Booster package (.zip)",
          required: true,
        },
      },
    },
    {
      type: "sync-time",
      name: "Sync Time",
      description: "Synchronize robot system time with the current PC time.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to synchronize their system time.",
      },
      dag: SYNC_TIME_DAG,
      expectedResults: ["sync_done"],
      params: {},
    },
    {
      type: "shutdown-robots",
      name: "Shutdown Robots",
      description:
        "Send a shutdown command to the selected robots through the bootstrapper D-Bus interface.",
      robotSelection: {
        mode: "multiple",
        description: "Select one or more target robots to shut down.",
      },
      dag: SHUTDOWN_ROBOTS_DAG,
      expectedResults: ["shutdown_done"],
      params: {},
    },
    {
      type: "reboot-robots",
      name: "Reboot Robots",
      description:
        "Restart the selected robots by running sudo reboot over SSH.",
      robotSelection: {
        mode: "multiple",
        description: "Select one or more target robots to reboot.",
      },
      dag: REBOOT_ROBOTS_DAG,
      expectedResults: ["reboot_done"],
      params: {},
    },
    {
      type: "set-thresholds",
      name: "Set Charging Thresholds",
      description:
        "Set the four charging thresholds on selected robots, then read them back to verify the update.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to update charging thresholds.",
      },
      dag: SET_THRESHOLDS_DAG,
      expectedResults: ["thresholds_set"],
      params: {
        threshold1: {
          type: "number",
          label: "Threshold 1 — Request Charging (%)",
          description:
            "Ask the cloud for permission to charge; if no reply within 30s, start charging.",
          required: true,
        },
        threshold2: {
          type: "number",
          label: "Threshold 2 — Battery Too Low (%)",
          description:
            "Battery too low: finish the current order, then charge immediately.",
          required: true,
        },
        threshold3: {
          type: "number",
          label: "Threshold 3 — Charging Sufficient (%)",
          description:
            "Charging sufficient: request to stop charging and resume work.",
          required: true,
        },
        threshold4: {
          type: "number",
          label: "Threshold 4 — Fully Charged (%)",
          description: "Fully charged: stop charging.",
          required: true,
        },
      },
    },
    {
      type: "uninstall-l4t-downloader",
      name: "Uninstall L4TDownloader",
      description:
        "Completely remove the l4t-downloader package and its configuration files from selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to uninstall l4t-downloader.",
      },
      dag: UNINSTALL_L4T_DOWNLOADER_DAG,
      expectedResults: ["uninstall_done"],
      params: {},
    },
    {
      type: "fix-broken-packages",
      name: "Fix Broken Packages",
      description:
        "Fix interrupted or broken dpkg/apt package installations on selected robots.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to fix broken packages.",
      },
      dag: FIX_BROKEN_PACKAGES_DAG,
      expectedResults: ["fix_done"],
      params: {},
    },
    {
      type: "fix-alpha19-ota",
      name: "Fix Alpha1.9 OTA Environment",
      description:
        "Repair the Alpha1.9 OTA environment by fixing broken packages, reinstalling dragonball3 firmware, updating iot-gateway configuration, syncing time, and removing l4t-downloader.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more Alpha1.9 target robots to repair the OTA environment.",
      },
      dag: FIX_ALPHA19_OTA_DAG,
      expectedResults: ["reboot_done"],
      errorDag: INSTALL_DRAGONBALL3_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Dragonball3 firmware package (.deb)",
          required: true,
        },
      },
    },
    {
      type: "update-algorithm-config",
      name: "Update Algorithm Config",
      description:
        "Update the algorithm config package on selected robots and deploy it to /opt/cosmos/etc/rdconf/config_tree.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to update the algorithm config.",
      },
      dag: UPDATE_ALGORITHM_CONFIG_DAG,
      expectedResults: ["delete_done"],
      errorDag: UPDATE_ALGORITHM_CONFIG_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Algorithm config package",
          required: true,
        },
      },
    },
    {
      type: "update-vrs-config",
      name: "Update VRS Config",
      description:
        "Update the VRS config package on selected robots, deploy it to /opt/cosmos/usr/vrs, and restart cosmos-vrs.service.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to update the VRS config.",
      },
      dag: UPDATE_VRS_CONFIG_DAG,
      expectedResults: ["delete_done"],
      errorDag: UPDATE_VRS_CONFIG_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "VRS config package",
          required: true,
        },
      },
    },
    {
      type: "update-flagfile-config",
      name: "Update Flagfile Config",
      description:
        "Update the flagfile config package on selected robots and deploy it to /opt/cosmos/etc/rdconf/destiny_box.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to update the flagfile config.",
      },
      dag: UPDATE_FLAGFILE_CONFIG_DAG,
      expectedResults: ["delete_done"],
      errorDag: UPDATE_FLAGFILE_CONFIG_ERROR_DAG,
      params: {
        artifactId: {
          type: "artifact",
          label: "Flagfile config package",
          required: true,
        },
      },
    },
    {
      type: "configure-robot-network",
      name: "Configure Robot Network",
      description:
        "Configure selected Linux robots to connect to a Wi-Fi network via NetworkManager (nmcli) and read back each robot's new IPv4 address.",
      robotSelection: {
        mode: "multiple",
        description:
          "Select one or more target robots to configure Wi-Fi network.",
      },
      dag: CONFIGURE_ROBOT_NETWORK_DAG,
      expectedResults: ["network_configured", "wifi_ip"],
      params: {
        securityType: {
          type: "select",
          label: "Security Type",
          description: "SSID security type.",
          required: true,
          options: [
            { label: "WPA/WPA2-Personal (PSK)", value: "wpa-psk" },
            { label: "WPA3-Personal (SAE)", value: "wpa3-sae" },
            { label: "WPA/WPA2-Enterprise (PEAP)", value: "wpa-eap" },
            { label: "Open (No encryption)", value: "open" },
          ],
        },
        ssid: {
          type: "text",
          label: "SSID",
          description: "Target Wi-Fi network name.",
          required: true,
        },
        username: {
          type: "text",
          label: "Username",
          description: "802.1X identity for WPA/WPA2-Enterprise (PEAP).",
          required: true,
          visibleWhen: { param: "securityType", values: ["wpa-eap"] },
        },
        password: {
          type: "password",
          label: "Password",
          description: "Wi-Fi or 802.1X password.",
          required: true,
          visibleWhen: {
            param: "securityType",
            values: ["wpa-psk", "wpa3-sae", "wpa-eap"],
          },
        },
      },
    },
  ],
};

export function getTaskTypeDefinition(
  type: string
): TaskTypeDefinition | undefined {
  return TASK_REGISTRY.taskTypes.find((t) => t.type === type);
}

export function getTaskTypeDefinitions(): TaskTypeDefinition[] {
  return TASK_REGISTRY.taskTypes;
}

export function parseTaskRegistry(data: unknown): TaskRegistry {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid task registry: expected object");
  }
  const obj = data as Record<string, unknown>;
  if (typeof obj.version !== "string") {
    throw new Error("Invalid task registry: version must be a string");
  }
  if (!Array.isArray(obj.taskTypes)) {
    throw new Error("Invalid task registry: taskTypes must be an array");
  }
  for (const tt of obj.taskTypes) {
    if (!tt || typeof tt !== "object") {
      throw new Error("Invalid task registry: each taskType must be an object");
    }
    const task = tt as Record<string, unknown>;
    if (typeof task.type !== "string") {
      throw new Error("Invalid task registry: taskType.type must be a string");
    }
    if (typeof task.name !== "string") {
      throw new Error("Invalid task registry: taskType.name must be a string");
    }
    if (!task.dag || typeof task.dag !== "object") {
      throw new Error(
        `Invalid task registry: taskType ${task.type} dag must be an object`
      );
    }
    if (!Array.isArray(task.expectedResults)) {
      throw new Error(
        `Invalid task registry: taskType ${task.type} expectedResults must be an array`
      );
    }
    if (!task.robotSelection || typeof task.robotSelection !== "object") {
      throw new Error(
        `Invalid task registry: taskType ${task.type} robotSelection must be an object`
      );
    }
    const rs = task.robotSelection as Record<string, unknown>;
    if (rs.mode !== "single" && rs.mode !== "multiple") {
      throw new Error(
        `Invalid task registry: taskType ${task.type} robotSelection.mode must be "single" or "multiple"`
      );
    }
  }
  return data as TaskRegistry;
}
