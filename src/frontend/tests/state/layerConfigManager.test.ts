import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultLayerConfigs } from "../../src/components/robots/robot-visualization/config/topics";
import { LayerConfigManager } from "../../src/components/robots/robot-visualization/state/layerConfigManager";

beforeEach(() => {
  localStorage.clear();
});

describe("[TC-UI-001 / TC-UI-005] Layer configuration persistence", () => {
  it("updates visibility and opacity and restores them", () => {
    const manager = new LayerConfigManager();
    manager.setVisible("global_map", false);
    manager.update("laser", { opacity: 0.3, pointSize: 5 });

    const restored = new LayerConfigManager();
    expect(restored.get("global_map")?.visible).toBe(false);
    expect(restored.get("laser")?.opacity).toBe(0.3);
    expect(restored.get("laser")?.pointSize).toBe(5);
  });

  it("clamps corrupted or out-of-range persisted values", () => {
    localStorage.setItem(
      "robot_visualization_layers_v1",
      JSON.stringify({ laser: { opacity: 9, pointSize: -4, maxPoints: 99999999 }, unknown: {} }),
    );
    const manager = new LayerConfigManager();
    expect(manager.get("laser")?.opacity).toBe(1);
    expect(manager.get("laser")?.pointSize).toBe(1);
    expect(manager.get("laser")?.maxPoints).toBe(200_000);
  });

  it("moves scene layers and persists their order", () => {
    const manager = new LayerConfigManager();
    const before = manager.get("laser")?.order ?? 0;
    manager.move("laser", -1);
    expect(manager.get("laser")?.order).toBe(before - 1);
    expect(new LayerConfigManager().get("laser")?.order).toBe(before - 1);
  });

  it("keeps defaults for missing layers and notifies subscribers", () => {
    const manager = new LayerConfigManager();
    const configs = manager.getAll();
    expect(configs.robot.visible).toBe(true);
    let calls = 0;
    const unsubscribe = manager.subscribe(() => {
      calls += 1;
    });
    manager.setVisible("robot", false);
    expect(calls).toBe(1);
    unsubscribe();
    manager.setVisible("robot", true);
    expect(calls).toBe(1);
    expect(createDefaultLayerConfigs().robot.visible).toBe(true);
  });
});
