export const SENSOR_TOPICS = {
  sensors_laser: { label: "LiDAR", type: "dds_data::LaserPoints" },
  sensors_line_laser: { label: "Line LiDAR", type: "dds_data::LaserPoints" },
  sensors_sonar: { label: "Sonar", type: "dds_data::SinglePointRanging" },
} as const;

type Topic = keyof typeof SENSOR_TOPICS;
type SensorCounts = Record<Topic, number>;
export const sensorTopics = Object.keys(SENSOR_TOPICS) as Topic[];

export function expectedSensors(model: string): SensorCounts {
  let counts: [number, number, number];
  switch (model.trim().toUpperCase()) {
    case "MLLBA0200": case "MLLBA0201": case "MLLBA0210": case "MLLBA0211":
    case "LLLBA0100": case "LLLBA0101": counts = [2, 8, 8]; break;
    case "MLLBX01": case "MMLLF01": case "MMLSP01": counts = [2, 0, 6]; break;
    case "OSCRI0100": counts = [1, 4, 8]; break;
    case "LMLDI0201": case "LMLDI0203": case "LMLDI0601": case "LMLDI0603":
      counts = [1, 3, 2]; break;
    case "LSLBR0200": case "LSLBR0201": counts = [1, 0, 0]; break;
    default: counts = [1, 0, 2];
  }
  const [laser, lineLaser, sonar] = counts;
  return { sensors_laser: laser, sensors_line_laser: lineLaser, sensors_sonar: sonar };
}

export function instanceIds(count: number, observed: Iterable<number>): number[] {
  return [...new Set([...Array.from({ length: count }, (_, i) => i), ...observed])].sort((a, b) => a - b);
}

export interface RangeBounds {
  min: number;
  max: number;
}

export interface SensorWindow {
  ranges: Record<Topic, Map<number, RangeBounds>>;
  latestTimestamp: number | null;
}

export function emptyWindow(): SensorWindow {
  return { ranges: { sensors_laser: new Map(), sensors_line_laser: new Map(), sensors_sonar: new Map() }, latestTimestamp: null };
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

export function collectFrame(window: SensorWindow, observed: Record<Topic, Set<number>>, text: string) {
  let frame;
  try {
    frame = object(JSON.parse(text));
  } catch {
    return;
  }
  if (frame?.op !== "publish" || typeof frame.topic !== "string" || !Object.prototype.hasOwnProperty.call(SENSOR_TOPICS, frame.topic)) return;
  const topic = frame.topic as Topic;
  const msg = object(frame.msg);
  const id = object(msg?.id)?.instance_id;
  if (!msg || typeof id !== "number" || !Number.isInteger(id) || id < 0 || id > 65535) return;
  observed[topic].add(id);

  const sonar = topic === "sensors_sonar";
  const timestamp = sonar ? msg.timstammp : msg.timestamp;
  if (typeof timestamp === "number" && timestamp >= 0 && timestamp <= 8.64e12) {
    window.latestTimestamp = timestamp;
  }

  const ranges = window.ranges[topic];
  let bounds = ranges.get(id);
  const include = (range: unknown) => {
    if (typeof range !== "number" || !Number.isFinite(range) || range < 0) return;
    if (!bounds) bounds = { min: range, max: range };
    else {
      bounds.min = Math.min(bounds.min, range);
      bounds.max = Math.max(bounds.max, range);
    }
  };
  if (sonar) include(msg.range);
  else if (Array.isArray(msg.laser_points)) {
    for (const point of msg.laser_points) include(object(point)?.range);
  }
  if (bounds) ranges.set(id, bounds);
}
