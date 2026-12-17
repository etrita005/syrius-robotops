import { describe, expect, it } from "vitest";
import { occupancyRgba } from "../../src/components/robots/robot-visualization/render/layers/gridPalette";

function compositeOver(
  color: [number, number, number, number],
  background: [number, number, number] = [22, 22, 22],
): [number, number, number] {
  const alpha = color[3] / 255;
  return [
    color[0] * alpha + background[0] * (1 - alpha),
    color[1] * alpha + background[1] * (1 - alpha),
    color[2] * alpha + background[2] * (1 - alpha),
  ];
}

function luminance([red, green, blue]: [number, number, number]): number {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe("[TC-UI-012] dark occupancy palette separation", () => {
  it("keeps free, unknown, and occupied cells distinct on the dark map", () => {
    const free = occupancyRgba(0, "dark");
    const unknown = occupancyRgba(-1, "dark");
    const occupied = occupancyRgba(100, "dark");
    expect(free).toBeDefined();
    expect(unknown).toBeDefined();
    expect(occupied).toBeDefined();

    const freeLum = luminance(compositeOver(free!));
    const unknownLum = luminance(compositeOver(unknown!));
    const occupiedLum = luminance(compositeOver(occupied!));

    expect(occupiedLum - unknownLum).toBeGreaterThan(40);
    expect(unknownLum - freeLum).toBeGreaterThan(10);
    expect(occupancyRgba(125, "dark")).toBeUndefined();
  });

  it("does not drift the existing light occupancy category", () => {
    expect(occupancyRgba(0, "light")).toEqual([240, 240, 240, 35]);
    expect(occupancyRgba(100, "light")).toEqual([20, 20, 20, 235]);
    expect(occupancyRgba(80, "light")).toEqual([255, 140, 0, 160]);
  });
});
