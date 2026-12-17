import * as THREE from "three";

/** Renders an optional metric grid and a small world-origin axis marker. */
export class HelpersLayer {
  readonly group = new THREE.Group();
  private readonly grid: THREE.LineSegments;
  private readonly axes: THREE.LineSegments;

  constructor(zIndex: number) {
    this.group.position.z = zIndex;
    this.grid = new THREE.LineSegments(
      buildGridGeometry(),
      new THREE.LineBasicMaterial({ color: 0x6f6f6f, transparent: true, opacity: 0.55 }),
    );
    const axisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 2, 0),
    ]);
    axisGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute([
        1, 0.51, 0.54, 1, 0.51, 0.54,
        0.26, 0.75, 0.4, 0.26, 0.75, 0.4,
      ], 3),
    );
    this.axes = new THREE.LineSegments(
      axisGeometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }),
    );
    this.grid.visible = false;
    this.axes.visible = false;
    this.group.add(this.grid, this.axes);
  }

  setVisible(grid: boolean, axes: boolean): void {
    this.grid.visible = grid;
    this.axes.visible = axes;
  }

  dispose(): void {
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
    this.axes.geometry.dispose();
    (this.axes.material as THREE.Material).dispose();
    this.group.clear();
  }
}

function buildGridGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let coordinate = -100; coordinate <= 100; coordinate += 2) {
    positions.push(coordinate, -100, 0, coordinate, 100, 0);
    positions.push(-100, coordinate, 0, 100, coordinate, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}
