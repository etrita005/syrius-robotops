import { describe, expect, it } from "vitest";
import { decodePath, decodePreviewPath } from "../../src/components/robots/robot-visualization/dds/decoders/path";

function pathValue(points: Array<[number, number, number]>, sequence = 10) {
  return {
    sequence_number: sequence,
    path: {
      poses: points.map(([x, y, theta], index) => ({
        pose: { x, y, theta },
        id: index + 1,
        properties: [`index=${index}`],
      })),
    },
    goal: { x: points.at(-1)?.[0] ?? 0, y: points.at(-1)?.[1] ?? 0, theta: 0 },
  };
}

describe("[TC-PATH-001] AdvancedPathWithGoal decoding", () => {
  it("decodes poses, goal, properties and kind", () => {
    const path = decodePath(pathValue([[0, 0, 0], [1, 1, 0.5]], 1234), "dwa", 99);
    expect(path.kind).toBe("dwa");
    expect(path.poses).toHaveLength(2);
    expect(path.poses[1]).toMatchObject({ x: 1, y: 1, theta: 0.5, id: 2 });
    expect(path.poses[0].properties).toEqual(["index=0"]);
    expect(path.goal).toEqual({ x: 1, y: 1, theta: 0 });
    expect(path.sequenceNumber).toBe(1234);
    expect(path.empty).toBe(false);
    expect(path.receivedAt).toBe(99);
  });

  it("[TC-PATH-009] treats an empty path as an explicit invalidation and ignores goal", () => {
    const path = decodePath({ sequence_number: 2, path: { poses: [] }, goal: { x: 3, y: 4, theta: 1 } }, "route");
    expect(path.empty).toBe(true);
    expect(path.poses).toEqual([]);
    expect(path.goal).toBeNull();
  });

  it("supports uint64 sequence numbers serialized as strings", () => {
    expect(decodePath({ ...pathValue([[0, 0, 0]]), sequence_number: "42" }, "global").sequenceNumber).toBe(42);
  });

  it("[TC-PATH-012] rejects malformed path containers and invalid poses", () => {
    expect(() => decodePath({ path: {} }, "global")).toThrow();
    expect(() => decodePath({ path: { poses: "bad" } }, "global")).toThrow();
    expect(() => decodePath({ path: { poses: [{ pose: { x: 1 } }] } }, "global")).toThrow();
  });

  it("decodes preview Pose2fWithId properties", () => {
    const path = decodePreviewPath([
      { pose: { x: 1, y: 2, theta: 3 }, id: 7, properties: [{ key: "kind", value: "dock" }] },
    ]);
    expect(path).toEqual([
      { x: 1, y: 2, theta: 3, id: 7, properties: ["kind=dock"] },
    ]);
  });
});
