import type { ValueMap } from "flowed";
import { SshCommandTask, type SshCommandParams } from "./sshCommandTask.js";

const DBUS_DEST = "com.syriusrobotics.bootstrapper";
const DBUS_PATH = "/com/syriusrobotics/bootstrapper";
const CHARGING_SERVICE = `${DBUS_DEST}.chargingservice`;
const SET_THRESHOLDS_METHOD = `${CHARGING_SERVICE}.SetThresholds`;
const GET_THRESHOLDS_METHOD = `${CHARGING_SERVICE}.GetThresholds`;

/** Seconds to wait after SetThresholds before reading the values back. */
export const THRESHOLD_VERIFY_DELAY_SECONDS = 5;

/** Sleep + two D-Bus round trips must fit in the SSH command timeout. */
export const THRESHOLD_COMMAND_TIMEOUT_MS = 20000;

export interface ChargingThresholds {
  threshold1: number;
  threshold2: number;
  threshold3: number;
  threshold4: number;
}

const THRESHOLD_KEYS = [
  "threshold1",
  "threshold2",
  "threshold3",
  "threshold4",
] as const;

function parseThresholdValue(value: unknown, key: string): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;

  if (!Number.isInteger(parsed)) {
    throw new Error(`${key} must be an integer, got ${JSON.stringify(value)}.`);
  }
  if (parsed < 0 || parsed > 100) {
    throw new Error(`${key} must be between 0 and 100, got ${parsed}.`);
  }
  return parsed;
}

/**
 * Validates and normalises threshold1~4 from task parameters. Values may be
 * numbers or numeric strings (flow inputs are stored as strings).
 *
 * Ordering follows the charging state machine:
 * threshold2 (too low) < threshold1 (request charge) < threshold3 (enough)
 * < threshold4 (full). Values must be strictly increasing; no two thresholds
 * may be equal.
 */
export function parseThresholds(params: ValueMap): ChargingThresholds {
  const thresholds: ChargingThresholds = {
    threshold1: parseThresholdValue(params.threshold1, "threshold1"),
    threshold2: parseThresholdValue(params.threshold2, "threshold2"),
    threshold3: parseThresholdValue(params.threshold3, "threshold3"),
    threshold4: parseThresholdValue(params.threshold4, "threshold4"),
  };

  if (
    !(
      thresholds.threshold2 < thresholds.threshold1 &&
      thresholds.threshold1 < thresholds.threshold3 &&
      thresholds.threshold3 < thresholds.threshold4
    )
  ) {
    throw new Error(
      "Invalid threshold order: expected threshold2 < threshold1 < threshold3 < threshold4 (no two thresholds may be equal), got " +
        JSON.stringify(thresholds) +
        "."
    );
  }

  return thresholds;
}

function dbusSend(method: string, args: string[] = []): string {
  return [
    "dbus-send",
    "--system",
    "--print-reply",
    `--dest=${DBUS_DEST}`,
    DBUS_PATH,
    method,
    ...args,
  ].join(" ");
}

export function buildSetThresholdsCommand(thresholds: ChargingThresholds): string {
  const setCommand = dbusSend(SET_THRESHOLDS_METHOD, [
    `int32:${thresholds.threshold1}`,
    `int32:${thresholds.threshold2}`,
    `int32:${thresholds.threshold3}`,
    `int32:${thresholds.threshold4}`,
  ]);
  const getCommand = dbusSend(GET_THRESHOLDS_METHOD);
  return `${setCommand} && sleep ${THRESHOLD_VERIFY_DELAY_SECONDS} && ${getCommand}`;
}

/** Extracts the four int32 values printed by GetThresholds. */
export function parseThresholdsOutput(stdout: string): ChargingThresholds {
  const values = Array.from(stdout.matchAll(/int32\s+(-?\d+)/g)).map((match) =>
    Number(match[1])
  );

  if (values.length < THRESHOLD_KEYS.length) {
    throw new Error(
      `Unable to parse GetThresholds output: expected ${THRESHOLD_KEYS.length} int32 values, got ${values.length}.`
    );
  }

  const tail = values.slice(-THRESHOLD_KEYS.length);
  return {
    threshold1: tail[0],
    threshold2: tail[1],
    threshold3: tail[2],
    threshold4: tail[3],
  };
}

export function verifyThresholds(
  expected: ChargingThresholds,
  actual: ChargingThresholds
): void {
  const mismatches = THRESHOLD_KEYS.filter((key) => expected[key] !== actual[key]);
  if (mismatches.length > 0) {
    throw new Error(
      `Threshold verification failed for ${mismatches.join(", ")}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`
    );
  }
}

/**
 * Sets the four charging thresholds through the bootstrapper D-Bus service,
 * then waits 5 seconds and reads them back through GetThresholds to confirm
 * the values were persisted.
 */
export class SetThresholdsTask extends SshCommandTask {
  protected override buildParams(params: ValueMap): SshCommandParams {
    return super.buildParams({
      ...params,
      sudo: false,
      retryCount: 1,
      commandTimeout:
        (params.commandTimeout as number) ?? THRESHOLD_COMMAND_TIMEOUT_MS,
    });
  }

  protected override getSshCommand(params: ValueMap): string {
    return buildSetThresholdsCommand(parseThresholds(params));
  }

  protected override async onExec(
    params: ValueMap,
    context?: ValueMap
  ): Promise<ValueMap> {
    const expected = parseThresholds(params);
    const result = await super.onExec(params, context);
    const stdout = String(result.stdout ?? "");

    if (/boolean\s+false/i.test(stdout)) {
      throw new Error("SetThresholds was rejected by the charging service.");
    }
    if (!/boolean\s+true/i.test(stdout)) {
      throw new Error(
        "SetThresholds acknowledgement (boolean true) was not found in the command output."
      );
    }

    const actual = parseThresholdsOutput(stdout);
    verifyThresholds(expected, actual);

    this.log.info({ thresholds: actual }, "Charging thresholds applied and verified");

    return { ...result, thresholds: actual, verified: true };
  }
}
