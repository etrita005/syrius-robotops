export type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : undefined;
}

export function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function integerNumber(value: unknown): number | undefined {
  const n = finiteNumber(value);
  if (n === undefined || !Number.isInteger(n)) return undefined;
  return n;
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isFinitePoint(x: unknown, y: unknown): x is number {
  return finiteNumber(x) !== undefined && finiteNumber(y) !== undefined;
}

export function decodeInt8Octets(values: unknown[], maxLength: number): Int8Array {
  if (values.length > maxLength) {
    throw new Error(`grid data exceeds ${maxLength} cells`);
  }
  const bytes = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const n = finiteNumber(value);
    if (n === undefined || !Number.isInteger(n) || n < 0 || n > 255) {
      throw new Error(`invalid grid octet at ${i}`);
    }
    bytes[i] = n;
  }
  return decodeInt8Bytes(bytes);
}

export function decodeInt8Bytes(bytes: Uint8Array): Int8Array {
  const result = new Int8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    result[i] = bytes[i] > 127 ? bytes[i] - 256 : bytes[i];
  }
  return result;
}

export function toUint8Array(values: unknown, maxLength: number): Uint8Array {
  const array = asArray(values);
  if (!array) throw new Error("expected byte array");
  if (array.length > maxLength) throw new Error("byte array is too large");
  const result = new Uint8Array(array.length);
  for (let i = 0; i < array.length; i += 1) {
    const value = finiteNumber(array[i]);
    if (value === undefined || !Number.isInteger(value) || value < 0 || value > 255) {
      throw new Error(`invalid byte at ${i}`);
    }
    result[i] = value;
  }
  return result;
}
