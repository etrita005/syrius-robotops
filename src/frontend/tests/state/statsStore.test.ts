import { afterEach, describe, expect, it, vi } from "vitest";
import { StatsStore } from "../../src/components/robots/robot-visualization/state/statsStore";

afterEach(() => {
  vi.useRealTimers();
});

describe("[TC-STATS-001] Statistics counters", () => {
  it("tracks received, decoded, errors, drops and rates independently", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const store = new StatsStore();
    store.recordReceived("slam_pose", 100, 1);
    store.recordDecoded("slam_pose", "640x400");
    store.recordReceived("slam_pose", 80, 2);
    store.recordError("slam_pose");
    store.recordDropped("nav_route_path");

    const first = store.snapshot(1000);
    const pose = first.find((entry) => entry.topic === "slam_pose");
    expect(pose).toMatchObject({
      received: 2,
      decoded: 1,
      decodeErrors: 1,
      lastBytes: 80,
      lastSourceTimestamp: 2,
      detail: "640x400",
    });
    expect(pose?.rateHz).toBe(2);

    const second = store.snapshot(2000);
    const idle = second.find((entry) => entry.topic === "slam_pose");
    expect(idle?.rateHz).toBe(0);
    expect(second.find((entry) => entry.topic === "nav_route_path")?.dropped).toBe(1);
  });
});
