import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { MainView } from "../../src/components/robots/robot-visualization/components/MainView";
import { createDefaultLayerConfigs } from "../../src/components/robots/robot-visualization/config/topics";
import type { NavigationMapProps } from "../../src/components/robots/robot-visualization/hooks/useNavigationControl";
import {
  NavigationPointsLayer,
  placeLabels,
} from "../../src/components/robots/robot-visualization/render/layers/NavigationPointsLayer";
import { SceneController } from "../../src/components/robots/robot-visualization/render/SceneController";
import { latestDataStore } from "../../src/components/robots/robot-visualization/state/latestDataStore";

vi.mock("three", async (importActual) => ({
  ...(await importActual<typeof import("three")>()),
  WebGLRenderer: class {
    domElement = document.createElement("canvas");
    setSize() {}
    setPixelRatio() {}
    getPixelRatio() {
      return 2;
    }
    render(scene: THREE.Scene, camera: THREE.Camera) {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
    }
    dispose() {}
  },
}));

const A = { id: "M2:A", name: "A", x: 1.25, y: -2.5 };
const B = { id: "M2:B", name: "B", x: 6, y: 4 };
const grid = { width: 2, height: 2, origin: [-10, -5], resolution: 0.05, cells: new Int8Array(4) };
function props(): NavigationMapProps {
  return {
    points: [A, B],
    checkedIds: [],
    focusedId: null,
    targetId: null,
    onFocus: vi.fn(),
    version: "v7",
    disabled: false,
    disabledReason: "",
    active: false,
  };
}

function camera() {
  const camera = new THREE.OrthographicCamera(-20, 20, 15, -15, 0.1, 1000);
  camera.position.z = 100;
  camera.updateMatrixWorld();
  return camera;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    createImageData: () => ({ data: new Uint8ClampedArray(16) }),
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  latestDataStore.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Navigation layer", () => {
  it("projects the world geometry in CSS pixels, independent of DPR, before and after rotation", () => {
    const nav = props();
    const view = camera();
    const scene = new THREE.Scene();
    const host = document.createElement("div");
    const layer = new NavigationPointsLayer(scene, host, 2);
    layer.update(nav);
    layer.render(view);
    const dots = scene.children[0] as THREE.Points;
    expect(Array.from(dots.geometry.getAttribute("position").array)).toEqual([1.25, -2.5, 0, 6, 4, 0]);
    const box = host.querySelector<HTMLElement>(".nav-label")!;
    expect(box.dataset.anchorX).toBe("425");
    expect(Number(box.dataset.anchorY)).toBeCloseTo(350);
    view.rotation.z = Math.PI / 2;
    view.zoom = 2;
    view.updateProjectionMatrix();
    view.updateMatrixWorld();
    layer.render(view);
    expect(Number(box.dataset.anchorX)).toBeCloseTo(300);
    expect(Number(box.dataset.anchorY)).toBeCloseTo(350);
    layer.clear();
  });

  it("clips out-of-view anchors and offsets labels by target, focus, checked, then original order", () => {
    const nav = props();
    nav.points = [A, B, { ...A, id: "C", x: 2 }, { ...A, id: "D", x: 3 }, { ...A, id: "E", x: -25 }];
    nav.targetId = "C";
    nav.focusedId = "D";
    nav.checkedIds = [B.id];
    const labels = placeLabels(nav, camera(), 800, 600);
    expect(labels.map((l) => l.points[0].id)).toEqual(["C", "D", B.id, A.id]);
    for (const [i, a] of labels.entries()) {
      for (const b of labels.slice(i + 1)) {
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || Math.abs(a.y - b.y) >= 44).toBe(true);
      }
    }
  });

  it("NAV-INT-14: removes only its own geometry and labels on 20 toggles", () => {
    const scene = new THREE.Scene();
    const marker = new THREE.Group();
    scene.add(marker);
    const host = document.createElement("div");
    const layer = new NavigationPointsLayer(scene, host, 1);
    for (let i = 0; i < 20; i++) {
      layer.update(props());
      layer.render(camera());
      const dots = scene.children[1] as THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
      const geometry = vi.spyOn(dots.geometry, "dispose");
      const material = vi.spyOn(dots.material, "dispose");
      layer.update(undefined);
      expect(host.childElementCount).toBe(0);
      expect(scene.children).toEqual([marker]);
      expect(geometry).toHaveBeenCalledOnce();
      expect(material).toHaveBeenCalledOnce();
    }
  });

  it("captures visible names and coordinates before Off, never tooltip text", () => {
    const layer = new NavigationPointsLayer(new THREE.Scene(), document.createElement("div"), 2);
    layer.update(props());
    layer.render(camera());
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
    const draw = layer.snapshot();
    layer.clear();
    const ctx = {
      canvas: { width: 1600, height: 1200 },
      scale: vi.fn(),
      fillText: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      strokeRect: vi.fn(),
      fillRect: vi.fn(),
    };
    draw?.(ctx as unknown as CanvasRenderingContext2D);
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.fillText.mock.calls.map((c) => c[0])).toEqual(["A", "1.25, -2.50", "B", "6.00, 4.00"]);
  });
});

function mount(nav = props()) {
  const configs = createDefaultLayerConfigs();
  const component = (connected = true) => (
    <MainView
      status={{ state: connected ? "connected" : "idle" }}
      theme="light"
      configs={{ ...configs }}
      navigation={{ ...nav }}
    />
  );
  const result = render(component());
  const viewport = screen.getByLabelText("Map viewport");
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
  viewport.setPointerCapture = vi.fn();
  const frame = () =>
    act(() => {
      vi.advanceTimersByTime(20);
    });
  expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
  latestDataStore.set("nav_global_map", grid);
  frame();
  const name = () => screen.getByTestId("navigation-map-name-M2:A");
  const pointer = (type: string, target: Element, options: MouseEventInit = {}, id = 1) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      clientX: 100,
      clientY: 100,
      buttons: type === "pointerup" ? 0 : 1,
      ...options,
    });
    Object.defineProperties(event, { pointerId: { value: id }, isPrimary: { value: id === 1 } });
    fireEvent(target, event);
  };
  return {
    nav,
    viewport,
    configs,
    name,
    frame,
    pointer,
    unmount: result.unmount,
    refresh: (connected = true) => {
      result.rerender(component(connected));
      frame();
    },
  };
}

describe("MainView navigation gestures", () => {
  it("removes hit areas on Global Map hide, transparent map, disconnect or Off but not Marker hide", () => {
    const { configs, refresh, name, nav } = mount();
    configs.map_markers.visible = false;
    refresh();
    expect(name()).toBeTruthy();
    configs.global_map.visible = false;
    refresh();
    expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
    configs.global_map.visible = true;
    configs.global_map.opacity = 0;
    refresh();
    expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
    configs.global_map.opacity = 1;
    refresh();
    expect(name()).toBeTruthy();
    refresh(false);
    expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
    nav.points = [];
    refresh();
    expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
    expect(screen.getAllByTestId("scene-canvas")).toHaveLength(1);
    expect(nav.onFocus).not.toHaveBeenCalled();
  });

  it("does not select when released over another name or pressed on coordinates", () => {
    const { nav, viewport, name, pointer } = mount();
    document.elementFromPoint = vi.fn(() => screen.getByTestId("navigation-map-name-M2:B"));
    pointer("pointerdown", name());
    pointer("pointerup", viewport);
    pointer("pointerdown", screen.getByTestId("navigation-map-coords-M2:A"));
    pointer("pointerup", viewport);
    expect(nav.onFocus).not.toHaveBeenCalled();
  });

  it("selects only a same-name release up to 4px, coalesces double activation and guards Enter", () => {
    const { nav, viewport, name, pointer } = mount();
    document.elementFromPoint = vi.fn(name);
    for (let n = 0; n < 2; n++) {
      pointer("pointerdown", name());
      pointer("pointerup", viewport, { clientX: 104 });
      fireEvent.click(name());
    }
    expect(nav.onFocus).toHaveBeenCalledWith(A.id);
    expect(nav.onFocus).toHaveBeenCalledOnce();
    const b = screen.getByTestId("navigation-map-name-M2:B");
    document.elementFromPoint = vi.fn(() => b);
    pointer("pointerdown", b);
    pointer("pointerup", viewport);
    fireEvent.keyDown(b, { key: "Enter", repeat: true });
    expect(nav.onFocus).toHaveBeenCalledOnce();
    fireEvent.keyDown(b, { key: "Enter" });
    expect(nav.onFocus).toHaveBeenLastCalledWith(B.id);
  });

  it("rejects changed version, drag out and back, wheel, pinch, right/Shift rotate and pointer loss", () => {
    const { nav, viewport, name, pointer, refresh } = mount();
    document.elementFromPoint = vi.fn(name);
    const zoom = vi.spyOn(SceneController.prototype, "zoomBy");
    const pan = vi.spyOn(SceneController.prototype, "pan");
    const rotate = vi.spyOn(SceneController.prototype, "rotateBy");
    for (const gesture of [
      "change",
      "move",
      "wheel",
      "pinch",
      "shift",
      "right",
      "pointercancel",
      "lostpointercapture",
      "blur",
      "escape",
      "context",
    ]) {
      pointer("pointerdown", name(), { shiftKey: gesture === "shift", button: gesture === "right" ? 2 : 0 });
      if (gesture === "change") {
        nav.version = "v8";
        refresh();
      }
      if (gesture === "blur") window.dispatchEvent(new Event("blur"));
      if (gesture === "escape") fireEvent.keyDown(name(), { key: "Escape" });
      if (gesture === "context") fireEvent.contextMenu(name());
      if (gesture === "wheel") fireEvent.wheel(name(), { deltaY: 1 });
      if (gesture === "pinch") {
        pointer("pointerdown", viewport, { clientX: 130 }, 2);
        pointer("pointermove", viewport, { clientX: 140 }, 2);
        pointer("pointerup", viewport, {}, 2);
      }
      if (["move", "shift", "right"].includes(gesture)) pointer("pointermove", viewport, { clientX: 105 });
      if (gesture.endsWith("cancel") || gesture.endsWith("capture")) pointer(gesture, viewport);
      pointer("pointerup", viewport);
    }
    expect(zoom).toHaveBeenCalledTimes(2);
    expect(pan).toHaveBeenCalledOnce();
    expect(rotate).toHaveBeenCalledTimes(2);
    expect(nav.onFocus).not.toHaveBeenCalled();
  });

  it("blocks selection during measurement and when point data is unavailable", () => {
    const { nav, viewport, name, pointer, refresh } = mount();
    document.elementFromPoint = vi.fn(name);
    const measure = vi.spyOn(SceneController.prototype, "measureAt").mockReturnValue(2);
    const button = screen.getByRole("button", { name: /Measure/ });
    fireEvent.click(button);
    pointer("pointerdown", name());
    pointer("pointerup", viewport);
    fireEvent.keyDown(name(), { key: "Enter" });
    expect(measure).toHaveBeenCalledOnce();
    fireEvent.click(button);
    nav.disabled = true;
    refresh();
    fireEvent.keyDown(name(), { key: "Enter" });
    pointer("pointerdown", name());
    pointer("pointerup", viewport);
    expect(nav.onFocus).not.toHaveBeenCalled();
  });

  it("expands overlaps without moving and accepts only a chosen name, including long plain text", () => {
    const text = "<img>".repeat(100);
    const { nav, frame, unmount, pointer, viewport } = mount({
      ...props(),
      points: [A, { ...A, id: B.id, name: text }],
    });
    const cluster = screen.getByTestId("navigation-map-cluster");
    document.elementFromPoint = vi.fn(() => cluster);
    pointer("pointerdown", cluster);
    pointer("pointerup", viewport);
    frame();
    const choice = screen.getByTestId("navigation-map-name-M2:B");
    document.elementFromPoint = vi.fn(() => choice);
    pointer("pointerdown", choice);
    pointer("pointerup", viewport);
    expect(nav.onFocus).not.toHaveBeenCalled();
    expect(choice.childElementCount).toBe(0);
    expect(choice.textContent).toBe(text);
    fireEvent.keyDown(choice, { key: "Enter" });
    expect(nav.onFocus).toHaveBeenCalledWith(B.id);
    latestDataStore.clearLocal("nav_marker_pose");
    expect(screen.getByTestId("navigation-map-layer")).toBeTruthy();
    latestDataStore.clearLocal("nav_global_map");
    expect(screen.queryByTestId("navigation-map-layer")).toBeNull();
    const renderLayer = vi.spyOn(NavigationPointsLayer.prototype, "render");
    unmount();
    vi.advanceTimersByTime(1000);
    expect(renderLayer).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
