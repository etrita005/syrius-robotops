import type {
  PathPoint,
  Pose2f,
  RobotShadowCollectionData,
  RobotShadowData,
  RobotShapeData,
  ShapeCircle,
} from "../../types/dds";
import { asArray, asRecord, finiteNumber, stringValue } from "../../utils/validate";
import { decodePose } from "./pose";

interface ParsedShape {
  polygons: Array<Array<[number, number]>>;
  circles: ShapeCircle[];
}

function collectPolygons(value: unknown, polygons: Array<Array<[number, number]>>): void {
  const parsed = asRecord(value);
  if (!parsed) return;

  if (parsed.type === "polygon") {
    const xs = asArray(parsed.x);
    const ys = asArray(parsed.y);
    if (xs && ys && xs.length === ys.length) {
      const polygon: Array<[number, number]> = [];
      for (let i = 0; i < xs.length; i += 1) {
        const x = finiteNumber(xs[i]);
        const y = finiteNumber(ys[i]);
        if (x !== undefined && y !== undefined) polygon.push([x, y]);
      }
      if (polygon.length >= 3) polygons.push(polygon);
    }
  }

  const robot = asArray(parsed.robot);
  if (robot) robot.forEach((entry) => collectPolygons(entry, polygons));
  if (parsed.shape !== undefined) {
    if (typeof parsed.shape === "string") {
      try {
        collectPolygons(JSON.parse(parsed.shape) as unknown, polygons);
      } catch {
        // Ignore malformed nested shape text.
      }
    } else {
      collectPolygons(parsed.shape, polygons);
    }
  }
  if (parsed.storage !== undefined) collectPolygons(parsed.storage, polygons);
}

function parseShapeModel(value: unknown): ParsedShape {
  const model = asRecord(value);
  if (!model) return { polygons: [], circles: [] };

  const polygons: Array<Array<[number, number]>> = [];
  const shape = stringValue(model.shape);
  if (shape) {
    try {
      collectPolygons(JSON.parse(shape) as unknown, polygons);
    } catch {
      // A malformed shape is not a reason to fail the whole frame.
    }
  }

  const circles: ShapeCircle[] = [];
  const controlPoints = asArray(model.control_points_info);
  if (controlPoints) {
    for (const item of controlPoints) {
      const control = asRecord(item);
      const point = asRecord(control?.control_point);
      const x = finiteNumber(point?.x);
      const y = finiteNumber(point?.y);
      const radius = finiteNumber(control?.radius);
      if (x !== undefined && y !== undefined && radius !== undefined && radius >= 0) {
        circles.push({ x, y, radius });
      }
    }
  }

  return { polygons, circles };
}

export function decodeRobotShape(value: unknown, receivedAt = Date.now()): RobotShapeData {
  const record = asRecord(value);
  if (!record) throw new Error("robot shape must be an object");
  const robot = parseShapeModel(record.robot);
  const carrier = parseShapeModel(record.carrier);
  const raw = asRecord(record.carrier);
  const type = stringValue(raw?.type),
    shape = stringValue(raw?.shape);
  const polygons = [...robot.polygons, ...carrier.polygons];
  const circles = [...robot.circles, ...carrier.circles];
  if (polygons.length === 0 && circles.length === 0) {
    throw new Error("robot shape has no drawable geometry");
  }
  return {
    id: stringValue(record.id) ?? "",
    ...(typeof raw?.type === "string" &&
    typeof raw.shape === "string" &&
    ((type && shape && (carrier.polygons.length || carrier.circles.length)) ||
      (!raw.type && !raw.shape && !carrier.circles.length))
      ? { carrier: { type: type ?? "", shape: shape ?? "" } }
      : {}),
    polygons,
    circles,
    receivedAt,
  };
}

function decodeVelocity(value: unknown): { linear: number; angular: number } {
  const record = asRecord(value);
  return {
    linear: finiteNumber(record?.linear) ?? 0,
    angular: finiteNumber(record?.angular) ?? finiteNumber(record?.angular_velocity) ?? 0,
  };
}

function decodeShadow(value: unknown): RobotShadowData | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const robotModel = asRecord(record.robot_model);
  const poseValue = record.pose;
  let pose: Pose2f;
  try {
    pose = decodePose(poseValue);
  } catch {
    return undefined;
  }
  const pathItems = asArray(record.path);
  const path: PathPoint[] = [];
  if (pathItems) {
    for (const item of pathItems) {
      try {
        const pose = decodePose(item);
        path.push({ x: pose.x, y: pose.y, theta: pose.theta, id: 0, properties: [] });
      } catch {
        return undefined;
      }
    }
  }
  return {
    id: stringValue(robotModel?.id) ?? "",
    name: stringValue(robotModel?.name) ?? "",
    pose,
    velocity: decodeVelocity(record.velocity),
    motionStatus: stringValue(record.motion_status) ?? "",
    priority: stringValue(record.priority) ?? "",
    timestamp: finiteNumber(record.timestamp) ?? pose.timestamp,
    path,
  };
}

export function decodeRobotInfo(value: unknown): RobotShadowData {
  const shadow = decodeShadow(value);
  if (!shadow) throw new Error("robot info is invalid");
  return shadow;
}

export function decodeShadowCollection(value: unknown, receivedAt = Date.now()): RobotShadowCollectionData {
  const record = asRecord(value);
  if (!record) throw new Error("shadow collection must be an object");
  const items = asArray(record.shadows);
  if (!items) throw new Error("shadow collection shadows must be an array");
  const shadows: RobotShadowData[] = [];
  for (const item of items) {
    const shadow = decodeShadow(item);
    if (shadow) shadows.push(shadow);
  }
  return {
    shadows,
    shadowDelay: finiteNumber(record.shadow_delay) ?? 0,
    receivedAt,
  };
}
