import type { MapPreviewData } from "../../types/dds";
import { MAX_MAP_CELLS, MAX_MEDIA_BYTES } from "../../config/topics";
import {
  asArray,
  asRecord,
  finiteNumber,
  integerNumber,
  toUint8Array,
} from "../../utils/validate";
import { decodePreviewPath } from "./path";

const FORMATS: MapPreviewData["format"][] = ["unknown", "pgm", "png", "jpg", "raw"];

function decodeFormat(value: unknown): MapPreviewData["format"] {
  if (typeof value === "string") {
    const normalized = value.toLowerCase();
    if (normalized.includes("pgm")) return "pgm";
    if (normalized.includes("png")) return "png";
    if (normalized.includes("jpg") || normalized.includes("jpeg")) return "jpg";
    if (normalized.includes("raw")) return "raw";
    return "unknown";
  }
  const n = integerNumber(value);
  return n !== undefined && n >= 0 && n < FORMATS.length ? FORMATS[n] : "unknown";
}

export function decodeMapAndPath(value: unknown, receivedAt = Date.now()): MapPreviewData {
  const record = asRecord(value);
  if (!record) throw new Error("map preview must be an object");
  const preview = asRecord(record.map_preview);
  if (!preview) throw new Error("map_preview is missing");

  const width = integerNumber(preview.width);
  const height = integerNumber(preview.height);
  const resolution = finiteNumber(preview.resolution);
  const originArray = asArray(preview.origin);
  const originX = finiteNumber(originArray?.[0]);
  const originY = finiteNumber(originArray?.[1]);
  if (width === undefined || width <= 0) throw new Error("preview width must be positive");
  if (height === undefined || height <= 0) throw new Error("preview height must be positive");
  if (width * height > MAX_MAP_CELLS) throw new Error("preview map exceeds the cell limit");
  if (resolution === undefined || resolution <= 0) {
    throw new Error("preview resolution must be positive");
  }
  if (originX === undefined || originY === undefined) {
    throw new Error("preview origin must be finite");
  }

  const bytes = toUint8Array(preview.data, MAX_MEDIA_BYTES);
  const format = decodeFormat(preview.format);
  if (format === "unknown") throw new Error("unsupported preview format");

  return {
    id: integerNumber(preview.id) ?? 0,
    origin: [originX, originY],
    width,
    height,
    resolution,
    format,
    bytes,
    sessionId: integerNumber(record.session_id) ?? 0,
    path: decodePreviewPath(record.path),
    receivedAt,
  };
}
