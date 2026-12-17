import * as THREE from "three";
import type { RobotShadowCollectionData, RobotShadowData } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";

export class ShadowLayer {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private lastCollection: RobotShadowCollectionData | null = null;

  constructor(zIndex: number) {
    this.group.position.z = zIndex;
    this.group.add(this.body);
  }

  update(collection: RobotShadowCollectionData, config: LayerConfig): void {
    this.lastCollection = collection;
    this.disposeBody();
    this.group.visible = config.visible;
    const color = new THREE.Color(config.color);
    for (const shadow of collection.shadows) {
      this.drawShadow(shadow, color, config.opacity);
    }
  }

  clear(): void {
    this.lastCollection = null;
    this.disposeBody();
    this.group.visible = false;
  }

  setConfig(config: LayerConfig): void {
    this.group.visible = config.visible;
    if (this.lastCollection) this.update(this.lastCollection, config);
  }

  dispose(): void {
    this.disposeBody();
    this.group.clear();
  }

  private disposeBody(): void {
    this.body.traverse((object) => {
      if (object instanceof THREE.Line) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.body.clear();
  }

  private drawShadow(shadow: RobotShadowData, color: THREE.Color, opacity: number): void {
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
    });
    const arrow = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(shadow.pose.x, shadow.pose.y, 0),
      new THREE.Vector3(
        shadow.pose.x + Math.cos(shadow.pose.theta) * 0.8,
        shadow.pose.y + Math.sin(shadow.pose.theta) * 0.8,
        0,
      ),
    ]);
    this.body.add(new THREE.Line(arrow, material));

    if (shadow.path.length > 1) {
      const geometry = new THREE.BufferGeometry().setFromPoints(
        shadow.path.map((pose) => new THREE.Vector3(pose.x, pose.y, 0)),
      );
      this.body.add(new THREE.Line(geometry, material));
    }
  }
}
