import { describe, expect, it } from "vitest";
import { decodeLaserCartesian, decodeLaserPolar } from "../../src/components/robots/robot-visualization/dds/decoders/laser";
import { decodePose } from "../../src/components/robots/robot-visualization/dds/decoders/pose";

describe("[TC-LASER-001] Point cloud and laser decoding", () => {
  it("decodes cartesian points and keeps the delta pose as a separate field", () => {
    const frame = decodeLaserCartesian(
      {
        timestamp: 10,
        pose: { timestamp: 11, x: 5, y: 6, theta: 0 },
        points: [
          { x: 1, y: 0, intensity: 0.4, is_valid: true },
          { x: 2, y: 1, intensity: 0.8, is_valid: false },
        ],
      },
      99,
    );
    expect(frame.kind).toBe("cartesian");
    expect(frame.timestamp).toBe(10);
    expect(frame.points).toHaveLength(2);
    expect(frame.points[1].valid).toBe(false);
    expect(frame.deltaPose).toEqual({ timestamp: 11, x: 5, y: 6, theta: 0 });
    expect(frame.points[0]).not.toHaveProperty("mapX");
  });

  it("decodes polar points without applying hidden coordinate conversion", () => {
    const frame = decodeLaserPolar(
      {
        id: { instance_id: 3 },
        timestamp: 7,
        laser_points: [
          { range: 2, angle: Math.PI / 2, intensity: 1 },
          { range: -1, angle: 0, intensity: 0 },
        ],
      },
      10,
    );
    expect(frame.kind).toBe("polar");
    expect(frame.points[0]).toMatchObject({ x: 2, y: Math.PI / 2, deviceId: 3, valid: true });
    expect(frame.points[1].valid).toBe(false);
  });

  it("[TC-LASER-004] drops non-finite coordinates and rejects over-limit frames", () => {
    const frame = decodeLaserCartesian({
      points: [{ x: Number.NaN, y: 0 }, { x: 1, y: 2 }],
    });
    expect(frame.points).toHaveLength(1);
    expect(() =>
      decodeLaserCartesian({ points: new Array(200_001).fill({ x: 0, y: 0 }) }),
    ).toThrow();
  });

  it("decodes pose fields and rejects incomplete poses", () => {
    expect(decodePose({ timestamp: 1, x: 1, y: 2, theta: 3 })).toEqual({
      timestamp: 1,
      x: 1,
      y: 2,
      theta: 3,
    });
    expect(() => decodePose({ x: 1, y: 2 })).toThrow();
    expect(() => decodePose({ x: 1, y: 2, theta: Number.POSITIVE_INFINITY })).toThrow();
  });
});
