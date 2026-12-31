import type { ValueMap } from "flowed";
import {
  ConfigureRobotNetworkTask,
  parseRobotNetworkConfig,
  WIFI_RESULT_IFACE_PREFIX,
  WIFI_RESULT_IP_PREFIX,
} from "../real/configureRobotNetworkTask.js";

export const MOCK_WIFI_IP = "192.168.1.50";
export const MOCK_WIFI_INTERFACE = "wlan0";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockConfigureRobotNetworkTask extends ConfigureRobotNetworkTask {
  protected override async onExec(params: ValueMap): Promise<ValueMap> {
    const config = parseRobotNetworkConfig(params);
    const logFields = {
      ssid: config.ssid,
      securityType: config.securityType,
      interface: MOCK_WIFI_INTERFACE,
      wifiIp: MOCK_WIFI_IP,
    };

    this.log.info(logFields, "Simulating robot network configuration (mock)");

    await sleep(1000);

    this.log.info(logFields, "Robot network configured (mock)");

    return {
      done: true,
      success: true,
      stdout: `${WIFI_RESULT_IFACE_PREFIX}${MOCK_WIFI_INTERFACE}\n${WIFI_RESULT_IP_PREFIX}${MOCK_WIFI_IP}\n`,
      stderr: "",
      exitCode: 0,
      wifiIp: MOCK_WIFI_IP,
      wifiInterface: MOCK_WIFI_INTERFACE,
      ssid: config.ssid,
      securityType: config.securityType,
    };
  }
}
