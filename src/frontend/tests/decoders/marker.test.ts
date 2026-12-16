import { describe, expect, it } from "vitest";
import { decodeMarker, decodeMapMarkerPoses } from "../../src/components/robots/robot-visualization/dds/decoders/marker";

describe("[TC-MARKER-002] Map marker snapshots", () => {
  const pose = { x: 1, y: -2, z: 0.5, qx: 0, qy: 0, qz: 2, qw: 2 };

  it("preserves map coordinates and normalizes orientation", () => {
    const [marker] = decodeMapMarkerPoses({ poses: [pose] });
    expect(marker).toMatchObject({ x: 1, y: -2, z: 0.5 });
    expect(marker.qz).toBeCloseTo(Math.SQRT1_2);
    expect(marker.qw).toBeCloseTo(Math.SQRT1_2);
  });

  it("distinguishes an empty snapshot from a malformed payload", () => {
    expect(decodeMapMarkerPoses({ poses: [] })).toEqual([]);
    expect(() => decodeMapMarkerPoses({ marker_info_list: [] })).toThrow();
    expect(() => decodeMapMarkerPoses({ poses: [{ ...pose, x: Infinity }] })).toThrow();
    expect(() => decodeMapMarkerPoses({ poses: [{ ...pose, qz: 0, qw: 0 }] })).toThrow();
  });
});

describe("[TC-MARKER-001] Marker decoding", () => {
  it("decodes marker metadata without fabricating map coordinates", () => {
    const collection = decodeMarker({
      timestamp: 12,
      marker_info_list: [
        {
          data: "marker-1",
          poi_mode: 1,
          score: 0.75,
          poi: [{ x: 3, y: 4 }],
          properties: { dock: "A" },
        },
      ],
    }, 5);
    expect(collection.timestamp).toBe(12);
    expect(collection.markers[0]).toMatchObject({
      data: "marker-1",
      score: 0.75,
      properties: { dock: "A" },
    });
    expect(collection.markers[0].poi[0]).toEqual({ x: 3, y: 4, cov: [] });
  });

  it("rejects a missing marker_info_list", () => {
    expect(() => decodeMarker({ timestamp: 1 })).toThrow();
  });
});
