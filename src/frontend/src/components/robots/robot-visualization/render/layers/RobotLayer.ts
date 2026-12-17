import * as THREE from "three";
import type { Pose2f, RobotShapeData } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";

export class RobotLayer {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly arrow: THREE.Line;
  private shape: RobotShapeData | null = null;
  private poseReceived = false;
  private pose: Pose2f = { timestamp: 0, x: 0, y: 0, theta: 0 };

  constructor(zIndex: number) {
    this.group.position.z = zIndex;
    this.group.visible = false;
    this.group.add(this.body);
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0.65, 0.3, 0),
    ]);
    this.arrow = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({ color: 0x24a148 }),
    );
    this.group.add(this.arrow);
  }

  updatePose(pose: Pose2f, config: LayerConfig): void {
    this.pose = pose;
    this.poseReceived = true;
    this.group.visible = config.visible;
    this.group.position.set(pose.x, pose.y, this.group.position.z);
    this.group.rotation.z = pose.theta;
    (this.arrow.material as THREE.LineBasicMaterial).color.set(config.color);
  }

  updateShape(shape: RobotShapeData, config: LayerConfig): void {
    this.shape = shape;
    this.group.visible = config.visible && this.poseReceived;
    this.rebuildShape(config);
  }

  setConfig(config: LayerConfig): void {
    this.group.visible = config.visible && this.poseReceived;
    (this.arrow.material as THREE.LineBasicMaterial).color.set(config.color);
    this.rebuildShape(config);
  }

  clearPose(): void {
    this.poseReceived = false;
    this.group.visible = false;
  }

  clearShape(): void {
    this.shape = null;
    this.disposeBody();
  }

  getPose(): Pose2f {
    return { ...this.pose };
  }

  private rebuildShape(config: LayerConfig): void {
    this.disposeBody();
    if (!this.shape) return;
    const material = new THREE.LineBasicMaterial({
      color: config.color,
      transparent: true,
      opacity: config.opacity,
    });

    for (const polygon of this.shape.polygons) {
      const points = polygon.map(([x, y]) => new THREE.Vector3(x, y, 0));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      this.body.add(new THREE.LineLoop(geometry, material));
    }

    const circleGeometry = new THREE.BufferGeometry();
    const vertices: number[] = [];
    for (const circle of this.shape.circles) {
      const segments = 18;
      for (let i = 0; i < segments; i += 1) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        vertices.push(
          circle.x + Math.cos(a0) * circle.radius,
          circle.y + Math.sin(a0) * circle.radius,
          0,
          circle.x + Math.cos(a1) * circle.radius,
          circle.y + Math.sin(a1) * circle.radius,
          0,
        );
      }
    }
    if (vertices.length > 0) {
      circleGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
      this.body.add(new THREE.LineSegments(circleGeometry, material));
    }
  }

  private disposeBody(): void {
    this.body.traverse((object) => {
      if (object instanceof THREE.Line || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
    });
    this.body.clear();
  }

  dispose(): void {
    this.disposeBody();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.LineSegments) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material.dispose();
      }
    });
    this.group.clear();
    this.shape = null;
  }
}
