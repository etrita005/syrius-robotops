import * as THREE from "three";
import type { PathData } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";

export class PathLayer {
  readonly group = new THREE.Group();
  private line: THREE.Line | null = null;
  private goal: THREE.Line | null = null;
  private readonly material: THREE.LineBasicMaterial;

  constructor(zIndex: number, color: string) {
    this.group.position.z = zIndex;
    this.material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
    });
  }

  update(path: PathData, config: LayerConfig): void {
    this.clearGeometry();
    this.group.visible = config.visible;
    this.material.color.set(config.color);
    this.material.opacity = config.opacity;
    if (path.empty || path.poses.length < 1) return;

    const points = path.poses.map(
      (pose) => new THREE.Vector3(pose.x, pose.y, 0),
    );
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.line = new THREE.Line(geometry, this.material);
    this.group.add(this.line);

    if (path.goal) {
      const goalGeometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(path.goal.x, path.goal.y, 0),
        new THREE.Vector3(
          path.goal.x + Math.cos(path.goal.theta) * 0.6,
          path.goal.y + Math.sin(path.goal.theta) * 0.6,
          0,
        ),
      ]);
      this.goal = new THREE.Line(goalGeometry, this.material);
      this.group.add(this.goal);
    }
  }

  clear(): void {
    this.clearGeometry();
  }

  setConfig(config: LayerConfig): void {
    this.group.visible = config.visible;
    this.material.color.set(config.color);
    this.material.opacity = config.opacity;
  }

  dispose(): void {
    this.clearGeometry();
    this.material.dispose();
    this.group.clear();
  }

  private clearGeometry(): void {
    if (this.line) {
      this.line.geometry.dispose();
      this.group.remove(this.line);
      this.line = null;
    }
    if (this.goal) {
      this.goal.geometry.dispose();
      this.group.remove(this.goal);
      this.goal = null;
    }
  }
}
