import type { LaserFrame, MapPreviewData, Pose2f } from "../robot-visualization/types/dds";
import type { MapMarkerPose } from "../robot-visualization/dds/decoders/marker";
import { TOPICS_BY_WS, MAX_PATH_POSES } from "../robot-visualization/config/topics";
export type Point = { x: number; y: number };
export type View = Point & { angle: number; scale: number };
export const topics = {
  global: "slam_v2_global_map",
  local: "slam_v2_local_map",
  pose: "slam_pose",
  cloud: "nav_laser_point_cloud",
  markers: "slam_mapping_marker_pose",
};
export type Layer = keyof typeof topics;
export const layers = Object.keys(topics) as Layer[];
export function subscriptions(filtered = false) {
  return layers.map((k) =>
    TOPICS_BY_WS.get(filtered && k === "cloud" ? "nav_filtered_laser_point_cloud" : topics[k])!,
  );
}
export const distance = (a: Point, b: Point) => ({
  dx: b.x - a.x,
  dy: b.y - a.y,
  length: Math.hypot(b.x - a.x, b.y - a.y),
});
export const pixelCenter = (g: MapPreviewData, u: number, v: number) => ({
  x: g.origin[0] + (u + 0.5) * g.resolution,
  y: g.origin[1] + (g.height - v - 0.5) * g.resolution,
});
export const world = (p: Point, v: View) => ({
  x: v.x + (p.x * Math.cos(v.angle) + p.y * Math.sin(v.angle)) / v.scale,
  y: v.y + (p.x * Math.sin(v.angle) - p.y * Math.cos(v.angle)) / v.scale,
});
export function axes({ x, y, qx: a, qy: b, qz: c, qw: d }: MapMarkerPose) {
  return [
    [1 - 2 * (b * b + c * c), 2 * (a * b + c * d)],
    [2 * (a * b - c * d), 1 - 2 * (a * a + c * c)],
    [2 * (a * c + b * d), 2 * (b * c - a * d)],
  ].map(([dx, dy]) => ({ x: x + 0.3 * dx, y: y + 0.3 * dy }));
}
// Device samples use seconds. Reject epoch millisecond and finer clocks.
const validTime = (t: number) => Number.isFinite(t) && t > 0 && t < 1e11;
const micros = (seconds: number) => Math.round(seconds * 1e6);
export function project(history: Pose2f[], cloud: LaserFrame) {
  if (!history.length || !validTime(cloud.timestamp) || cloud.kind !== "cartesian") return;
  const delta = (p: Pose2f) => Math.abs(micros(p.timestamp) - micros(cloud.timestamp)) / 1000;
  const p = history.reduce((a, b) => (delta(a) <= delta(b) ? a : b));
  if (!validTime(p.timestamp) || delta(p) > 200) return;
  const c = Math.cos(p.theta),
    s = Math.sin(p.theta);
  return {
    dt: delta(p),
    points: cloud.points
      .filter((v) => v.valid && Number.isFinite(v.x) && Number.isFinite(v.y))
      .map((v) => ({ x: p.x + c * v.x - s * v.y, y: p.y + s * v.x + c * v.y })),
  };
}
export function mask(data: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i];
    if (gray === 150) data[i + 3] = 0;
    else {
      data[i] = gray * 0.25;
      data[i + 1] = gray * 0.8;
      data[i + 2] = gray * 0.85;
    }
  }
}
export async function decodeTile(g: MapPreviewData, local: boolean) {
  const header = new DataView(g.bytes.buffer, g.bytes.byteOffset, g.bytes.length);
  if (
    g.format !== "png" ||
    g.path.length > MAX_PATH_POSES ||
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(16) !== g.width ||
    header.getUint32(20) !== g.height
  )
    throw new Error("Invalid map PNG");
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(g.bytes)], { type: "image/png" }), {
    colorSpaceConversion: "none",
  });
  if (!local) return bitmap;
  try {
    const canvas = new OffscreenCanvas(g.width, g.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, g.width, g.height);
    mask(pixels.data);
    ctx.putImageData(pixels, 0, 0);
    return canvas.transferToImageBitmap();
  } finally {
    bitmap.close();
  }
}
type Tile = { image: ImageBitmap; g: MapPreviewData };
export class Scene {
  maps: Partial<Record<"global" | "local", Tile>> = {};
  ages: Partial<Record<Layer, number>> = {};
  updated?: number;
  history: Pose2f[] = [];
  laser?: ReturnType<typeof project>;
  markers?: MapMarkerPose[];
  hint = "";
  measurementClearedUntil = 0;
  measure: Point[] = [];
  view: View = { x: 0, y: 0, scale: 50, angle: 0 };
  follow = false;
  fit = true;
  live = false;
  generation = 0;
  private frozen = false;
  private lastPose = 0;
  private unmatchedSince?: number;
  private newest: Partial<Record<"global" | "local", number>> = {};
  private markerBoundary = false;
  private markerSeen = false;
  private pending?: { frame: LaserFrame; at: number };
  private lastCloud = 0;
  private serial = { global: 0, local: 0 };
  constructor(private tile = decodeTile) {}
  reset(clearMap = true) {
    this.generation++;
    this.newest = {};
    this.frozen = !clearMap && !!this.updated;
    this.lastPose = 0;
    this.unmatchedSince = undefined;
    this.serial.global++;
    this.serial.local++;
    if (clearMap) {
      for (const k of ["global", "local"] as const) this.maps[k]?.image.close();
      this.maps = {};
      this.fit = true;
      this.follow = false;
      this.updated = undefined;
    }
    this.markerBoundary = false;
    this.markerSeen = false;
    this.ages = {};
    this.markers = undefined;
    this.history = [];
    this.laser = undefined;
    this.pending = undefined;
    this.lastCloud = 0;
    if (this.measure.length) this.measurementClearedUntil = performance.now() + 4000;
    this.hint = "";
    this.measure = [];
  }
  pose() {
    return this.history[this.history.length - 1] as Pose2f | undefined;
  }
  visibleMap(k: "local" | "global", now: number) {
    const fresh = (key: "local" | "global") => now - (this.ages[key] ?? -Infinity) <= 10000;
    return !!this.maps[k] && (fresh(k) || (!fresh("local") && !fresh("global")));
  }
  tick(now: number) {
    if (now - (this.ages.pose ?? 0) > 3000) {
      this.history = [];
      this.laser = undefined;
    }
    if (now - (this.ages.cloud ?? 0) > 3000) this.laser = undefined;
    if (this.pending && now - this.pending.at > 200) this.pending = undefined;
    if (this.unmatchedSince !== undefined && now - this.unmatchedSince > 200)
      this.hint = "No matching pose within 200 ms";
    if (now - (this.ages.markers ?? 0) > 10000) this.markers = undefined;
  }
  async accept(key: Layer, value: unknown, now: number) {
    if (!this.live) return;
    if (this.frozen) this.reset();
    if (key === "global" || key === "local") {
      const g = value as MapPreviewData;
      if (g.id <= (this.newest[key] ?? -1)) return;
      this.newest[key] = g.id;
      const serial = ++this.serial[key];
      try {
        const image = await this.tile(g, key === "local");
        if (this.serial[key] !== serial || !this.live) {
          image.close();
          return;
        }
        this.maps[key]?.image.close();
        this.maps[key] = { g, image };
        if (this.markerSeen) this.markerBoundary = true;
        this.updated = Date.now();
      } catch {
        if (this.serial[key] === serial) {
          this.newest[key] = this.maps[key]?.g.id;
          this.hint = "Invalid map preview";
        }
        return;
      }
    } else if (key === "markers") {
      const m = value as MapMarkerPose[];
      if (!m.length) this.markerBoundary = true;
      if (!this.markerSeen) {
        this.markerSeen = true;
        if (this.maps.global || this.maps.local) this.markerBoundary = true;
        if (m.length) return;
      }
      if (!this.markerBoundary) return;
      this.markers = m;
    } else {
      const frame = value as Pose2f | LaserFrame;
      const t = frame.timestamp;
      if (!validTime(t)) {
        if (key === "pose") this.history = [];
        delete this.ages[key];
        this.laser = undefined;
        this.pending = undefined;
        this.unmatchedSince = undefined;
        this.hint = "Invalid sample time. Check the device clock.";
        return;
      }
      if (t < (key === "pose" ? this.lastPose : this.lastCloud)) {
        this.reset();
        this.hint = "Sample clock changed. Pairing reset.";
        return;
      }
      if (key === "pose") {
        this.lastPose = t;
        this.history = this.history.filter((p) => p.timestamp >= t - 2).slice(-199);
        this.history.push(frame as Pose2f);
      } else {
        this.lastCloud = t;
        this.laser = undefined;
        this.unmatchedSince ??= now;
        this.pending = { frame: frame as LaserFrame, at: now };
      }
      if (this.pending && now - this.pending.at <= 200) {
        const result = project(this.history, this.pending.frame);
        if (result && (!this.laser || result.dt < this.laser.dt)) {
          this.laser = result;
          this.unmatchedSince = undefined;
          this.hint = "";
        }
        if (this.lastPose >= this.pending.frame.timestamp) this.pending = undefined;
      }
    }
    this.ages[key] = now;
  }
}
