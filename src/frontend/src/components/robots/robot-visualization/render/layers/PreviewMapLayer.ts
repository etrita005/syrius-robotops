import * as THREE from "three";
import { MAX_MAP_CELLS } from "../../config/topics";
import type { MapPreviewData } from "../../types/dds";
import type { LayerConfig } from "../../types/visualization";

export class PreviewMapLayer {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private texture: THREE.Texture | null = null;
  private pathLine: THREE.Line | null = null;
  private generation = 0;
  private currentSession = -1;

  constructor(zIndex: number) {
    this.group.position.z = zIndex;
  }

  async update(preview: MapPreviewData, config: LayerConfig): Promise<void> {
    this.group.visible = config.visible;
    if (!config.visible) return;
    const generation = ++this.generation;

    if (this.currentSession !== preview.sessionId) {
      this.currentSession = preview.sessionId;
      this.clearPath();
    }

    let image: TexImageSource;
    try {
      image = await decodePreviewImage(preview);
    } catch {
      return;
    }
    if (generation !== this.generation) {
      if (image instanceof ImageBitmap) image.close();
      return;
    }

    let canvas: HTMLCanvasElement;
    try {
      canvas = toCanvas(image);
    } catch {
      return;
    }

    if (!this.mesh) {
      const material = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
      });
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      this.group.add(this.mesh);
    }

    this.texture?.dispose();
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.mesh.material.map = this.texture;
    this.mesh.material.opacity = config.opacity;
    this.mesh.material.needsUpdate = true;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(
      preview.width * preview.resolution,
      preview.height * preview.resolution,
    );
    this.mesh.position.set(
      preview.origin[0] + (preview.width * preview.resolution) / 2,
      preview.origin[1] + (preview.height * preview.resolution) / 2,
      0,
    );

    if (this.pathLine) {
      this.clearPath();
    }
    if (preview.path.length > 1) {
      const geometry = new THREE.BufferGeometry().setFromPoints(
        preview.path.map((pose) => new THREE.Vector3(pose.x, pose.y, 0)),
      );
      this.pathLine = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({ color: config.color }),
      );
      this.group.add(this.pathLine);
    }
  }

  clear(): void {
    this.generation += 1;
    this.clearPath();
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.group.remove(this.mesh);
    }
    this.texture?.dispose();
    this.texture = null;
    this.mesh = null;
    this.currentSession = -1;
    this.group.visible = false;
  }

  setConfig(config: LayerConfig): void {
    this.group.visible = config.visible;
    if (this.mesh) this.mesh.material.opacity = config.opacity;
  }

  dispose(): void {
    this.generation += 1;
    this.clearPath();
    this.mesh?.geometry.dispose();
    this.mesh?.material.dispose();
    this.texture?.dispose();
    this.group.clear();
    this.mesh = null;
    this.texture = null;
  }

  private clearPath(): void {
    if (!this.pathLine) return;
    this.pathLine.geometry.dispose();
    (this.pathLine.material as THREE.Material).dispose();
    this.group.remove(this.pathLine);
    this.pathLine = null;
  }
}

async function decodePreviewImage(preview: MapPreviewData): Promise<TexImageSource> {
  if (preview.format === "png" || preview.format === "jpg") {
    const mime = preview.format === "png" ? "image/png" : "image/jpeg";
    const bytes = preview.bytes.buffer.slice(
      preview.bytes.byteOffset,
      preview.bytes.byteOffset + preview.bytes.byteLength,
    ) as ArrayBuffer;
    return createImageBitmap(new Blob([bytes], { type: mime }));
  }
  if (preview.format === "pgm") {
    return decodePgm(preview.bytes);
  }
  return decodeRaw(preview);
}

function decodeRaw(preview: MapPreviewData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = preview.width;
  canvas.height = preview.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  const image = context.createImageData(preview.width, preview.height);
  for (let y = 0; y < preview.height; y += 1) {
    const destinationY = preview.height - 1 - y;
    for (let x = 0; x < preview.width; x += 1) {
      const value = preview.bytes[x + y * preview.width] ?? 0;
      const index = (destinationY * preview.width + x) * 4;
      image.data[index] = value;
      image.data[index + 1] = value;
      image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function decodePgm(bytes: Uint8Array): HTMLCanvasElement {
  let offset = 0;
  const token = (): string => {
    while (offset < bytes.length && /\s/.test(String.fromCharCode(bytes[offset]))) offset += 1;
    const start = offset;
    while (offset < bytes.length && !/\s/.test(String.fromCharCode(bytes[offset]))) offset += 1;
    return new TextDecoder().decode(bytes.subarray(start, offset));
  };

  if (token() !== "P5") throw new Error("unsupported PGM");
  const width = Number(token());
  const height = Number(token());
  const maxValue = Number(token());
  offset += 1;
  if (!Number.isInteger(width) || !Number.isInteger(height) || !Number.isInteger(maxValue)) {
    throw new Error("invalid PGM header");
  }
  if (width <= 0 || height <= 0 || width * height > MAX_MAP_CELLS || maxValue <= 0 || maxValue > 255) {
    throw new Error("unsupported PGM dimensions or range");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    const destinationY = height - 1 - y;
    for (let x = 0; x < width; x += 1) {
      const value = bytes[offset + x + y * width] ?? 0;
      const gray = Math.round((value / Math.max(1, maxValue)) * 255);
      const index = (destinationY * width + x) * 4;
      image.data[index] = gray;
      image.data[index + 1] = gray;
      image.data[index + 2] = gray;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function toCanvas(image: TexImageSource): HTMLCanvasElement {
  if (image instanceof HTMLCanvasElement) return image;
  if (image instanceof ImageBitmap) {
    try {
      if (image.width * image.height > MAX_MAP_CELLS) throw new Error("preview image exceeds the cell limit");
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas unavailable");
      context.drawImage(image, 0, 0);
      return canvas;
    } finally {
      image.close();
    }
  }
  throw new Error("unsupported preview image");
}
