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

  it("keeps Realtime Map and global/local CSpace off by default", () => {
    const configs = createDefaultLayerConfigs();
    expect(configs.realtime_map.visible).toBe(false);
    expect(configs.global_cspace.visible).toBe(false);
    expect(configs.local_cspace.visible).toBe(false);
    expect(configs.global_map.visible).toBe(true);
  });

  it("migrates legacy defaults off once while preserving other preferences and manual re-enable", () => {
    localStorage.setItem(
      "robot_visualization_layers_v1",
      JSON.stringify({
        realtime_map: { visible: true },
        global_cspace: { visible: true },
        local_cspace: { visible: true },
        laser: { opacity: 0.3, pointSize: 5 },
        global_map: { visible: false },
      }),
    );
    const migrated = new LayerConfigManager();
    expect(migrated.get("realtime_map")?.visible).toBe(false);
    expect(migrated.get("global_cspace")?.visible).toBe(false);
    expect(migrated.get("local_cspace")?.visible).toBe(false);
    expect(migrated.get("laser")?.opacity).toBe(0.3);
    expect(migrated.get("laser")?.pointSize).toBe(5);
    expect(migrated.get("global_map")?.visible).toBe(false);
    expect(localStorage.getItem("robot_visualization_layers_v1")).toBeNull();
    expect(localStorage.getItem("robot_visualization_layers_v2")).not.toBeNull();

    migrated.setVisible("realtime_map", true);
    expect(new LayerConfigManager().get("realtime_map")?.visible).toBe(true);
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
