export interface Pose2f {
  sketch_id?: string;
  timestamp: number;
  x: number;
  y: number;
  theta: number;
}

export type GridCell = number;

export interface GridMapData {
  origin: [number, number];
  width: number;
  height: number;
  resolution: number;
  cells: Int8Array;
  sequenceNumber?: number;
  receivedAt: number;
}

export type LaserFrameKind = "cartesian" | "polar";

export interface LaserPoint {
  x: number;
  y: number;
  intensity: number;
  valid: boolean;
  deviceId: number;
}

export interface LaserFrame {
  kind: LaserFrameKind;
  timestamp: number;
  points: LaserPoint[];
  deltaPose?: Pose2f;
  receivedAt: number;
}

export interface PathPoint {
  x: number;
  y: number;
  theta: number;
  id: number;
  properties: string[];
}

export type PathKind = "route" | "hybrid_a_star" | "global" | "dwa";

export interface PathData {
  kind: PathKind;
  poses: PathPoint[];
  goal: { x: number; y: number; theta: number } | null;
  sequenceNumber: number;
  empty: boolean;
  receivedAt: number;
}

export interface ShapeCircle {
  x: number;
  y: number;
  radius: number;
}

export interface RobotShapeData {
  carrier?: { type: string; shape: string };
  id: string;
  polygons: Array<Array<[number, number]>>;
  circles: ShapeCircle[];
  receivedAt: number;
}

export interface RobotShadowData {
  id: string;
  name: string;
  pose: Pose2f;
  velocity: { linear: number; angular: number };
  motionStatus: string;
  priority: string;
  timestamp: number;
  path: PathPoint[];
}

export interface RobotShadowCollectionData {
  shadows: RobotShadowData[];
  shadowDelay: number;
  receivedAt: number;
}

export interface MapPreviewData {
  id: number;
  origin: [number, number];
  width: number;
  height: number;
  resolution: number;
  format: "pgm" | "png" | "jpg" | "raw" | "unknown";
  bytes: Uint8Array;
  sessionId: number;
  path: PathPoint[];
  receivedAt: number;
}

export interface MarkerPoint {
  x: number;
  y: number;
  cov: number[];
}

export interface MarkerData {
  data: string;
  poiMode: number;
  score: number;
  poi: MarkerPoint[];
  properties: Record<string, string>;
  timestamp: number;
  receivedAt: number;
}

export interface MarkerCollectionData {
  timestamp: number;
  markers: MarkerData[];
  receivedAt: number;
}

export interface ImuData {
  timestamp: number;
  linearAcceleration: [number, number, number] | null;
  angularVelocity: [number, number, number] | null;
  raw: Record<string, unknown>;
}

export interface OdomData {
  timestamp: number;
  values: Record<string, number>;
  raw: Record<string, unknown>;
}

export interface SonarData {
  timestamp: number;
  range: number;
  deviceId: number;
}

export interface MediaHeader {
  topic: string;
  codec: string;
  pixelFormat?: string;
  width: number;
  height: number;
  stride: number;
  timestamp: number;
  dataSize: number;
  unit?: string;
  invalidValue?: number;
  endianness?: "little" | "big";
  id?: {
    vid?: number;
    pid?: number;
    instanceId?: number;
    streamId?: number;
    deviceId?: number;
  };
}

export interface MediaFrame {
  header: MediaHeader;
  payload: Uint8Array;
  receivedAt: number;
}

export type DecodedImage =
  | { kind: "bitmap"; bitmap: ImageBitmap; timestamp: number; topic: string }
  | {
      kind: "depth";
      width: number;
      height: number;
      rowStride: number;
      depth: Uint16Array;
      invalidValue?: number;
      unit?: string;
      timestamp: number;
      topic: string;
    };

export interface MediaDecodeError {
  topic: string;
  message: string;
}

export type MediaResult = { ok: true; image: DecodedImage } | { ok: false; error: MediaDecodeError };
