/** @brief Calibrated occupancy palette for the active Carbon theme. */
export type GridTheme = "light" | "dark";

/**
 * @brief Returns the calibrated RGBA occupancy color for a grid value.
 * @param[in] value Occupancy cell value.
 * @param[in] theme Active visual theme.
 * @return RGBA channels, or undefined when the cell is intentionally hidden.
 * @note The light palette is unchanged from the original rendering. The dark
 *       palette raises occupied-cell luminance and lowers free-space presence so
 *       categories remain separable without altering navigation overlay hues.
 */
export function occupancyRgba(
  value: number,
  theme: GridTheme,
): [number, number, number, number] | undefined {
  if (theme === "dark") {
    switch (value) {
      case -1:
        return [110, 110, 110, 95];
      case -50:
        return [90, 90, 90, 110];
      case 0:
        return [244, 244, 244, 16];
      case 80:
        return [255, 140, 0, 175];
      case 100:
        return [172, 172, 172, 245];
      case 125:
        return undefined;
      default:
        return [120, 120, 120, 85];
    }
  }

  switch (value) {
    case -1:
      return [128, 128, 128, 110];
    case -50:
      return [96, 96, 96, 120];
    case 0:
      return [240, 240, 240, 35];
    case 80:
      return [255, 140, 0, 160];
    case 100:
      return [20, 20, 20, 235];
    case 125:
      return undefined;
    default:
      return [64, 64, 64, 80];
  }
}
