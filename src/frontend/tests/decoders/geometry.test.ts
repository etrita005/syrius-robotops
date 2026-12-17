import { describe, expect, it } from "vitest";
import {
  applyPose,
  polarToCartesian,
  PoseHistory,
} from "../../src/components/robots/robot-visualization/utils/geometry";

describe("[TC-LASER-001/002] Coordinate transforms and pose history", () => {
  it("uses the pose at the point cloud timestamp, not the latest pose", () => {
    const history = new PoseHistory(2000, 10);
    history.add({ timestamp: 10, x: 1, y: 2, theta: Math.PI / 2 });
    history.add({ timestamp: 11, x: 5, y: 6, theta: 0 });
    const pose = history.findNearest(10, 100);
    expect(pose).toEqual({ timestamp: 10, x: 1, y: 2, theta: Math.PI / 2 });
    expect(applyPose(pose!, 1, 0).x).toBeCloseTo(1);
    expect(applyPose(pose!, 1, 0).y).toBeCloseTo(3);
  });

  it("returns undefined outside the match tolerance and bounds history", () => {
    const history = new PoseHistory(100, 3);
    for (let i = 0; i < 10; i += 1) history.add({ timestamp: i * 10, x: i, y: 0, theta: 0 });
    expect(history.size()).toBeLessThanOrEqual(3);
    expect(history.findNearest(0, 20)).toBeUndefined();
  });

  it("clears history when time moves backwards", () => {
    const history = new PoseHistory(2000, 10);
    history.add({ timestamp: 20, x: 2, y: 0, theta: 0 });
    history.add({ timestamp: 10, x: 1, y: 0, theta: 0 });
    expect(history.size()).toBe(1);
    expect(history.latest()?.x).toBe(1);
  });

  it("[TC-LASER-005] applies configurable angle sign for raw laser", () => {
    expect(polarToCartesian(2, Math.PI / 2, -1).x).toBeCloseTo(0);
    expect(polarToCartesian(2, Math.PI / 2, -1).y).toBeCloseTo(-2);
    expect(polarToCartesian(2, Math.PI / 2, 1).y).toBeCloseTo(2);
  });
});
