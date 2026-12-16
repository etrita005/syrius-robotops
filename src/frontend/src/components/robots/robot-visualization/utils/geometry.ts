import type { Pose2f } from "../types/dds";

export const IDENTITY_POSE: Pose2f = { timestamp: 0, x: 0, y: 0, theta: 0 };

export function normalizeAngle(angle: number): number {
  let result = angle;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
}

export function applyPose(
  pose: Pose2f,
  x: number,
  y: number,
): { x: number; y: number } {
  const cos = Math.cos(pose.theta);
  const sin = Math.sin(pose.theta);
  return {
    x: pose.x + cos * x - sin * y,
    y: pose.y + sin * x + cos * y,
  };
}

export function applyExtrinsic(
  point: { x: number; y: number },
  extrinsic: Pose2f,
): { x: number; y: number } {
  return applyPose(extrinsic, point.x, point.y);
}

export function polarToCartesian(
  range: number,
  angle: number,
  angleSign = -1,
): { x: number; y: number } {
  return {
    x: range * Math.cos(angle),
    y: angleSign * range * Math.sin(angle),
  };
}

export function distanceSquared(a: Pose2f, b: Pose2f): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export class PoseHistory {
  private readonly windowMs: number;
  private readonly capacity: number;
  private samples: Pose2f[] = [];

  constructor(windowMs = 2000, capacity = 200) {
    this.windowMs = windowMs;
    this.capacity = capacity;
  }

  clear(): void {
    this.samples = [];
  }

  add(sample: Pose2f): void {
    if (!Number.isFinite(sample.timestamp)) return;

    const last = this.samples[this.samples.length - 1];
    if (last && sample.timestamp < last.timestamp) {
      this.clear();
    }

    this.samples.push({ ...sample });
    if (this.samples.length > this.capacity) {
      this.samples.splice(0, this.samples.length - this.capacity);
    }
    this.prune(sample.timestamp);
  }

  latest(): Pose2f | undefined {
    return this.samples[this.samples.length - 1];
  }

  findNearest(timestamp: number, toleranceMs: number): Pose2f | undefined {
    if (!Number.isFinite(timestamp) || this.samples.length === 0) return undefined;
    this.prune(timestamp);

    let best: Pose2f | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const sample of this.samples) {
      const distance = Math.abs(sample.timestamp - timestamp);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = sample;
      }
    }

    if (!best || bestDistance > toleranceMs) return undefined;
    return best;
  }

  size(): number {
    return this.samples.length;
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].timestamp < cutoff) {
      this.samples.shift();
    }
  }
}
