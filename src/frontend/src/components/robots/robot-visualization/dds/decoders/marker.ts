import type { MarkerCollectionData, MarkerData, MarkerPoint } from "../../types/dds";
import { asArray, asRecord, finiteNumber, integerNumber, stringValue } from "../../utils/validate";

export interface MapMarkerPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Decodes a complete map-frame snapshot, not camera-frame detections. */
export function decodeMapMarkerPoses(value: unknown): MapMarkerPose[] {
  const poses = asArray(asRecord(value)?.poses);
  if (!poses) throw new Error("marker poses must be an array");

  return poses.map((value) => {
    const pose = asRecord(value);
    const x = finiteNumber(pose?.x);
    const y = finiteNumber(pose?.y);
    const z = finiteNumber(pose?.z);
    const qx = finiteNumber(pose?.qx);
    const qy = finiteNumber(pose?.qy);
    const qz = finiteNumber(pose?.qz);
    const qw = finiteNumber(pose?.qw);
    if (x === undefined || y === undefined || z === undefined || qx === undefined ||
        qy === undefined || qz === undefined || qw === undefined) {
      throw new Error("marker pose fields must be finite");
    }
    const norm = Math.hypot(qx, qy, qz, qw);
    if (!Number.isFinite(norm) || norm === 0) throw new Error("invalid marker quaternion");
    return { x, y, z, qx: qx / norm, qy: qy / norm, qz: qz / norm, qw: qw / norm };
  });
}

function decodePoint(value: unknown): MarkerPoint | undefined {
  const record = asRecord(value);
  const x = finiteNumber(record?.x);
  const y = finiteNumber(record?.y);
  if (x === undefined || y === undefined) return undefined;
  const cov = asArray(record?.cov)
    ?.map((entry) => finiteNumber(entry))
    .filter((entry): entry is number => entry !== undefined) ?? [];
  return { x, y, cov };
}

function decodeProperties(value: unknown): Record<string, string> {
  const record = asRecord(value);
  if (!record) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === "string") result[key] = entry;
  }
  return result;
}

function decodeMarkerInfo(value: unknown, timestamp: number, receivedAt: number): MarkerData | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const poi = asArray(record.poi)
    ?.map(decodePoint)
    .filter((point): point is MarkerPoint => point !== undefined) ?? [];
  return {
    data: stringValue(record.data) ?? "",
    poiMode: integerNumber(record.poi_mode) ?? 0,
    score: finiteNumber(record.score) ?? 0,
    poi,
    properties: decodeProperties(record.properties),
    timestamp,
    receivedAt,
  };
}

export function decodeMarker(value: unknown, receivedAt = Date.now()): MarkerCollectionData {
  const record = asRecord(value);
  if (!record) throw new Error("marker must be an object");
  const timestamp = finiteNumber(record.timestamp) ?? 0;
  const items = asArray(record.marker_info_list);
  if (!items) throw new Error("marker_info_list must be an array");
  const markers: MarkerData[] = [];
  for (const item of items) {
    const marker = decodeMarkerInfo(item, timestamp, receivedAt);
    if (marker) markers.push(marker);
  }
  return { timestamp, markers, receivedAt };
}
