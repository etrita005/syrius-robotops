import { describe, expect, it } from "vitest";
import { MAX_MAP_CELLS } from "../../src/components/robots/robot-visualization/config/topics";
import { decodeMapAndPath } from "../../src/components/robots/robot-visualization/dds/decoders/mapPreview";

const base = {
  session_id: 7,
  map_preview: {
    id: 1,
    origin: [-1, 2],
    width: 2,
    height: 1,
    resolution: 0.5,
    data: [80, 90],
    format: 2,
  },
  path: [{ pose: { x: 1, y: 2, theta: 0 }, id: 4, properties: [] }],
};

describe("[TC-MAP-004] Map preview decoding", () => {
  it("decodes PNG preview, session and path", () => {
    const preview = decodeMapAndPath(base, 5);
    expect(preview.format).toBe("png");
    expect(preview.sessionId).toBe(7);
    expect(preview.origin).toEqual([-1, 2]);
    expect(Array.from(preview.bytes)).toEqual([80, 90]);
    expect(preview.path[0].x).toBe(1);
    expect(preview.receivedAt).toBe(5);
  });

  it("accepts enum names and rejects unknown formats", () => {
    expect(decodeMapAndPath({ ...base, map_preview: { ...base.map_preview, format: "PGM" } }).format).toBe("pgm");
    expect(() =>
      decodeMapAndPath({ ...base, map_preview: { ...base.map_preview, format: 0 } }),
    ).toThrow();
  });

  it("rejects missing map_preview, bad dimensions and bad data", () => {
    expect(() => decodeMapAndPath({ ...base, map_preview: undefined })).toThrow();
    expect(() => decodeMapAndPath({ ...base, map_preview: { ...base.map_preview, width: 0 } })).toThrow();
    expect(() => decodeMapAndPath({ ...base, map_preview: { ...base.map_preview, data: [999] } })).toThrow();
  });

  it("limits preview dimensions before allocating a canvas", () => {
    expect(() => decodeMapAndPath({
      ...base,
      map_preview: { ...base.map_preview, width: MAX_MAP_CELLS + 1 },
    })).toThrow("preview map exceeds the cell limit");
  });
});
