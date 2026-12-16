import { useCallback, useEffect, useState } from "react";
import { LayerConfigManager } from "../state/layerConfigManager";
import type { LayerConfig } from "../types/visualization";

export function useLayerConfigs(): {
  configs: Record<string, LayerConfig>;
  setVisible: (id: string, visible: boolean) => void;
  update: (id: string, patch: Partial<LayerConfig>) => void;
  move: (id: string, delta: -1 | 1) => void;
} {
  const [manager] = useState(() => new LayerConfigManager());
  const [configs, setConfigs] = useState(() => manager.getAll());

  useEffect(() => {
    const unsubscribe = manager.subscribe(() => {
      setConfigs(manager.getAll());
    });
    return unsubscribe;
  }, [manager]);

  const setVisible = useCallback((id: string, visible: boolean) => {
    manager.setVisible(id, visible);
  }, [manager]);

  const update = useCallback((id: string, patch: Partial<LayerConfig>) => {
    manager.update(id, patch);
  }, [manager]);

  const move = useCallback((id: string, delta: -1 | 1) => {
    manager.move(id, delta);
  }, [manager]);

  return { configs, setVisible, update, move };
}
