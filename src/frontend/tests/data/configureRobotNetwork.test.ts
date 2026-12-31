import { describe, expect, it } from "vitest";
import {
  TASK_REGISTRY,
  getTaskParamOption,
  isParamVisible,
  type TaskTypeDefinition,
} from "../../src/data/taskRegistry";
import {
  extractWifiIpResult,
  isCopyable,
} from "../../src/components/tasks/TasksView";
import type { TaskDefinition } from "../../src/types/task";

function findConfigureRobotNetworkDefinition(): TaskTypeDefinition {
  const def = TASK_REGISTRY.taskTypes.find(
    (taskType) => taskType.type === "configure-robot-network"
  );
  expect(def).toBeDefined();
  return def!;
}

describe("TASK_REGISTRY - Configure Robot Network", () => {
  it("TC-UNIT-FE-CRN-001: registers configure-robot-network metadata and DAG", () => {
    const def = findConfigureRobotNetworkDefinition();

    expect(def.name).toBe("Configure Robot Network");
    expect(def.robotSelection.mode).toBe("multiple");
    expect(def.manualDeviceIdInput).toBeUndefined();
    expect(def.expectedResults).toEqual(["network_configured", "wifi_ip"]);

    expect(def.params.securityType).toMatchObject({
      type: "select",
      label: "Security Type",
      required: true,
    });
    expect((def.params.securityType.options ?? []).map(getTaskParamOption)).toEqual([
      { label: "WPA/WPA2-Personal (PSK)", value: "wpa-psk" },
      { label: "WPA3-Personal (SAE)", value: "wpa3-sae" },
      { label: "WPA/WPA2-Enterprise (PEAP)", value: "wpa-eap" },
      { label: "Open (No encryption)", value: "open" },
    ]);

    expect(def.params.ssid).toMatchObject({
      type: "text",
      label: "SSID",
      required: true,
    });
    expect(def.params.username).toMatchObject({
      type: "text",
      required: true,
      visibleWhen: { param: "securityType", values: ["wpa-eap"] },
    });
    expect(def.params.password).toMatchObject({
      type: "password",
      required: true,
      visibleWhen: {
        param: "securityType",
        values: ["wpa-psk", "wpa3-sae", "wpa-eap"],
      },
    });

    const tasks = def.dag.tasks;
    expect(Object.keys(tasks)).toEqual(["configureNetwork"]);
    expect(tasks.configureNetwork.requires).toEqual([
      "robotIp",
      "robotPort",
      "securityType",
      "ssid",
      "username",
      "password",
    ]);
    expect(tasks.configureNetwork.resolver.name).toBe("ConfigureRobotNetworkTask");
    expect(tasks.configureNetwork.resolver.params).toEqual({
      robotIp: "robotIp",
      robotPort: "robotPort",
      securityType: "securityType",
      ssid: "ssid",
      username: "username",
      password: "password",
    });
    expect(tasks.configureNetwork.resolver.results).toEqual({
      done: "network_configured",
      wifiIp: "wifi_ip",
    });
    expect(tasks.configureNetwork.provides).toEqual([
      "network_configured",
      "wifi_ip",
    ]);
    expect(def.errorDag).toBeUndefined();
  });

  it("TC-UNIT-FE-CRN-001b: conditional visibility metadata matches security types", () => {
    const def = findConfigureRobotNetworkDefinition();
    const { username, password } = def.params;

    expect(isParamVisible(username, { securityType: "wpa-psk" })).toBe(false);
    expect(isParamVisible(username, { securityType: "wpa3-sae" })).toBe(false);
    expect(isParamVisible(username, { securityType: "wpa-eap" })).toBe(true);
    expect(isParamVisible(username, { securityType: "open" })).toBe(false);

    expect(isParamVisible(password, { securityType: "wpa-psk" })).toBe(true);
    expect(isParamVisible(password, { securityType: "wpa3-sae" })).toBe(true);
    expect(isParamVisible(password, { securityType: "wpa-eap" })).toBe(true);
    expect(isParamVisible(password, { securityType: "open" })).toBe(false);
    expect(isParamVisible(password, {})).toBe(false);
    expect(isParamVisible(def.params.ssid, {})).toBe(true);
  });

  it("TC-UNIT-FE-CRN-003: extracts and recognizes copyable Wi-Fi IPv4 results", () => {
    const fromTaskResults = {
      taskResults: { configureNetwork: { done: true, wifiIp: "192.168.1.50" } },
    } as unknown as TaskDefinition;
    expect(extractWifiIpResult(fromTaskResults)).toBe("192.168.1.50");

    const fromResults = {
      results: { network_configured: true, wifi_ip: "10.0.0.8" },
    } as unknown as TaskDefinition;
    expect(extractWifiIpResult(fromResults)).toBe("10.0.0.8");

    const invalid = {
      taskResults: { configureNetwork: { wifiIp: "not-an-ip" } },
      results: { wifi_ip: "999.1.1.1" },
    } as unknown as TaskDefinition;
    expect(extractWifiIpResult(invalid)).toBeNull();

    expect(isCopyable("192.168.1.50")).toBe(true);
    expect(isCopyable("s3://bucket/logs.zip")).toBe(true);
    expect(isCopyable("not-an-ip")).toBe(false);
  });
});
