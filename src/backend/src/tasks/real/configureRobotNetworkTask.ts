import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

export const ROBOT_NETWORK_SECURITY_TYPES = [
  "wpa-psk",
  "wpa3-sae",
  "wpa-eap",
  "open",
] as const;

export type RobotNetworkSecurityType =
  (typeof ROBOT_NETWORK_SECURITY_TYPES)[number];

export const WIFI_CONNECTION_NAME = "robotops-wifi";
export const WIFI_CONNECT_WAIT_SECONDS = 60;
export const WIFI_IP_POLL_ATTEMPTS = 15;
export const WIFI_COMMAND_TIMEOUT_MS = 120000;
export const WIFI_RESULT_IFACE_PREFIX = "ROBOTOPS_WIFI_IFACE=";
export const WIFI_RESULT_IP_PREFIX = "ROBOTOPS_WIFI_IP=";

export interface RobotNetworkConfig {
  securityType: RobotNetworkSecurityType;
  ssid: string;
  username?: string;
  password?: string;
}

export interface RobotNetworkCommandOutput {
  wifiInterface: string;
  wifiIp: string;
}

const SECURITY_TYPE_SET = new Set<string>(ROBOT_NETWORK_SECURITY_TYPES);
const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isValidIpv4(value: string): boolean {
  const match = IPV4_REGEX.exec(value);
  if (!match) {
    return false;
  }
  return match.slice(1).every((part) => Number(part) <= 255);
}

function readStringParam(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseRobotNetworkConfig(params: ValueMap): RobotNetworkConfig {
  const securityType = readStringParam(params.securityType).trim();
  if (!SECURITY_TYPE_SET.has(securityType)) {
    throw new Error(
      `Unsupported securityType ${JSON.stringify(securityType)}. Expected one of: ${ROBOT_NETWORK_SECURITY_TYPES.join(", ")}.`
    );
  }

  const ssid = readStringParam(params.ssid);
  if (ssid.length === 0) {
    throw new Error("ssid is required.");
  }

  const username = readStringParam(params.username);
  const password = readStringParam(params.password);

  if (securityType === "wpa-psk" || securityType === "wpa3-sae") {
    if (password.length === 0) {
      throw new Error(`password is required for ${securityType}.`);
    }
  }

  if (securityType === "wpa-eap") {
    if (username.length === 0) {
      throw new Error("username is required for wpa-eap.");
    }
    if (password.length === 0) {
      throw new Error("password is required for wpa-eap.");
    }
  }

  return {
    securityType: securityType as RobotNetworkSecurityType,
    ssid,
    username: securityType === "wpa-eap" ? username : undefined,
    password: securityType === "open" ? undefined : password,
  };
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function buildSecurityModifyArgs(config: RobotNetworkConfig): string[] {
  switch (config.securityType) {
    case "wpa-psk":
      return [
        "wifi-sec.key-mgmt",
        "wpa-psk",
        "wifi-sec.psk",
        shellQuote(config.password ?? ""),
      ];
    case "wpa3-sae":
      return [
        "wifi-sec.key-mgmt",
        "sae",
        "wifi-sec.psk",
        shellQuote(config.password ?? ""),
      ];
    case "wpa-eap":
      return [
        "wifi-sec.key-mgmt",
        "wpa-eap",
        "802-1x.eap",
        "peap",
        "802-1x.identity",
        shellQuote(config.username ?? ""),
        "802-1x.password",
        shellQuote(config.password ?? ""),
        "802-1x.phase2-auth",
        "mschapv2",
      ];
    case "open":
      return [];
  }
}

export function buildConfigureNetworkScript(config: RobotNetworkConfig): string {
  const connectionName = shellQuote(WIFI_CONNECTION_NAME);
  const lines: string[] = [
    'IFACE=$(nmcli -t -f DEVICE,TYPE device 2>/dev/null | awk -F: \'$2 == "wifi" { print $1; exit }\')',
    'if [ -z "$IFACE" ]; then',
    "  echo 'No Wi-Fi interface found.' >&2",
    "  exit 1",
    "fi",
    "if ! command -v nmcli >/dev/null 2>&1; then",
    "  echo 'nmcli is not available on the robot.' >&2",
    "  exit 1",
    "fi",
    "nmcli radio wifi on >/dev/null 2>&1 || true",
    'nmcli device wifi rescan ifname "$IFACE" >/dev/null 2>&1 || true',
    "sleep 2",
    `nmcli connection delete id ${connectionName} >/dev/null 2>&1 || true`,
    `if ! nmcli connection add type wifi con-name ${connectionName} ifname "$IFACE" ssid ${shellQuote(config.ssid)}; then`,
    "  echo 'Failed to create Wi-Fi connection profile.' >&2",
    "  exit 1",
    "fi",
  ];

  const modifyArgs = buildSecurityModifyArgs(config);
  if (modifyArgs.length > 0) {
    lines.push(
      `if ! nmcli connection modify ${connectionName} ${modifyArgs.join(" ")}; then`,
      "  echo 'Failed to apply Wi-Fi security settings.' >&2",
      "  exit 1",
      "fi"
    );
  }

  lines.push(
    `if ! nmcli -w ${WIFI_CONNECT_WAIT_SECONDS} connection up ${connectionName}; then`,
    "  echo 'Failed to connect to the Wi-Fi network.' >&2",
    "  exit 1",
    "fi",
    'ACTIVE_CONNECTION=$(nmcli -g GENERAL.CONNECTION device show "$IFACE" 2>/dev/null | head -n 1)',
    'ACTIVE_SSID_RAW=$(nmcli -g 802-11-wireless.ssid connection show "$ACTIVE_CONNECTION" 2>/dev/null | head -n 1)',
    `ACTIVE_SSID=$(printf '%s' "$ACTIVE_SSID_RAW" | sed 's/\\\\\\\\/\\\\/g; s/\\\\:/:/g')`,
    `if [ "$ACTIVE_CONNECTION" != ${connectionName} ] || [ "$ACTIVE_SSID" != ${shellQuote(config.ssid)} ]; then`,
    "  echo 'Connected Wi-Fi SSID does not match the configured SSID.' >&2",
    "  exit 1",
    "fi",
    'IP=""',
    "i=0",
    `while [ "$i" -lt ${WIFI_IP_POLL_ATTEMPTS} ]; do`,
    '  IP=$(ip -4 -o addr show dev "$IFACE" scope global 2>/dev/null | awk \'{ print $4 }\' | cut -d/ -f 1 | head -n 1)',
    '  if [ -z "$IP" ]; then',
    '    IP=$(nmcli -g IP4.ADDRESS device show "$IFACE" 2>/dev/null | head -n 1 | cut -d/ -f 1)',
    "  fi",
    '  if [ -n "$IP" ]; then break; fi',
    "  sleep 1",
    "  i=$((i + 1))",
    "done",
    'if [ -z "$IP" ]; then',
    "  echo 'Connected but no IPv4 address was assigned.' >&2",
    "  exit 1",
    "fi",
    `echo "${WIFI_RESULT_IFACE_PREFIX}$IFACE"`,
    `echo "${WIFI_RESULT_IP_PREFIX}$IP"`,
    ""
  );

  return lines.join("\n");
}

export function buildConfigureNetworkCommand(config: RobotNetworkConfig): string {
  const script = buildConfigureNetworkScript(config);
  const encoded = Buffer.from(script, "utf-8").toString("base64");
  return `sh -c 'echo ${encoded} | base64 -d | sh'`;
}

export function parseConfigureNetworkOutput(
  stdout: string
): RobotNetworkCommandOutput {
  const ipMatch = new RegExp(`^${WIFI_RESULT_IP_PREFIX}(.+)$`, "m").exec(stdout);
  if (!ipMatch) {
    throw new Error(
      "Unable to find the newly assigned Wi-Fi IP address in the command output."
    );
  }
  const wifiIp = ipMatch[1].trim();
  if (!isValidIpv4(wifiIp)) {
    throw new Error(
      `Unable to parse the newly assigned Wi-Fi IPv4 address: ${JSON.stringify(wifiIp)}.`
    );
  }

  const ifaceMatch = new RegExp(
    `^${WIFI_RESULT_IFACE_PREFIX}(.+)$`,
    "m"
  ).exec(stdout);
  return {
    wifiInterface: ifaceMatch ? ifaceMatch[1].trim() : "",
    wifiIp,
  };
}

export class ConfigureRobotNetworkTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: true,
      retryCount: 1,
      commandTimeout:
        (params.commandTimeout as number) ?? WIFI_COMMAND_TIMEOUT_MS,
    });
  }

  protected override getSshCommand(params: ValueMap): string {
    return buildConfigureNetworkCommand(parseRobotNetworkConfig(params));
  }

  protected override sanitizeCommandForLog(_command: string): string {
    return "sh -c '<configure-robot-network script redacted>'";
  }

  protected override async onExec(
    params: ValueMap,
    context?: ValueMap
  ): Promise<ValueMap> {
    const config = parseRobotNetworkConfig(params);
    const result = await super.onExec(params, context);
    const { wifiIp, wifiInterface } = parseConfigureNetworkOutput(
      String(result.stdout ?? "")
    );

    this.log.info(
      {
        ssid: config.ssid,
        securityType: config.securityType,
        interface: wifiInterface,
        wifiIp,
      },
      "Robot connected to Wi-Fi"
    );

    return {
      ...result,
      wifiIp,
      wifiInterface,
      ssid: config.ssid,
      securityType: config.securityType,
    };
  }
}
