import type { ImuData, OdomData, SonarData } from "../../types/dds";
import { asArray, asRecord, finiteNumber } from "../../utils/validate";

function vector3(value: unknown): [number, number, number] | null {
  const array = asArray(value);
  if (!array || array.length < 3) return null;
  const x = finiteNumber(array[0]);
  const y = finiteNumber(array[1]);
  const z = finiteNumber(array[2]);
  return x === undefined || y === undefined || z === undefined ? null : [x, y, z];
}

export function decodeImu(value: unknown): ImuData {
  const record = asRecord(value);
  if (!record) throw new Error("imu must be an object");
  return {
    timestamp: finiteNumber(record.timestamp) ?? 0,
    linearAcceleration: vector3(record.accel),
    angularVelocity: vector3(record.gyro),
    raw: record,
  };
}

export function decodeOdom(value: unknown): OdomData {
  const record = asRecord(value);
  if (!record) throw new Error("odom must be an object");
  const values: Record<string, number> = {};
  for (const key of ["left_vel", "right_vel", "left_dis", "right_dis"]) {
    const n = finiteNumber(record[key]);
    if (n !== undefined) values[key] = n;
  }
  return {
    timestamp: finiteNumber(record.timestamp) ?? 0,
    values,
    raw: record,
  };
}

export function decodeSonar(value: unknown): SonarData {
  const record = asRecord(value);
  if (!record) throw new Error("sonar must be an object");
  const range = finiteNumber(record.range);
  if (range === undefined) throw new Error("sonar range must be finite");
  const device = asRecord(record.id);
  return {
    timestamp:
      finiteNumber(record.timstammp) ?? finiteNumber(record.timestamp) ?? 0,
    range,
    deviceId: finiteNumber(device?.instance_id) ?? 0,
  };
}
