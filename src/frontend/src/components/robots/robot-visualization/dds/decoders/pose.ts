import type { Pose2f } from "../../types/dds";
import { asRecord, finiteNumber, stringValue } from "../../utils/validate";

export function decodePose(value: unknown): Pose2f {
  const record = asRecord(value);
  if (!record) throw new Error("pose must be an object");
  const x = finiteNumber(record.x);
  const y = finiteNumber(record.y);
  const theta = finiteNumber(record.theta);
  const timestamp = finiteNumber(record.timestamp) ?? 0;
  if (x === undefined || y === undefined || theta === undefined) {
    throw new Error("pose fields x/y/theta must be finite");
  }
  const sketchId = stringValue(record.sketch_id);
  if (record.sketch_id !== undefined && sketchId === undefined) {
    throw new Error("pose sketch_id must be a string");
  }
  return { timestamp, x, y, theta, ...(sketchId !== undefined ? { sketch_id: sketchId } : {}) };
}
