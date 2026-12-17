export type TopicKind = "json" | "media";

export type DecoderId =
  | "pose"
  | "gridMap"
  | "laserCartesian"
  | "laserPolar"
  | "pathRoute"
  | "pathHybrid"
  | "pathGlobal"
  | "pathDwa"
  | "robotShape"
  | "robotInfo"
  | "shadowCollection"
  | "mapPreviewLocal"
  | "mapPreviewGlobal"
  | "marker"
  | "markerPoses"
  | "imu"
  | "odom"
  | "sonar";

export interface TopicDefinition {
  wsTopic: string;
  ddsType: string;
  kind: TopicKind;
  decoder?: DecoderId;
  layerId?: string;
  staleAfterMs?: number;
  media?: Record<string, unknown>;
  gridCompressed?: boolean;
}

export interface LayerDefinition {
  id: string;
  label: string;
  group: "map" | "robot" | "laser" | "path" | "shadow" | "marker" | "image";
  defaultVisible: boolean;
  defaultColor: string;
  topics: string[];
  scene: boolean;
}

export interface LayerConfig {
  visible: boolean;
  opacity: number;
  color: string;
  pointSize: number;
  maxPoints: number;
  deviceId?: number;
  laserSource?: string;
  order: number;
}

export type SampleStatus = "waiting" | "valid" | "stale" | "cleared";

export interface TopicSample {
  topic: string;
  value: unknown;
  status: SampleStatus;
  receivedAt: number;
  sourceTimestamp?: number;
  bytes?: number;
}

export interface TopicStats {
  received: number;
  decoded: number;
  decodeErrors: number;
  dropped: number;
  lastReceivedAt: number;
  lastSourceTimestamp?: number;
  lastBytes: number;
  rateHz: number;
  detail?: string;
}
