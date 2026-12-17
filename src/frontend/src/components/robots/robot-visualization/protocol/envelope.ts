import type { MediaFrame, MediaHeader } from "../types/dds";
import { MAX_MEDIA_BYTES } from "../config/topics";
import { asRecord, finiteNumber, integerNumber, stringValue } from "../utils/validate";

const MAGIC = "ISB1";
const HEADER_BYTES = 12;

function deviceId(value: unknown): MediaHeader["id"] | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    vid: finiteNumber(record.vid),
    pid: finiteNumber(record.pid),
    instanceId: finiteNumber(record.instance_id),
    streamId: finiteNumber(record.stream_id),
    deviceId: finiteNumber(record.device_id),
  };
}

export function parseMediaFrame(buffer: ArrayBuffer, receivedAt = Date.now()): MediaFrame {
  if (buffer.byteLength < HEADER_BYTES) throw new Error("binary frame is too short");
  if (buffer.byteLength > MAX_MEDIA_BYTES + HEADER_BYTES) {
    throw new Error("binary frame exceeds size limit");
  }

  const bytes = new Uint8Array(buffer);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MAGIC) throw new Error("invalid binary frame magic");

  const view = new DataView(buffer);
  const headerLength = view.getUint32(4, true);
  const payloadLength = view.getUint32(8, true);
  const expectedLength = HEADER_BYTES + headerLength + payloadLength;
  if (headerLength === 0 || expectedLength !== buffer.byteLength) {
    throw new Error("invalid binary frame length");
  }

  const headerStart = HEADER_BYTES;
  const headerBytes = bytes.subarray(headerStart, headerStart + headerLength);
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(headerBytes)) as Record<string, unknown>;
  } catch {
    throw new Error("invalid binary frame header");
  }

  const topic = stringValue(header.topic);
  const codec = stringValue(header.codec);
  const width = integerNumber(header.width);
  const height = integerNumber(header.height);
  const stride =
    integerNumber(header.stride) ??
    (header.pixel_format === "depth16" ? (width ?? 0) * 2 : (width ?? 0));
  const dataSize = integerNumber(header.data_size) ?? payloadLength;
  if (!topic || !codec) throw new Error("binary frame header lacks topic or codec");
  if (width === undefined || width <= 0 || height === undefined || height <= 0) {
    throw new Error("binary frame dimensions are invalid");
  }
  if (width > 8192 || height > 8192) {
    throw new Error("binary frame dimensions exceed limit");
  }
  if (stride <= 0 || stride < width) {
    throw new Error("binary frame stride is invalid");
  }
  if (header.pixel_format === "depth16") {
    if (stride % 2 !== 0 || stride < width * 2) {
      throw new Error("depth stride must be an even value of at least 2 * width");
    }
    if (stride * height > MAX_MEDIA_BYTES) {
      throw new Error("depth frame exceeds decoded size limit");
    }
  }
  if (dataSize !== payloadLength) throw new Error("binary frame data_size mismatch");

  return {
    header: {
      topic,
      codec,
      pixelFormat: stringValue(header.pixel_format),
      width,
      height,
      stride,
      timestamp: finiteNumber(header.timestamp) ?? 0,
      dataSize,
      unit: stringValue(header.unit),
      invalidValue: finiteNumber(header.invalid_value),
      endianness:
        header.endianness === "big" || header.endianness === "little"
          ? header.endianness
          : undefined,
      id: deviceId(header.id),
    },
    payload: bytes.slice(headerStart + headerLength),
    receivedAt,
  };
}

export function decodeEnvelope(value: unknown): {
  op: string;
  topic?: string;
  msg?: unknown;
} | null {
  const record = asRecord(value);
  const op = stringValue(record?.op);
  if (!op) return null;
  return {
    op,
    topic: stringValue(record?.topic),
    msg: record?.msg,
  };
}
