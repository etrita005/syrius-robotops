import type { LaserFrame, LaserPoint, Pose2f } from "../../types/dds";
import { MAX_POINTS_PER_FRAME } from "../../config/topics";
import { asArray, asRecord, booleanValue, finiteNumber } from "../../utils/validate";
import { decodePose } from "./pose";

function deviceIdFrom(value: unknown): number {
  const record = asRecord(value);
  return finiteNumber(record?.instance_id) ?? 0;
}

export function decodeLaserPolar(value: unknown, receivedAt = Date.now()): LaserFrame {
  const record = asRecord(value);
  if (!record) throw new Error("laser frame must be an object");
  const timestamp = finiteNumber(record.timestamp) ?? 0;
  const points = asArray(record.laser_points);
  if (!points) throw new Error("laser_points must be an array");
  if (points.length > MAX_POINTS_PER_FRAME) throw new Error("laser frame exceeds point limit");

  const deviceId = deviceIdFrom(record.id);
  const decoded: LaserPoint[] = [];
  for (const item of points) {
    const point = asRecord(item);
    const range = finiteNumber(point?.range);
    const angle = finiteNumber(point?.angle);
    const intensity = finiteNumber(point?.intensity) ?? 0;
    if (range === undefined || angle === undefined) continue;
    decoded.push({
      x: range,
      y: angle,
      intensity,
      valid: range >= 0,
      deviceId,
    });
  }

  return { kind: "polar", timestamp, points: decoded, receivedAt };
}

export function decodeLaserCartesian(value: unknown, receivedAt = Date.now()): LaserFrame {
  const record = asRecord(value);
  if (!record) throw new Error("point cloud frame must be an object");
  const timestamp = finiteNumber(record.timestamp) ?? 0;
  const points = asArray(record.points);
  if (!points) throw new Error("points must be an array");
  if (points.length > MAX_POINTS_PER_FRAME) throw new Error("point cloud exceeds point limit");

  const deltaPose: Pose2f | undefined = record.pose === undefined ? undefined : decodePose(record.pose);
  const decoded: LaserPoint[] = [];
  for (const item of points) {
    const point = asRecord(item);
    const x = finiteNumber(point?.x);
    const y = finiteNumber(point?.y);
    const intensity = finiteNumber(point?.intensity) ?? 0;
    const flag = booleanValue(point?.is_valid) ?? true;
    if (x === undefined || y === undefined) continue;
    decoded.push({ x, y, intensity, valid: flag, deviceId: 0 });
  }

  return {
    kind: "cartesian",
    timestamp,
    points: decoded,
    deltaPose,
    receivedAt,
  };
}
