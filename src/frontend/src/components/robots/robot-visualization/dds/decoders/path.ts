import type { PathData, PathKind, PathPoint } from "../../types/dds";
import { MAX_PATH_POSES } from "../../config/topics";
import { asArray, asRecord, finiteNumber, integerNumber, stringValue } from "../../utils/validate";

function decodeSequenceNumber(value: unknown): number {
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return finiteNumber(value) ?? 0;
}

function decodeProperties(value: unknown): string[] {
  const items = asArray(value);
  if (!items) return [];
  const result: string[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      result.push(item);
      continue;
    }
    const property = asRecord(item);
    const key = stringValue(property?.key);
    const propertyValue = stringValue(property?.value);
    if (key !== undefined) result.push(`${key}=${propertyValue ?? ""}`);
  }
  return result;
}

function decodePathPoint(value: unknown): PathPoint | undefined {
  const record = asRecord(value);
  const pose = asRecord(record?.pose);
  const x = finiteNumber(pose?.x);
  const y = finiteNumber(pose?.y);
  const theta = finiteNumber(pose?.theta);
  if (x === undefined || y === undefined || theta === undefined) return undefined;
  return {
    x,
    y,
    theta,
    id: integerNumber(record?.id) ?? 0,
    properties: decodeProperties(record?.properties),
  };
}

export function decodePath(
  value: unknown,
  kind: PathKind,
  receivedAt = Date.now(),
): PathData {
  const record = asRecord(value);
  if (!record) throw new Error("path must be an object");
  const path = asRecord(record.path);
  const poseItems = asArray(path?.poses);
  if (!poseItems) throw new Error("path.poses must be an array");
  if (poseItems.length > MAX_PATH_POSES) throw new Error("path exceeds pose limit");

  const poses: PathPoint[] = [];
  for (const item of poseItems) {
    const point = decodePathPoint(item);
    if (point) poses.push(point);
  }
  if (poses.length !== poseItems.length) {
    throw new Error("path contains invalid poses");
  }

  const goalRecord = asRecord(record.goal);
  const goalX = finiteNumber(goalRecord?.x);
  const goalY = finiteNumber(goalRecord?.y);
  const goalTheta = finiteNumber(goalRecord?.theta);

  return {
    kind,
    poses,
    goal:
      poses.length > 0 && goalX !== undefined && goalY !== undefined && goalTheta !== undefined
        ? { x: goalX, y: goalY, theta: goalTheta }
        : null,
    sequenceNumber: decodeSequenceNumber(record.sequence_number),
    empty: poses.length === 0,
    receivedAt,
  };
}

export function decodePreviewPath(value: unknown): PathPoint[] {
  const items = asArray(value);
  if (!items) return [];
  if (items.length > MAX_PATH_POSES) throw new Error("preview path exceeds pose limit");
  const poses: PathPoint[] = [];
  for (const item of items) {
    const record = asRecord(item);
    const pose = asRecord(record?.pose);
    const x = finiteNumber(pose?.x);
    const y = finiteNumber(pose?.y);
    const theta = finiteNumber(pose?.theta);
    if (x === undefined || y === undefined || theta === undefined) continue;
    poses.push({
      x,
      y,
      theta,
      id: integerNumber(record?.id) ?? 0,
      properties: decodeProperties(record?.properties),
    });
  }
  return poses;
}
