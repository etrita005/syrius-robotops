import { describe, expect, it } from "vitest";
import { zlibSync } from "fflate";
import { decodeGridMap, gridCellAt, gridWorldCenter } from "../../src/components/robots/robot-visualization/dds/decoders/gridMap";

const fixture = {
  origin: [-1, 2],
  width: 3,
  height: 2,
  resolution: 0.5,
  data: [255, 0, 100, 206, 80, 125],
};

describe("[TC-MAP-001] GridMap2D decoding", () => {
  it("converts octets to int8 and preserves x + y * width order", () => {
    const map = decodeGridMap(fixture, 123);
    expect(Array.from(map.cells)).toEqual([-1, 0, 100, -50, 80, 125]);
    expect(map.receivedAt).toBe(123);
    expect(gridCellAt(map, 0, 0)).toBe(-1);
    expect(gridCellAt(map, 2, 1)).toBe(125);
  });

  it("computes world center from bottom-left origin", () => {
    const map = decodeGridMap(fixture);
    expect(gridWorldCenter(map, 0, 0)).toEqual({ x: -0.75, y: 2.25 });
    expect(gridWorldCenter(map, 2, 1)).toEqual({ x: 0.25, y: 2.75 });
  });

  it("[TC-MAP-001] inflates compressed global map payloads before decoding", () => {
    const raw = Uint8Array.from(fixture.data);
    const compressed = zlibSync(raw);
    const map = decodeGridMap(
      { ...fixture, data: Array.from(compressed) },
      Date.now(),
      { compressed: true },
    );
    expect(Array.from(map.cells)).toEqual([-1, 0, 100, -50, 80, 125]);
    expect(() => decodeGridMap({ ...fixture, data: Array.from(compressed) }, Date.now(), { compressed: false })).toThrow();
  });

  it("[TC-MAP-002] rejects a compressed map that inflates beyond declared dimensions", () => {
    const oversized = zlibSync(Uint8Array.from([0, 0, 0, 0, 0, 0, 0]));
    expect(() =>
      decodeGridMap({ ...fixture, data: Array.from(oversized) }, Date.now(), { compressed: true }),
    ).toThrow();
  });

  it("rejects invalid dimensions, resolution, origin and data length", () => {
    expect(() => decodeGridMap({ ...fixture, width: 0 })).toThrow();
    expect(() => decodeGridMap({ ...fixture, height: -1 })).toThrow();
    expect(() => decodeGridMap({ ...fixture, resolution: 0 })).toThrow();
    expect(() => decodeGridMap({ ...fixture, origin: [0, Number.NaN] })).toThrow();
    expect(() => decodeGridMap({ ...fixture, data: [0, 1] })).toThrow();
  });

  it("[TC-MAP-002] rejects invalid octets and over-limit grids without allocating a partial map", () => {
    expect(() => decodeGridMap({ ...fixture, data: [0, 0, 0, 0, 0, 300] })).toThrow();
    expect(() => decodeGridMap({ ...fixture, width: 10_000_000, height: 10_000 })).toThrow();
  });

  it("decodes the 5171x4613 compressed map published by robot 10.10.20.34", () => {
    const width = 5171;
    const height = 4613;
    const raw = new Uint8Array(width * height);
    raw[0] = 125;
    raw[raw.length - 1] = 255;
    const compressed = zlibSync(raw);
    const map = decodeGridMap(
      { ...fixture, width, height, resolution: 0.02, origin: [-55.36, -22.6], data: Array.from(compressed) },
      123,
      { compressed: true },
    );
    expect(map.width).toBe(width);
    expect(map.height).toBe(height);
    expect(gridCellAt(map, 0, 0)).toBe(125);
    expect(gridCellAt(map, width - 1, height - 1)).toBe(-1);
  });
});
