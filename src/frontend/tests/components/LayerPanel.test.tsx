import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LayerPanel } from "../../src/components/robots/robot-visualization/components/LayerPanel";
import { createDefaultLayerConfigs } from "../../src/components/robots/robot-visualization/config/topics";

describe("[TC-UI-001 / TC-ARCH-003] Layer panel", () => {
  it("shows layers and reports visibility changes through Carbon controls", () => {
    const configs = createDefaultLayerConfigs();
    const onVisible = vi.fn();
    const onUpdate = vi.fn();
    const onMove = vi.fn();
    render(
      <LayerPanel configs={configs} onVisible={onVisible} onUpdate={onUpdate} onMove={onMove} />,
    );

    expect(screen.getByText("Global Map")).toBeInTheDocument();
    expect(screen.getByText("DWA Selected Prediction")).toBeInTheDocument();
    const checkbox = screen.getByLabelText("Global Map");
    fireEvent.click(checkbox);
    expect(onVisible).toHaveBeenCalledWith("global_map", false);
    fireEvent.click(screen.getByLabelText("Global Map move down"));
    expect(onMove).toHaveBeenCalledWith("global_map", 1);
  });

  it("does not render layer controls for hidden layers", () => {
    const configs = createDefaultLayerConfigs();
    configs.global_map.visible = false;
    render(
      <LayerPanel configs={configs} onVisible={vi.fn()} onUpdate={vi.fn()} />,
    );
    expect(screen.queryByLabelText("Global Map opacity")).not.toBeInTheDocument();
  });

  it("filters grouped layers and exposes expandable advanced controls", () => {
    const configs = createDefaultLayerConfigs();
    render(
      <LayerPanel configs={configs} onVisible={vi.fn()} onUpdate={vi.fn()} onMove={vi.fn()} />,
    );

    expect(screen.getByText("Maps & CSpace")).toBeInTheDocument();
    expect(screen.getByText("1/10")).toBeInTheDocument();
    expect(screen.getByLabelText("Realtime Map")).not.toBeChecked();
    expect(screen.getByLabelText("Global CSpace")).not.toBeChecked();
    expect(screen.getByLabelText("Local CSpace")).not.toBeChecked();

    fireEvent.change(screen.getByLabelText("Filter layers"), {
      target: { value: "laser" },
    });

    expect(screen.getByText("Laser / 2D Point Cloud")).toBeInTheDocument();
    expect(screen.queryByText("Global Map")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Laser / 2D Point Cloud settings"));
    expect(screen.getByLabelText("Laser point size")).toBeInTheDocument();
    expect(screen.getByLabelText("Laser max points")).toBeInTheDocument();
  });
});
