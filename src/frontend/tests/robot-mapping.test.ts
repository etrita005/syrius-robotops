import { describe, expect, it, vi } from "vitest";
import {
  Scene,
  axes,
  distance,
  mask,
  pixelCenter,
  project,
  subscriptions,
  world,
  decodeTile,
} from "../src/components/robots/robot-mapping/scene";
import { decodeMapMarkerPoses } from "../src/components/robots/robot-visualization/dds/decoders/marker";
import { decodeMapAndPath } from "../src/components/robots/robot-visualization/dds/decoders/mapPreview";
import { decodeLaserCartesian } from "../src/components/robots/robot-visualization/dds/decoders/laser";
import type { MapPreviewData } from "../src/components/robots/robot-visualization/types/dds";

const g: MapPreviewData = {
  id: 1,
  width: 100,
  height: 60,
  resolution: 0.1,
  origin: [-4, -2],
  format: "png",
  bytes: new Uint8Array(32),
  sessionId: 0,
  path: [],
  receivedAt: 1,
};
const l: MapPreviewData = { ...g, width: 200, height: 200, resolution: 0.02, origin: [-1, -1] };
const p = { timestamp: 10, x: 2, y: 3, theta: Math.PI / 2 };
const cloud = decodeLaserCartesian({
  timestamp: 10,
  pose: p,
  points: [
    { x: 1, y: 0 },
    { x: 2, y: 3, is_valid: false },
    { x: Infinity, y: 0 },
  ],
});
const marker = { x: 1, y: 2, z: 0.8, qx: 0, qy: 0, qz: 1, qw: 1 };
const tile = () => ({ close: vi.fn() }) as unknown as ImageBitmap;
const scene = () => {
  const s = new Scene(async () => tile());
  s.live = true;
  return s;
};
describe("Mapping plane", () => {
  it("TC-RM-FE-001 pixel centers match at different resolutions", () => {
    expect(pixelCenter(g, 0, 0).x).toBeCloseTo(-3.95);
    expect(pixelCenter(g, 0, 0).y).toBeCloseTo(3.95);
    expect(pixelCenter(g, 99, 59).y).toBeCloseTo(-1.95);
    for (const key of ["x", "y"] as const)
      expect(pixelCenter(g, 50, 29)[key]).toBeCloseTo(pixelCenter(l, 102, 97)[key], 6);
  });
  it("TC-RM-FE-002 masks unknown cells only and subscribes to one cloud", () => {
    const pixels = Uint8ClampedArray.from([0, 100, 150, 255].flatMap((n) => [n, n, n, 255]));
    mask(pixels);
    expect([...pixels].filter((_, i) => i % 4 === 3)).toEqual([255, 255, 0, 255]);
    for (const flag of [true, false]) {
      const names = subscriptions(flag).map((t) => t.wsTopic);
      expect(names).toHaveLength(5);
      expect(names.filter((t) => t.includes("laser"))).toEqual([
        flag ? "nav_filtered_laser_point_cloud" : "nav_laser_point_cloud",
      ]);
    }
  });
  it("TC-RM-FE-003 projects a valid point exactly once using the nearest pose", () => {
    expect(project([p, { ...p, x: 20, timestamp: 10.1 }], cloud)?.points).toEqual([{ x: 2, y: 4 }]);
  });
  it("TC-RM-FE-004 pairs in milliseconds with a bounded history and no fallback", async () => {
    for (const ms of [199, 200, 201])
      expect(Boolean(project([p], { ...cloud, timestamp: 10 + ms / 1000 }))).toBe(ms <= 200);
    const s = scene();
    await s.accept("cloud", cloud, 0);
    await s.accept("pose", p, 10);
    expect(s.laser?.dt).toBe(0);
    for (let i = 0; i < 300; i++) await s.accept("pose", { ...p, timestamp: 10 + i / 1000 }, 11 + i);
    expect(s.history.length).toBe(200);
    await s.accept("pose", { ...p, timestamp: 13 }, 400);
    expect(s.history).toHaveLength(1);
    await s.accept("pose", { ...p, timestamp: 0 }, 500);
    expect(s.laser).toBeUndefined();
    expect(s.history).toEqual([]);
  });
  it("TC-RM-FE-005 projects the normalized marker axes in world coordinates", () => {
    const [m] = decodeMapMarkerPoses({ poses: [marker] });
    const [x, y, z] = axes(m);
    expect(x.y).toBeCloseTo(2.3);
    expect(y.x).toBeCloseTo(0.7);
    expect(z).toEqual({ x: 1, y: 2 });
    expect(() => decodeMapMarkerPoses({ poses: [{ ...marker, qz: 0, qw: 0 }] })).toThrow();
  });
  it("TC-RM-FE-006 quarantines a replay until a live update and clears an empty snapshot", async () => {
    const s = scene();
    await s.accept("markers", [marker], 0);
    expect(s.markers).toBeUndefined();
    await s.accept("global", g, 1);
    expect(s.markers).toBeUndefined();
    await s.accept("markers", [marker, marker], 2);
    expect(s.markers).toHaveLength(2);
    await s.accept("markers", [], 3);
    expect(s.markers).toEqual([]);
  });
  it("TC-RM-FE-007 expires dynamic layers independently", async () => {
    const s = scene();
    await s.accept("pose", p, 0);
    await s.accept("cloud", cloud, 0);
    await s.accept("markers", [], 0);
    await s.accept("markers", [marker], 1);
    s.tick(2999);
    expect(s.laser).toBeDefined();
    s.tick(3001);
    expect(s.laser).toBeUndefined();
    expect(s.pose()).toBeUndefined();
    expect(s.markers).toHaveLength(1);
    s.tick(10002);
    expect(s.markers).toBeUndefined();
  });
  it("TC-RM-FE-008/009 discards old decodes, replaces paths, and isolates sessions", async () => {
    let release!: (image: ImageBitmap) => void;
    const s = new Scene(async (map) =>
      map.id === 1
        ? new Promise<ImageBitmap>((resolve) => {
            release = resolve;
          })
        : tile(),
    );
    s.live = true;
    const old = tile(),
      pending = s.accept("global", g, 0);
    await s.accept("global", { ...g, id: 2 }, 1);
    release(old);
    await pending;
    expect(old.close).toHaveBeenCalledOnce();
    expect(s.maps.global?.g.id).toBe(2);
    const late = s.accept("local", l, 2);
    s.reset();
    release(tile());
    await late;
    expect(s.maps).toEqual({});
  });
  it("TC-RM-FE-010/011 measures on the world plane through camera rotation and resets on reconnect", () => {
    const a = { x: -1, y: -1 };
    const b = world({ x: 40, y: 30 }, { ...a, angle: Math.PI / 2, scale: 10 });
    expect(distance(a, b).length).toBeCloseTo(5);
    expect(distance(b, a).dx).toBeCloseTo(-3);
    expect(distance(a, a).length).toBe(0);
    const s = scene();
    s.measure = [a, b];
    s.reset(false);
    expect(s.measure).toHaveLength(0);
  });
  it("TC-RM-FE-012 rejects oversized and malformed frames", async () => {
    expect(() => decodeMapAndPath({ map_preview: { ...g, width: 10000000 } })).toThrow(/limit/);
    expect(() => decodeLaserCartesian({ points: new Array(200001) })).toThrow();
    await expect(decodeTile(g, false)).rejects.toThrow("Invalid map PNG");
  });
});

describe("Mapping frame boundaries", () => {
  it("TC-RM-FE-003/004 refines an in-window cloud when a closer pose arrives", async () => {
    const s = scene();
    await s.accept("pose", { ...p, x: 8, timestamp: 9.83 }, 0);
    await s.accept("cloud", cloud, 10);
    expect(s.laser?.dt).toBe(170);
    await s.accept("pose", p, 80);
    expect(s.laser?.points).toEqual([{ x: 2, y: 4 }]);
    expect(s.laser?.dt).toBe(0);
    await s.accept("pose", { ...p, x: 9, timestamp: 10.001 }, 90);
    expect(s.laser?.points).toEqual([{ x: 2, y: 4 }]);
    expect(s.ages.cloud).toBe(10);
    s.tick(3011);
    expect(s.laser).toBeUndefined();
  });
  it("TC-RM-FE-004 handles the epoch boundary, continuous unmatched clouds and unsupported clocks", async () => {
    const epoch = 1730077777.888;
    expect(project([{ ...p, timestamp: epoch }], { ...cloud, timestamp: epoch + 0.2 })?.dt).toBe(200);
    expect(project([{ ...p, timestamp: epoch }], { ...cloud, timestamp: epoch + 0.20001 })).toBeUndefined();
    const s = scene();
    await s.accept("global", g, 0);
    await s.accept("pose", p, 0);
    for (let ms = 0; ms <= 300; ms += 50) {
      await s.accept("cloud", { ...cloud, timestamp: 11 + ms / 1000 }, ms);
      s.tick(ms);
    }
    expect(s.hint).toContain("200 ms");
    expect(s.laser).toBeUndefined();
    await s.accept("cloud", { ...cloud, timestamp: epoch * 1000 }, 310);
    expect(s.hint).toContain("Invalid sample time");
    expect(s.maps.global?.g).toBe(g);
    expect(s.pose()).toBe(p);
    await s.accept("pose", { ...p, timestamp: 9 }, 320);
    expect(s.pose()).toBeUndefined();
    expect(s.maps).toEqual({});
  });
  it("TC-RM-FE-006/008/011 cannot overlay a frozen local map or replayed marker after rejoining", async () => {
    const s = scene();
    await s.accept("global", g, 0);
    await s.accept("local", l, 5);
    const image = s.maps.local!.image;
    s.measure = [p];
    s.reset(false);
    expect(s.updated).toBeDefined();
    expect(s.maps.local?.image).toBe(image);
    expect(s.measurementClearedUntil).toBeGreaterThan(0);
    await s.accept("markers", [marker], 20);
    await s.accept("markers", [marker], 25);
    expect(s.markers).toBeUndefined();
    await s.accept("global", { ...g, id: 0 }, 30);
    expect(s.markers).toBeUndefined();
    expect(s.maps.local).toBeUndefined();
    expect(image.close).toHaveBeenCalledOnce();
    await s.accept("markers", [marker], 35);
    expect(s.markers).toHaveLength(1);
  });
  it("TC-RM-FE-007/008 ignores duplicate or regressing IDs independently and masks a frozen layer", async () => {
    const s = scene();
    await s.accept("local", l, 0);
    await s.accept("global", { ...g, id: 7 }, 1000);
    await s.accept("global", { ...g, id: 6 }, 5000);
    await s.accept("global", { ...g, id: 7 }, 6000);
    expect(s.maps.global?.g.id).toBe(7);
    expect(s.ages.global).toBe(1000);
    expect(s.visibleMap("local", 10500)).toBe(false);
    expect(s.visibleMap("global", 10500)).toBe(true);
    expect(s.visibleMap("local", 12000)).toBe(true);
    s.reset();
    await s.accept("global", g, 13000);
    expect(s.maps.global?.g.id).toBe(1);
  });
});
