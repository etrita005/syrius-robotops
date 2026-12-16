import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImagePanel } from "../../src/components/robots/robot-visualization/components/ImagePanel";
import { createDefaultLayerConfigs } from "../../src/components/robots/robot-visualization/config/topics";
import { latestDataStore } from "../../src/components/robots/robot-visualization/state/latestDataStore";

const topic = "sensors_camera_image";
const frame = {
  header: { topic, codec: "jpeg", width: 1, height: 1, timestamp: 1 },
  payload: Uint8Array.of(1),
};

function renderCamera() {
  const configs = createDefaultLayerConfigs();
  configs.camera_image.visible = true;
  return render(<ImagePanel configs={configs} />);
}

afterEach(() => {
  latestDataStore.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ImagePanel resources", () => {
  it("releases the displayed bitmap when the panel unmounts", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1, height: 1, close }));
    const view = renderCamera();
    act(() => latestDataStore.set(topic, frame));
    await waitFor(() => expect(view.container.querySelector("canvas.visible")).not.toBeNull());
    expect(close).not.toHaveBeenCalled();
    view.unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("releases a bitmap that finishes decoding after unmount", async () => {
    let resolveBitmap!: (bitmap: { width: number; height: number; close: () => void }) => void;
    const decode = vi.fn(() => new Promise((resolve) => { resolveBitmap = resolve; }));
    vi.stubGlobal("createImageBitmap", decode);
    const close = vi.fn();
    const view = renderCamera();
    act(() => latestDataStore.set(topic, frame));
    expect(decode).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => { resolveBitmap({ width: 1, height: 1, close }); });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
