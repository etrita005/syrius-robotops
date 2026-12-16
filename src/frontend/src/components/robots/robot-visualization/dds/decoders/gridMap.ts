import { Unzlib } from "fflate";
import type { GridMapData } from "../../types/dds";
import {
  asArray,
  asRecord,
  decodeInt8Bytes,
  decodeInt8Octets,
  finiteNumber,
  integerNumber,
} from "../../utils/validate";
import { MAX_MAP_CELLS } from "../../config/topics";

export interface GridDecodeOptions {
  compressed?: boolean;
}

export function decodeGridMap(
  value: unknown,
  receivedAt = Date.now(),
  options: GridDecodeOptions = {},
): GridMapData {
  const record = asRecord(value);
  if (!record) throw new Error("grid map must be an object");

  const width = integerNumber(record.width);
  const height = integerNumber(record.height);
  const resolution = finiteNumber(record.resolution);
  const originArray = asArray(record.origin);
  const originX = originArray?.[0];
  const originY = originArray?.[1];
  const sequence = integerNumber(record.sequence_number);
  const data = asArray(record.data);

  if (width === undefined || width <= 0) throw new Error("grid width must be positive");
  if (height === undefined || height <= 0) throw new Error("grid height must be positive");
  if (width * height > MAX_MAP_CELLS) throw new Error("grid exceeds cell limit");
  if (resolution === undefined || resolution <= 0) {
    throw new Error("grid resolution must be positive");
  }
  const ox = finiteNumber(originX);
  const oy = finiteNumber(originY);
  if (ox === undefined || oy === undefined) throw new Error("grid origin must be finite");
  if (!data) throw new Error("grid data must be an array");

  let cells: Int8Array;
  if (options.compressed) {
    const octets = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 1) {
      const n = finiteNumber(data[i]);
      if (n === undefined || !Number.isInteger(n) || n < 0 || n > 255) {
        throw new Error(`invalid compressed grid byte at ${i}`);
      }
      octets[i] = n;
    }
    let inflated: Uint8Array;
    try {
      inflated = inflateZlibBounded(octets, width * height);
    } catch {
      throw new Error("grid data is not valid zlib");
    }
    if (inflated.length !== width * height) {
      throw new Error("inflated grid size does not match dimensions");
    }
    cells = decodeInt8Bytes(inflated);
  } else {
    if (data.length !== width * height) {
      throw new Error(`grid data length ${data.length} does not match ${width}x${height}`);
    }
    cells = decodeInt8Octets(data, MAX_MAP_CELLS);
  }

  return {
    origin: [ox, oy],
    width,
    height,
    resolution,
    cells,
    sequenceNumber: sequence,
    receivedAt,
  };
}

export function gridCellAt(map: GridMapData, x: number, y: number): number | undefined {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return undefined;
  return map.cells[x + y * map.width];
}

export function gridWorldCenter(
  map: GridMapData,
  x: number,
  y: number,
): { x: number; y: number } {
  return {
    x: map.origin[0] + (x + 0.5) * map.resolution,
    y: map.origin[1] + (y + 0.5) * map.resolution,
  };
}

function inflateZlibBounded(data: Uint8Array, expected: number): Uint8Array {
  const output = new Uint8Array(expected);
  let offset = 0;
  let overflow = false;

  const stream = new Unzlib((chunk) => {
    if (overflow) return;
    if (offset + chunk.length > expected) {
      overflow = true;
      return;
    }
    output.set(chunk, offset);
    offset += chunk.length;
  });

  try {
    stream.push(data, true);
  } catch {
    if (overflow || offset !== expected) {
      throw new Error("inflated grid size does not match dimensions");
    }
    throw new Error("grid data is not valid zlib");
  }
  if (overflow || offset !== expected) {
    throw new Error("inflated grid size does not match dimensions");
  }
  return output;
}
