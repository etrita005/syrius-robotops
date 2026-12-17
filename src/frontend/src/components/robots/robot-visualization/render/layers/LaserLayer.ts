import * as THREE from "three";
import type { LaserFrame, Pose2f } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";
import {
  applyExtrinsic,
  applyPose,
  polarToCartesian,
  PoseHistory,
} from "../../utils/geometry";

export interface LaserLayerOptions {
  angleSign: number;
  extrinsic: Pose2f;
  poseToleranceMs: number;
}

export class LaserLayer {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.PointsMaterial({
    size: 2,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: false,
  });
  private readonly points = new THREE.Points(this.geometry, this.material);
  private readonly poseHistory: PoseHistory;
  private options: LaserLayerOptions;
  private lastFrame: LaserFrame | null = null;

  constructor(zIndex: number, poseHistory: PoseHistory, options: LaserLayerOptions) {
    this.group.position.z = zIndex;
    this.poseHistory = poseHistory;
    this.options = options;
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(0), 3),
    );
    this.geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(0), 3),
    );
    this.group.add(this.points);
  }

  update(frame: LaserFrame, config: LayerConfig): void {
    this.lastFrame = frame;
    const pose =
      this.poseHistory.findNearest(frame.timestamp, this.options.poseToleranceMs) ??
      this.poseHistory.latest();
    const limit = Math.max(1, config.maxPoints);
    const step = Math.max(1, Math.ceil(frame.points.length / limit));
    const count = Math.ceil(frame.points.length / step);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    let written = 0;

    for (let i = 0; i < frame.points.length; i += step) {
      const point = frame.points[i];
      if (!point.valid || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      if (config.deviceId !== undefined && point.deviceId !== config.deviceId) continue;

      let local =
        frame.kind === "polar"
          ? polarToCartesian(point.x, point.y, this.options.angleSign)
          : { x: point.x, y: point.y };
      if (frame.kind === "polar") {
        local = applyExtrinsic(local, this.options.extrinsic);
      }
      const world = pose ? applyPose(pose, local.x, local.y) : local;
      positions[written * 3] = world.x;
      positions[written * 3 + 1] = world.y;
      positions[written * 3 + 2] = 0;

      const base = new THREE.Color(config.color);
      const intensity = Number.isFinite(point.intensity)
        ? Math.max(0, Math.min(1, point.intensity))
        : 0.5;
      const color = point.intensity > 0
        ? new THREE.Color().setHSL(0.6 - intensity * 0.6, 0.9, 0.55)
        : base;
      colors[written * 3] = color.r;
      colors[written * 3 + 1] = color.g;
      colors[written * 3 + 2] = color.b;
      written += 1;
    }

    const positionAttribute = new THREE.BufferAttribute(positions.subarray(0, written * 3), 3);
    const colorAttribute = new THREE.BufferAttribute(colors.subarray(0, written * 3), 3);
    this.geometry.setAttribute("position", positionAttribute);
    this.geometry.setAttribute("color", colorAttribute);
    this.geometry.setDrawRange(0, written);
    this.geometry.computeBoundingSphere();
    this.group.visible = config.visible;
    this.material.size = config.pointSize;
    this.material.opacity = config.opacity;
    this.material.needsUpdate = true;
  }

  setConfig(config: LayerConfig): void {
    this.group.visible = config.visible;
    this.material.size = config.pointSize;
    this.material.opacity = config.opacity;
    if (this.lastFrame) this.update(this.lastFrame, config);
  }

  clear(): void {
    this.lastFrame = null;
    this.geometry.setDrawRange(0, 0);
    this.group.visible = false;
  }

  setOptions(options: LaserLayerOptions): void {
    this.options = options;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}
