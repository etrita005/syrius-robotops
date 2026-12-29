import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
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

beforeAll(() => {
  // jsdom has no modal lifecycle. Browser tests exercise focus, cancellation and stacking.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

afterEach(() => {
  vi.useRealTimers();
  latestDataStore.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ImagePanel live view", () => {
  it.each([0.5, 1, 2, 5, 10, "full"] as const)(
    "TC-RV-FE-021 keeps the same canvas and %s decode schedule through zoom",
    async (rate) => {
      vi.useFakeTimers();
      const interval = rate === "full" ? 1 : 1000 / rate;
      const drawImage = vi.fn();
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
        save: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        drawImage,
        restore: vi.fn(),
      } as unknown as CanvasRenderingContext2D);
      const decode = vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() }));
      vi.stubGlobal("createImageBitmap", decode);
      const view = renderCamera();
      const select = view.getByLabelText("Camera stream rate");
      fireEvent.change(select, { target: { value: String(rate) } });
      const send = async (timestamp: number) => {
        await act(async () => {
          latestDataStore.set(topic, { ...frame, header: { ...frame.header, timestamp } });
        });
      };
      const tick = async (ms: number) => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      };

      expect(view.queryByRole("button", { name: /Enlarge/ })).toBeNull();
      await send(1);
      const zoom = view.getByRole("button", { name: "Enlarge Camera" });
      const canvas = zoom.querySelector("canvas")!;
      if (rate !== "full") {
        await send(2);
        await tick(interval - 1);
      }
      fireEvent.click(zoom);
      const dialog = view.getByRole("dialog", { name: "Camera live view" });
      expect(dialog).toContainElement(canvas);
      expect(dialog).toHaveTextContent("t=1.000");
      expect(dialog).toHaveTextContent(rate === "full" ? "Full" : `${rate} fps`);
      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(decode).toHaveBeenCalledTimes(1);
      await tick(1);
      if (rate === "full") await send(2);
      expect(dialog).toHaveTextContent("t=2.000");
      expect(dialog).toHaveTextContent(`${(1000 / interval).toFixed(1)} Hz`);
      expect(drawImage).toHaveBeenCalledTimes(2);
      if (rate !== "full") await send(3);
      fireEvent.click(within(dialog).getByRole("button", { name: "Close live view" }));
      expect(zoom).toContainElement(canvas);
      expect(select).toHaveValue(String(rate));
      expect(decode).toHaveBeenCalledTimes(2);
      expect(drawImage).toHaveBeenCalledTimes(2);
      await tick(interval);
      if (rate === "full") await send(3);
      expect(view.getByText(/t=3.000/)).toBeVisible();
      expect(decode).toHaveBeenCalledTimes(3);
      expect(drawImage).toHaveBeenCalledTimes(3);
    },
  );

  it("TC-RV-FE-022 keeps Stop available and clears stale and pending images", async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const close = vi.fn();
    const decode = vi.fn(async () => ({ width: 1, height: 1, close }));
    vi.stubGlobal("createImageBitmap", decode);
    const configs = createDefaultLayerConfigs();
    configs.camera_image.visible = true;
    const stop = vi.fn();
    const view = render(<ImagePanel configs={configs} onStopNavigation={stop} />);
    await act(async () => {
      latestDataStore.set(topic, frame);
    });
    const zoom = view.getByRole("button", { name: "Enlarge Camera" });
    fireEvent.click(zoom);
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Stop navigation" }));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(view.queryByRole("dialog")).toBeNull();
    fireEvent.click(zoom);
    act(() => {
      latestDataStore.set(topic, frame);
      latestDataStore.markStaleAll();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(decode).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.container.querySelector("canvas")).toBeNull();
    await act(async () => {
      latestDataStore.set(topic, frame);
    });
    expect(view.queryByRole("dialog")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Enlarge Camera" }));
    act(() => latestDataStore.clear());
    expect(view.queryByRole("dialog")).toBeNull();
    expect(close).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe("ImagePanel resources", () => {
  it("releases the displayed bitmap when the panel unmounts", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1, height: 1, close }));
    const view = renderCamera();
    act(() => latestDataStore.set(topic, frame));
    await waitFor(() => expect(view.container.querySelector(".image-zoom canvas")).not.toBeNull());
    expect(close).not.toHaveBeenCalled();
    view.unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("releases a bitmap that finishes decoding after unmount", async () => {
    let resolveBitmap!: (bitmap: { width: number; height: number; close: () => void }) => void;
    const decode = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveBitmap = resolve;
        }),
    );
    vi.stubGlobal("createImageBitmap", decode);
    const close = vi.fn();
    const view = renderCamera();
    act(() => latestDataStore.set(topic, frame));
    expect(decode).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => {
      resolveBitmap({ width: 1, height: 1, close });
    });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
