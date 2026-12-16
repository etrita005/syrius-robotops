import { describe, expect, it } from "vitest";
import { LatestDataStore } from "../../src/components/robots/robot-visualization/state/latestDataStore";

describe("[TC-PATH-009 / TC-CONN] Latest value and status semantics", () => {
  it("distinguishes waiting, valid, empty and stale states", () => {
    const store = new LatestDataStore();
    store.markWaiting("nav_route_path");
    expect(store.getStatus("nav_route_path")).toBe("waiting");
    expect(store.get("nav_route_path")?.value).toBeUndefined();

    store.set("nav_route_path", { empty: true }, 1);
    expect(store.getStatus("nav_route_path")).toBe("valid");
    expect(store.get("nav_route_path")?.value).toEqual({ empty: true });

    store.markStaleAll();
    expect(store.getStatus("nav_route_path")).toBe("stale");
    expect(store.get("nav_route_path")?.value).toEqual({ empty: true });
  });

  it("reports TTL-based stale status without mutating the stored sample", () => {
    const store = new LatestDataStore();
    store.set("nav_dwa_path", { poses: [] }, 1);
    expect(store.getStatus("nav_dwa_path", 1000, Date.now())).toBe("valid");
    expect(store.getStatus("nav_dwa_path", 1000, Date.now() + 2000)).toBe("stale");
  });

  it("clears values and notifies waiting state on robot switch", () => {
    const store = new LatestDataStore();
    const seen: string[] = [];
    store.subscribe((topic, sample) => seen.push(`${topic}:${sample.status}`));
    store.set("slam_pose", { x: 1, y: 2, theta: 0 });
    store.clear();
    expect(store.get("slam_pose")).toBeUndefined();
    expect(seen).toContain("slam_pose:waiting");
  });

  it("clears a path locally, keeps its detail, and restores on the next update", () => {
    const store = new LatestDataStore();
    const seen: string[] = [];
    store.subscribe((topic, sample) => seen.push(`${topic}:${sample.status}`));
    store.set("nav_global_path", { poses: [{ x: 1 }, { x: 2 }] });
    store.clearLocal("nav_global_path");
    expect(store.getStatus("nav_global_path")).toBe("cleared");
    expect(store.get("nav_global_path")?.value).toEqual({
      poses: [{ x: 1 }, { x: 2 }],
    });
    expect(seen).toContain("nav_global_path:cleared");

    store.set("nav_global_path", { poses: [{ x: 3 }] });
    expect(store.getStatus("nav_global_path")).toBe("valid");
    expect(store.get("nav_global_path")?.value).toEqual({ poses: [{ x: 3 }] });
  });
});
