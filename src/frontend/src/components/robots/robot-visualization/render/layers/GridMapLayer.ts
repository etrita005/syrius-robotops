import * as THREE from "three";
import type { GridMapData } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";
import { occupancyRgba, type GridTheme } from "./gridPalette";

export type GridMode = "map" | "cspace";

export class GridMapLayer {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private readonly mode: GridMode;
  private lastMap: GridMapData | null = null;
  private lastConfig: LayerConfig | null = null;
  private theme: GridTheme = "light";

  constructor(mode: GridMode, zIndex: number) {
    this.mode = mode;
    this.group.position.z = zIndex;
  }

  update(map: GridMapData, config: LayerConfig): void {
    this.lastMap = map;
    this.lastConfig = config;
    if (!this.canvas) this.canvas = document.createElement("canvas");
    const canvas = this.canvas;
    if (canvas.width !== map.width || canvas.height !== map.height) {
      canvas.width = map.width;
      canvas.height = map.height;
    }
    const context = canvas.getContext("2d");
    if (!context) return;

    const image = context.createImageData(map.width, map.height);
    const base = new THREE.Color(config.color);
    for (let y = 0; y < map.height; y += 1) {
      const destinationY = map.height - 1 - y;
      for (let x = 0; x < map.width; x += 1) {
        const value = map.cells[x + y * map.width];
        const index = (destinationY * map.width + x) * 4;
        paintCell(image.data, index, value, this.mode, base, config.opacity, this.theme);
      }
    }
    context.putImageData(image, 0, 0);

    if (!this.texture) {
      this.texture = new THREE.CanvasTexture(canvas);
      this.texture.magFilter = THREE.NearestFilter;
      this.texture.minFilter = THREE.NearestFilter;
      this.texture.generateMipmaps = false;
      const material = new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthWrite: false,
      });
      this.mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(map.width * map.resolution, map.height * map.resolution),
        material,
      );
      this.group.add(this.mesh);
    } else {
      this.texture.needsUpdate = true;
    }

    if (this.mesh) {
      this.mesh.scale.set(1, 1, 1);
      this.mesh.geometry.dispose();
      this.mesh.geometry = new THREE.PlaneGeometry(
        map.width * map.resolution,
        map.height * map.resolution,
      );
      this.mesh.position.set(
        map.origin[0] + (map.width * map.resolution) / 2,
        map.origin[1] + (map.height * map.resolution) / 2,
        0,
      );
      this.mesh.material.opacity = 1;
      this.mesh.material.needsUpdate = true;
    }
    this.group.visible = config.visible;
  }

  setConfig(config: LayerConfig): void {
    this.lastConfig = config;
    this.group.visible = config.visible;
    if (this.lastMap) {
      this.update(this.lastMap, config);
    }
  }

  /**
   * @brief Repaints occupancy cells with the calibrated palette for a theme.
   * @param[in] theme Active visual theme.
   * @note Cspace and overlay hues are unchanged; only map occupancy categories
   *       receive the dark-theme luminance separation.
   */
  setTheme(theme: GridTheme): void {
    if (this.theme === theme) {
      return;
    }
    this.theme = theme;
    if (this.lastMap && this.lastConfig) {
      this.update(this.lastMap, this.lastConfig);
    }
  }

  clear(): void {
    this.lastMap = null;
    this.mesh?.geometry.dispose();
    this.mesh?.material.dispose();
    this.texture?.dispose();
    if (this.mesh) this.group.remove(this.mesh);
    this.mesh = null;
    this.texture = null;
  }

  dispose(): void {
    this.clear();
    this.canvas = null;
    this.group.clear();
  }
}

function paintCell(
  data: Uint8ClampedArray,
  index: number,
  value: number,
  mode: GridMode,
  base: THREE.Color,
  opacity: number,
  theme: GridTheme,
): void {
  const alphaScale = Math.max(0, Math.min(1, opacity));
  if (mode === "cspace") {
    if (value > 0 && value !== 125) {
      data[index] = Math.round(base.r * 255);
      data[index + 1] = Math.round(base.g * 255);
      data[index + 2] = Math.round(base.b * 255);
      data[index + 3] = Math.round(255 * alphaScale);
    }
    return;
  }

  const color = occupancyRgba(value, theme);
  if (!color) {
    return;
  }
  data[index] = color[0];
  data[index + 1] = color[1];
  data[index + 2] = color[2];
  data[index + 3] = Math.round(color[3] * alphaScale);
}
