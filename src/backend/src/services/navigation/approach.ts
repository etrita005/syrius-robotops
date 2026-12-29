import { NavigationError } from './points.js';
import type { Point, Pose } from './types.js';

type XY = [number, number];
type Cell = {
  properties: {
    type: string;
    node?: { coordinates?: XY };
    interactive_dir?: number;
    LocationYamlExporterGenID?: string;
  };
};
function validXY(p: unknown): p is XY {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}
export const chargerRadiusMeters = 1;
export function near(pose: Pose, point: Point) {
  return Math.hypot(pose.x - point.x, pose.y - point.y) <= chargerRadiusMeters + 1e-10;
}

export function checkStaging(pose: Pose, [x, y]: XY) {
  if (Math.hypot(pose.x - x, pose.y - y) > 0.25) throw new NavigationError(422, 'DOCK_STAGING_TOO_FAR');
}

// Marie omits node-less cells from the overview. Split both representations at the same node.
export function approach(raw: string, pose: Pose, target: Point) {
  const invalid = new NavigationError(422, 'INVALID_DOCK_ROUTE');
  let route;
  try {
    route = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  const features: Cell[] = route?.features;
  if (
    route?.status !== 'successful' ||
    route.type !== 'FeatureCollection' ||
    !Array.isArray(features) ||
    features[0]?.properties?.type !== 'overview'
  )
    throw invalid;
  const geometry = route.features[0].geometry;
  const line: XY[] = geometry?.coordinates;
  if (geometry?.type !== 'LineString' || !Array.isArray(line) || line.length < 2 || !line.every(validXY)) throw invalid;
  let cursor = 0,
    previous = 0;
  for (let i = 1; i < features.length; i++) {
    const props = features[i]?.properties;
    if (props?.type !== (i === 1 ? 'start' : i === features.length - 1 ? 'end' : 'segment')) throw invalid;
    const xy = props.node?.coordinates;
    if (!xy && props.type === 'segment') continue;
    if (!validXY(xy) || xy[0] !== line[cursor]?.[0] || xy[1] !== line[cursor]?.[1]) throw invalid;
    cursor++;
    if (props.type !== 'end') previous = i;
  }
  const end = features.at(-1)!.properties;
  const [x, y] = line.at(-1)!;
  const [a, b] = line.at(-2)!;
  if (
    cursor !== line.length ||
    end.type !== 'end' ||
    end.LocationYamlExporterGenID !== target.name ||
    x !== target.x ||
    y !== target.y
  )
    throw invalid;
  if (a === x && b === y) throw invalid;
  const yaw =
    end.interactive_dir === undefined
      ? Math.atan2(y - b, x - a)
      : Number.isFinite(end.interactive_dir)
        ? end.interactive_dir + 3.14
        : NaN;
  if (!Number.isFinite(yaw)) throw invalid;
  if (line.length === 2) {
    checkStaging(pose, line[0]);
    return { route: null, dockRoute: raw, yaw, staging: line[0] };
  }
  // Nautilus uses the final leg to select a staging pose. Exclude the path already driven.
  const start = features[previous];
  const dockRoute = JSON.stringify({
    ...route,
    features: [
      { ...features[0], geometry: { ...geometry, coordinates: line.slice(-2) } },
      { ...start, properties: { ...start.properties, type: 'start' } },
      ...features.slice(previous + 1),
    ],
  });
  line.pop();
  features.length = previous + 1;
  features[previous].properties.type = 'end';
  return { route: JSON.stringify(route), dockRoute, yaw };
}
