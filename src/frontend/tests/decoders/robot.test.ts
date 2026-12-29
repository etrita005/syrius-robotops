import { describe, expect, it } from "vitest";
import {
  decodeRobotInfo,
  decodeRobotShape,
  decodeShadowCollection,
} from "../../src/components/robots/robot-visualization/dds/decoders/robot";

describe("[TC-ROBOT-001] Robot shape and shadow decoding", () => {
  it("decodes polygon and control-point geometry", () => {
    const shape = decodeRobotShape({
      id: "robot-a",
      robot: {
        shape: JSON.stringify({ robot: [{ type: "polygon", x: [0, 1, 1], y: [0, 0, 1] }] }),
        control_points_info: [{ control_point: { x: 0.5, y: 0.5 }, radius: 0.2 }],
      },
      carrier: { shape: JSON.stringify({ shape: { type: "polygon", x: [0, 1, 1], y: [0, 0, -1] }, type: "fixed" }) },
    });
    expect(shape.id).toBe("robot-a");
    expect(shape.polygons).toHaveLength(2);
    expect(shape.circles).toEqual([{ x: 0.5, y: 0.5, radius: 0.2 }]);
  });

  it("does not invent geometry for invalid shape", () => {
    expect(() => decodeRobotShape({ robot: {}, carrier: {} })).toThrow();
  });

  it("decodes robot info and collection with independent IDs", () => {
    const shadow = {
      robot_model: { id: "r1", name: "Robot 1" },
      pose: { timestamp: 2, x: 1, y: 2, theta: 0 },
      path: [{ timestamp: 2, x: 2, y: 1, theta: 0.2 }],
      velocity: { linear: 0.5, angular: 0.1 },
      motion_status: "moving",
      priority: "normal",
      timestamp: 2,
    };
    expect(decodeRobotInfo(shadow).id).toBe("r1");
    expect(decodeRobotInfo(shadow).path[0]).toMatchObject({ x: 2, y: 1, theta: 0.2 });
    const collection = decodeShadowCollection({
      shadows: [shadow, { ...shadow, robot_model: { id: "r2", name: "Robot 2" } }],
      shadow_delay: 0.2,
    });
    expect(collection.shadows.map((entry) => entry.id)).toEqual(["r1", "r2"]);
    expect(collection.shadowDelay).toBe(0.2);
  });
});

it("NAV-INT-30 distinguishes a named carrier, explicit empty geometry, absent and malformed data", () => {
  const polygon = JSON.stringify({ type: "polygon", x: [0, 1, 1], y: [0, 0, 1] });
  const robot = { shape: polygon };
  const carrier = { type: "cart", shape: polygon };
  expect(decodeRobotShape({ robot, carrier }).carrier).toEqual(carrier);
  expect(decodeRobotShape({ robot, carrier: { type: "", shape: "" } }).carrier?.type).toBe("");
  expect(decodeRobotShape({ robot }).carrier).toBeUndefined();
  expect(decodeRobotShape({ robot, carrier: { type: "old", shape: "invalid" } }).carrier).toBeUndefined();
});
