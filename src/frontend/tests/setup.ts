import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => cleanup());

const memoryStorage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => memoryStorage.set(key, String(value)),
    removeItem: (key: string) => memoryStorage.delete(key),
    clear: () => memoryStorage.clear(),
    key: (index: number) => [...memoryStorage.keys()][index] ?? null,
    get length() {
      return memoryStorage.size;
    },
  },
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});

class ResizeObserverMock {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

global.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;

global.requestAnimationFrame = ((callback: FrameRequestCallback) =>
  setTimeout(() => callback(performance.now()), 16)) as unknown as typeof requestAnimationFrame;
global.cancelAnimationFrame = ((handle: number) =>
  clearTimeout(handle)) as unknown as typeof cancelAnimationFrame;

if (!global.createImageBitmap) {
  global.createImageBitmap = vi.fn(async () => ({
    width: 1,
    height: 1,
    close: vi.fn(),
  })) as unknown as typeof createImageBitmap;
}

if (!URL.createObjectURL) {
  URL.createObjectURL = vi.fn(() => "blob:test");
}
