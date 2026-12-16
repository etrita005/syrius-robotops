import type { DecodedImage, MediaFrame, MediaHeader, MediaResult } from "../types/dds";
import { MAX_MEDIA_BYTES } from "../config/topics";

export async function decodeMediaFrame(frame: MediaFrame): Promise<MediaResult> {
  const { header, payload } = frame;
  try {
    if (header.topic === "sensors_camera_image" || header.topic === "sensors_top_camera_image") {
      if (header.codec !== "jpeg") throw new Error(`unsupported camera codec: ${header.codec}`);
      const payloadBuffer = payload.buffer.slice(
        payload.byteOffset,
        payload.byteOffset + payload.byteLength,
      ) as ArrayBuffer;
      const bitmap = await createImageBitmap(new Blob([payloadBuffer], { type: "image/jpeg" }));
      if (bitmap.width !== header.width || bitmap.height !== header.height) {
        bitmap.close();
        throw new Error("JPEG dimensions do not match media header");
      }
      return {
        ok: true,
        image: {
          kind: "bitmap",
          bitmap,
          timestamp: header.timestamp,
          topic: header.topic,
        },
      };
    }

    if (header.topic === "sensors_depth_image") {
      const raw = await inflateDepth(header, payload);
      return {
        ok: true,
        image: {
          kind: "depth",
          width: header.width,
          height: header.height,
          rowStride: header.stride / 2,
          depth: raw,
          invalidValue: header.invalidValue,
          unit: header.unit,
          timestamp: header.timestamp,
          topic: header.topic,
        },
      };
    }

    throw new Error(`unsupported media topic: ${header.topic}`);
  } catch (error) {
    return {
      ok: false,
      error: {
        topic: header.topic,
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

async function inflateDepth(header: MediaHeader, payload: Uint8Array): Promise<Uint16Array> {
  let buffer: ArrayBuffer;
  if (header.codec === "deflate" || header.codec === "deflate-raw") {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("browser does not support DecompressionStream");
    }
    const format = header.codec === "deflate-raw" ? "deflate-raw" : "deflate";
    const payloadBuffer = payload.buffer.slice(
      payload.byteOffset,
      payload.byteOffset + payload.byteLength,
    ) as ArrayBuffer;
    if (header.stride * header.height > MAX_MEDIA_BYTES) {
      throw new Error("depth frame exceeds decoded size limit");
    }
    const stream = new Blob([payloadBuffer]).stream().pipeThrough(new DecompressionStream(format));
    buffer = await readBoundedStream(stream, header.stride * header.height);
  } else if (header.codec === "raw") {
    buffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer;
  } else {
    throw new Error(`unsupported depth codec: ${header.codec}`);
  }

  if (header.stride <= 0 || header.stride % 2 !== 0) {
    throw new Error("depth stride must be a positive even byte count");
  }
  if (buffer.byteLength !== header.stride * header.height) {
    throw new Error("depth payload size does not match stride * height");
  }
  const view = new DataView(buffer);
  const littleEndian = (header.endianness ?? "little") === "little";
  const depth = new Uint16Array(buffer.byteLength / 2);
  for (let i = 0; i < depth.length; i += 1) {
    depth[i] = view.getUint16(i * 2, littleEndian);
  }
  return depth;
}

export function drawDepthToCanvas(
  image: Extract<DecodedImage, { kind: "depth" }>,
  canvas: HTMLCanvasElement,
  maxDepthMm = 0,
): void {
  const invalidValue = image.invalidValue ?? 0;
  const { width, height, rowStride, depth } = image;
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const imageData = context.createImageData(width, height);

  let min = Infinity;
  let max = -Infinity;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = depth[y * rowStride + x] ?? 0;
      if (value !== invalidValue && value > 0 && (maxDepthMm <= 0 || value <= maxDepthMm)) {
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
  }
  if (min === Infinity) min = 0;
  if (max <= min) max = min + 1;

  for (let y = 0; y < height; y += 1) {
    const destinationY = height - 1 - y;
    for (let x = 0; x < width; x += 1) {
      const index = (destinationY * width + x) * 4;
      const value = depth[y * rowStride + x] ?? 0;
      if (value === invalidValue || value <= 0 || (maxDepthMm > 0 && value > maxDepthMm)) {
        imageData.data[index + 3] = 255;
        continue;
      }
      const t = (value - min) / (max - min);
      const [r, g, b] = jetColor(t);
      imageData.data[index] = r;
      imageData.data[index + 1] = g;
      imageData.data[index + 2] = b;
      imageData.data[index + 3] = 255;
    }
  }

  context.putImageData(imageData, 0, 0);
}

function jetColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  if (x < 0.25) return [0, Math.round(4 * x * 255), 255];
  if (x < 0.5) return [0, 255, Math.round((1 - 4 * (x - 0.25)) * 255)];
  if (x < 0.75) return [Math.round(4 * (x - 0.5) * 255), 255, 0];
  return [255, Math.round((1 - 4 * (x - 0.75)) * 255), 0];
}

async function readBoundedStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<ArrayBuffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new Error("decompressed depth exceeds declared frame size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output.buffer;
}
