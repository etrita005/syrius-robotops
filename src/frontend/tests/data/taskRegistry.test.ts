import { describe, expect, it } from "vitest";
import { TASK_REGISTRY } from "../../src/data/taskRegistry";

function findDeployCalibrationDefinition() {
  const def = TASK_REGISTRY.taskTypes.find(
    (taskType) => taskType.type === "deploy-calibration-result",
  );
  expect(def).toBeDefined();
  return def!;
}

describe("TASK_REGISTRY - Deploy Calibration Result", () => {
  it("TC-UNIT-FE-DEPLOY-CALIB-001: registers deploy-calibration-result with multi-robot selection and artifact input", () => {
    const def = findDeployCalibrationDefinition();

    expect(def.name).toBe("Deploy Calibration Result");
    expect(def.robotSelection.mode).toBe("multiple");
    expect(def.params.artifactId).toMatchObject({
      type: "artifact",
      label: "Calibration result package",
      required: true,
    });
    expect(def.expectedResults).toEqual(["deploy_done"]);
  });

  it("TC-UNIT-FE-DEPLOY-CALIB-002: transfer to deploy DAG and error cleanup DAG are wired correctly", () => {
    const def = findDeployCalibrationDefinition();
    const tasks = def.dag.tasks;

    expect(Object.keys(tasks).sort()).toEqual(["deploy", "transfer"]);

    expect(tasks.transfer.requires).toEqual(["robotIp", "robotPort", "artifactId"]);
    expect(tasks.transfer.resolver.name).toBe("TransferCalibrationResultTask");
    expect(tasks.transfer.resolver.params.artifactId).toBe("artifactId");
    expect(tasks.transfer.resolver.results.done).toBe("transfer_done");
    expect(tasks.transfer.provides).toEqual(["transfer_done"]);

    expect(tasks.deploy.requires).toEqual(["robotIp", "robotPort", "transfer_done"]);
    expect(tasks.deploy.resolver.name).toBe("DeployCalibrationResultTask");
    expect(tasks.deploy.resolver.results.done).toBe("deploy_done");
    expect(tasks.deploy.provides).toEqual(["deploy_done"]);

    const errorTasks = def.errorDag?.tasks ?? {};
    expect(Object.keys(errorTasks)).toEqual(["error_cleanup"]);
    expect(errorTasks.error_cleanup.resolver.name).toBe("DeleteCalibrationResultTask");
    expect(errorTasks.error_cleanup.provides).toEqual(["error_cleanup_done"]);
  });

  it("TC-UNIT-FE-DEPLOY-CALIB-003: all task type identifiers are unique", () => {
    const types = TASK_REGISTRY.taskTypes.map((taskType) => taskType.type);
    expect(new Set(types).size).toBe(types.length);
  });
});

describe("TASK_REGISTRY - Upgrade Movebase (AE Fix)", () => {
  function findAeFixDefinition() {
    const def = TASK_REGISTRY.taskTypes.find(
      (taskType) => taskType.type === "upgrade-movebase-ae-fix",
    );
    expect(def).toBeDefined();
    return def!;
  }

  it("TC-UNIT-FE-MBAE-001: registers upgrade-movebase-ae-fix with multi-robot selection and artifact input", () => {
    const def = findAeFixDefinition();

    expect(def.name).toBe("Upgrade Movebase (AE Fix)");
    expect(def.robotSelection.mode).toBe("multiple");
    expect(def.params.artifactId).toMatchObject({
      type: "artifact",
      label: "Movebase offline package (.zip)",
      required: true,
    });
    expect(def.params.expectedVersion).toMatchObject({
      type: "text",
      label: "Expected Movebase version",
      required: true,
    });
    expect(def.expectedResults).toEqual(["cleanup_done"]);
  });

  it("TC-UNIT-FE-MBAE-002: wires transfer to UpgradeMovebaseAeFixTask and shares error cleanup DAG", () => {
    const def = findAeFixDefinition();
    const tasks = def.dag.tasks;

    expect(tasks.transfer.resolver.name).toBe("TransferMovebaseTask");
    expect(tasks.upgrade.resolver.name).toBe("UpgradeMovebaseAeFixTask");
    expect(tasks.upgrade.requires).toEqual(["robotIp", "robotPort", "transfer_done"]);
    expect(tasks.cleanup.resolver.name).toBe("DeleteMovebaseTask");

    const errorTasks = def.errorDag?.tasks ?? {};
    expect(Object.keys(errorTasks)).toEqual(["error_cleanup"]);
    expect(errorTasks.error_cleanup.resolver.name).toBe("DeleteMovebaseTask");
    expect(errorTasks.error_cleanup.provides).toEqual(["error_cleanup_done"]);
  });
});
