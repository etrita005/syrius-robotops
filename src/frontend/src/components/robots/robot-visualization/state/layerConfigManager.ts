import { createDefaultLayerConfigs, LAYER_DEFINITIONS, selectedLaserTopic } from "../config/topics";
import type { LayerConfig } from "../types/visualization";

const STORAGE_KEY = "robot_visualization_layers_v1";

type Listener = () => void;

export class LayerConfigManager {
  private configs: Record<string, LayerConfig>;
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.configs = this.restore() ?? createDefaultLayerConfigs();
  }

  getAll(): Record<string, LayerConfig> {
    return Object.fromEntries(
      Object.entries(this.configs).map(([id, config]) => [id, { ...config }]),
    );
  }

  get(id: string): LayerConfig | undefined {
    const config = this.configs[id];
    return config ? { ...config } : undefined;
  }

  setVisible(id: string, visible: boolean): void {
    this.update(id, { visible });
  }

  update(id: string, patch: Partial<LayerConfig>): void {
    const current = this.configs[id];
    if (!current) return;
    this.configs = {
      ...this.configs,
      [id]: { ...current, ...patch },
    };
    this.persist();
    this.listeners.forEach((listener) => listener());
  }

  move(id: string, delta: -1 | 1): void {
    const ordered = Object.entries(this.configs)
      .filter(([layerId]) => this.configs[layerId])
      .sort(([, a], [, b]) => a.order - b.order);
    const index = ordered.findIndex(([layerId]) => layerId === id);
    const target = index >= 0 ? ordered[index + delta] : undefined;
    if (!target) return;

    const current = this.configs[id];
    const other = this.configs[target[0]];
    this.configs = {
      ...this.configs,
      [id]: { ...current, order: other.order },
      [target[0]]: { ...other, order: current.order },
    };
    this.persist();
    this.listeners.forEach((listener) => listener());
  }

  setAll(configs: Record<string, LayerConfig>): void {
    this.configs = { ...configs };
    this.persist();
    this.listeners.forEach((listener) => listener());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.configs));
    } catch {
      // localStorage may be unavailable; in-memory configuration still works.
    }
  }

  private restore(): Record<string, LayerConfig> | undefined {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object") return undefined;
      const defaults = createDefaultLayerConfigs();
      const result = { ...defaults };
      for (const [id, value] of Object.entries(parsed)) {
        if (!defaults[id] || !value || typeof value !== "object") continue;
        const patch = value as Partial<LayerConfig>;
        result[id] = {
          ...defaults[id],
          ...(id === "laser" ? { laserSource: selectedLaserTopic(patch.laserSource) } : {}),
          ...(typeof patch.visible === "boolean" &&
              !LAYER_DEFINITIONS.some((layer) => layer.id === id && layer.group === "image")
            ? { visible: patch.visible } : {}),
          ...(typeof patch.opacity === "number" && Number.isFinite(patch.opacity)
            ? { opacity: Math.max(0, Math.min(1, patch.opacity)) }
            : {}),
          ...(typeof patch.color === "string" ? { color: patch.color } : {}),
          ...(typeof patch.pointSize === "number" && Number.isFinite(patch.pointSize)
            ? { pointSize: Math.max(1, Math.min(20, patch.pointSize)) }
            : {}),
          ...(typeof patch.maxPoints === "number" && Number.isFinite(patch.maxPoints)
            ? { maxPoints: Math.max(100, Math.min(200_000, Math.floor(patch.maxPoints))) }
            : {}),
          ...(typeof patch.order === "number" && Number.isFinite(patch.order)
            ? { order: Math.max(0, Math.floor(patch.order)) }
            : {}),
          ...(typeof patch.deviceId === "number" && Number.isFinite(patch.deviceId)
            ? { deviceId: Math.max(0, Math.floor(patch.deviceId)) }
            : {}),
        };
      }
      return result;
    } catch {
      return undefined;
    }
  }
}
