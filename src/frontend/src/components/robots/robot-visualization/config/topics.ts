import type { LayerConfig, LayerDefinition, TopicDefinition } from "../types/visualization";

export const MAX_MAP_CELLS = 32 * 1024 * 1024;
export const MAX_PATH_POSES = 200_000;
export const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
export const MAX_POINTS_PER_FRAME = 200_000;

export const TOPIC_DEFINITIONS: TopicDefinition[] = [
  {
    wsTopic: "slam_pose",
    ddsType: "dds_data::Pose2f",
    kind: "json",
    decoder: "pose",
    layerId: "robot",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "nav_global_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "global_map",
    gridCompressed: true,
  },
  {
    wsTopic: "nav_realtime_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "realtime_map",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_context_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "context_map",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_depth_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "depth_map",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_shadow_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "shadow_map",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_linear_laser_map",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "linear_laser_map",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_global_cspace",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "global_cspace",
    staleAfterMs: 10_000,
    gridCompressed: true,
  },
  {
    wsTopic: "nav_local_cspace",
    ddsType: "dds_data::GridMap2D",
    kind: "json",
    decoder: "gridMap",
    layerId: "local_cspace",
    staleAfterMs: 5000,
  },
  {
    wsTopic: "nav_laser_point_cloud",
    ddsType: "dds_data::PointcloudAndPose",
    kind: "json",
    decoder: "laserCartesian",
    layerId: "laser",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "nav_filtered_laser_point_cloud",
    ddsType: "dds_data::PointcloudAndPose",
    kind: "json",
    decoder: "laserCartesian",
    layerId: "laser",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "sensors_laser",
    ddsType: "dds_data::LaserPoints",
    kind: "json",
    decoder: "laserPolar",
    layerId: "laser",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "sensors_line_laser",
    ddsType: "dds_data::LaserPoints",
    kind: "json",
    decoder: "laserPolar",
    layerId: "laser",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "nav_global_path",
    ddsType: "dds_data::AdvancedPathWithGoal",
    kind: "json",
    decoder: "pathGlobal",
    layerId: "global_path",
  },
  {
    wsTopic: "nav_route_path",
    ddsType: "dds_data::AdvancedPathWithGoal",
    kind: "json",
    decoder: "pathRoute",
    layerId: "route_path",
  },
  {
    wsTopic: "nav_hybrid_a_star_path",
    ddsType: "dds_data::AdvancedPathWithGoal",
    kind: "json",
    decoder: "pathHybrid",
    layerId: "hybrid_path",
  },
  {
    wsTopic: "nav_dwa_path",
    ddsType: "dds_data::AdvancedPathWithGoal",
    kind: "json",
    decoder: "pathDwa",
    layerId: "dwa_path",
    staleAfterMs: 2500,
  },
  {
    wsTopic: "nav_robot_shape",
    ddsType: "dds_data::RobotShape",
    kind: "json",
    decoder: "robotShape",
    layerId: "robot",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_robot_info",
    ddsType: "dds_data::RobotShadow",
    kind: "json",
    decoder: "robotInfo",
    layerId: "shadow",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "nav_shadow_collection",
    ddsType: "dds_data::RobotShadowCollection",
    kind: "json",
    decoder: "shadowCollection",
    layerId: "shadow",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "slam_v2_local_map",
    ddsType: "dds_data::v2::MapAndPath",
    kind: "json",
    decoder: "mapPreviewLocal",
    layerId: "preview_local",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "slam_v2_global_map",
    ddsType: "dds_data::v2::MapAndPath",
    kind: "json",
    decoder: "mapPreviewGlobal",
    layerId: "preview_global",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "nav_marker_pose",
    ddsType: "dds_data::v2::MarkerPoseArray",
    kind: "json",
    decoder: "markerPoses",
    layerId: "map_markers",
  },
  {
    wsTopic: "slam_mapping_marker_pose",
    ddsType: "dds_data::v2::MarkerPoseArray",
    kind: "json",
    decoder: "markerPoses",
    layerId: "mapping_markers",
  },
  {
    wsTopic: "slam_v2_marker",
    ddsType: "dds_data::v2::Marker",
    kind: "json",
    decoder: "marker",
    layerId: "marker",
    staleAfterMs: 10_000,
  },
  {
    wsTopic: "sensors_imu",
    ddsType: "dds_data::Imu",
    kind: "json",
    decoder: "imu",
    layerId: "sensors",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "sensors_odom",
    ddsType: "dds_data::Wheel",
    kind: "json",
    decoder: "odom",
    layerId: "sensors",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "sensors_sonar",
    ddsType: "dds_data::SinglePointRanging",
    kind: "json",
    decoder: "sonar",
    layerId: "sensors",
    staleAfterMs: 3000,
  },
  {
    wsTopic: "sensors_camera_image",
    ddsType: "dds_data::Image",
    kind: "media",
    layerId: "camera_image",
    staleAfterMs: 5000,
    media: { codec: "jpeg" },
  },
  {
    wsTopic: "sensors_top_camera_image",
    ddsType: "dds_data::Image",
    kind: "media",
    layerId: "top_camera_image",
    staleAfterMs: 5000,
    media: { codec: "jpeg" },
  },
  {
    wsTopic: "sensors_depth_image",
    ddsType: "dds_data::Image",
    kind: "media",
    layerId: "depth_image",
    staleAfterMs: 5000,
    media: {
      codec: "deflate",
      pixel_format: "depth16",
      unit: "mm",
      invalid_value: 0,
      endianness: "little",
    },
  },
];

export const TOPICS_BY_WS = new Map(
  TOPIC_DEFINITIONS.map((definition) => [definition.wsTopic, definition]),
);

/** @brief User-selectable sources for the single laser overlay, default first. */
export const LASER_SOURCES = [
  { topic: "nav_laser_point_cloud", label: "Laser Point Cloud" },
  { topic: "nav_filtered_laser_point_cloud", label: "Filtered Laser Point Cloud" },
  { topic: "sensors_laser", label: "Raw Laser Scan" },
  { topic: "sensors_line_laser", label: "Raw Line Laser Scan" },
] as const;

/** @brief Resolves missing or obsolete saved preferences to the default source. */
export function selectedLaserTopic(value: unknown): string {
  return LASER_SOURCES.find(({ topic }) => topic === value)?.topic ?? LASER_SOURCES[0].topic;
}

export const LAYER_DEFINITIONS: LayerDefinition[] = [
  { id: "global_map", label: "Global Map", group: "map", defaultVisible: true, defaultColor: "#d0d0d0", topics: ["nav_global_map"], scene: true },
  { id: "realtime_map", label: "Realtime Map", group: "map", defaultVisible: false, defaultColor: "#80a0ff", topics: ["nav_realtime_map"], scene: true },
  { id: "context_map", label: "Context Map", group: "map", defaultVisible: false, defaultColor: "#9a86ff", topics: ["nav_context_map"], scene: true },
  { id: "depth_map", label: "Depth Map", group: "map", defaultVisible: false, defaultColor: "#42d6c8", topics: ["nav_depth_map"], scene: true },
  { id: "shadow_map", label: "Shadow Map", group: "map", defaultVisible: false, defaultColor: "#e08cff", topics: ["nav_shadow_map"], scene: true },
  { id: "linear_laser_map", label: "Line Laser Map", group: "map", defaultVisible: false, defaultColor: "#f2b35d", topics: ["nav_linear_laser_map"], scene: true },
  { id: "global_cspace", label: "Global CSpace", group: "map", defaultVisible: false, defaultColor: "#e25757", topics: ["nav_global_cspace"], scene: true },
  { id: "local_cspace", label: "Local CSpace", group: "map", defaultVisible: false, defaultColor: "#ff8c42", topics: ["nav_local_cspace"], scene: true },
  { id: "preview_local", label: "Local Map Preview", group: "map", defaultVisible: false, defaultColor: "#b8b8b8", topics: ["slam_v2_local_map"], scene: true },
  { id: "preview_global", label: "Global Map Preview", group: "map", defaultVisible: false, defaultColor: "#b8b8b8", topics: ["slam_v2_global_map"], scene: true },
  { id: "robot", label: "Robot Pose / Shape", group: "robot", defaultVisible: true, defaultColor: "#24a148", topics: ["slam_pose", "nav_robot_shape"], scene: true },
  { id: "laser", label: "Laser / 2D Point Cloud", group: "laser", defaultVisible: true, defaultColor: "#0f62fe", topics: LASER_SOURCES.map(({ topic }) => topic), scene: true },
  { id: "global_path", label: "Global Path", group: "path", defaultVisible: true, defaultColor: "#24a148", topics: ["nav_global_path"], scene: true },
  { id: "route_path", label: "Marie Route", group: "path", defaultVisible: true, defaultColor: "#8a3ffc", topics: ["nav_route_path"], scene: true },
  { id: "hybrid_path", label: "Hybrid A* Last Successful Plan", group: "path", defaultVisible: true, defaultColor: "#08bdbd", topics: ["nav_hybrid_a_star_path"], scene: true },
  { id: "dwa_path", label: "DWA Selected Prediction", group: "path", defaultVisible: true, defaultColor: "#f1c21b", topics: ["nav_dwa_path"], scene: true },
  { id: "shadow", label: "Other Robots / Shadow", group: "shadow", defaultVisible: false, defaultColor: "#ff7eb6", topics: ["nav_robot_info", "nav_shadow_collection"], scene: true },
  { id: "map_markers", label: "Map Markers", group: "marker", defaultVisible: true, defaultColor: "#ff832b", topics: ["nav_marker_pose"], scene: true },
  { id: "mapping_markers", label: "Mapping Markers", group: "marker", defaultVisible: false, defaultColor: "#f1c21b", topics: ["slam_mapping_marker_pose"], scene: true },
  { id: "marker", label: "Marker Detections / POI", group: "marker", defaultVisible: false, defaultColor: "#ff832b", topics: ["slam_v2_marker"], scene: false },
  { id: "camera_image", label: "Camera Image", group: "image", defaultVisible: false, defaultColor: "#ffffff", topics: ["sensors_camera_image"], scene: false },
  { id: "top_camera_image", label: "Top Camera Image", group: "image", defaultVisible: false, defaultColor: "#ffffff", topics: ["sensors_top_camera_image"], scene: false },
  { id: "depth_image", label: "Depth Image", group: "image", defaultVisible: false, defaultColor: "#ffffff", topics: ["sensors_depth_image"], scene: false },
  { id: "sensors", label: "Sensor Status", group: "robot", defaultVisible: false, defaultColor: "#a8a8a8", topics: ["sensors_imu", "sensors_odom", "sensors_sonar"], scene: false },
];

export const DEFAULT_LAYER_CONFIG: LayerConfig = {
  visible: true,
  opacity: 0.85,
  color: "#0f62fe",
  pointSize: 2,
  maxPoints: 25_000,
  order: 0,
};

export function createDefaultLayerConfigs(): Record<string, LayerConfig> {
  const configs: Record<string, LayerConfig> = {};
  LAYER_DEFINITIONS.forEach((layer, index) => {
    configs[layer.id] = {
      ...DEFAULT_LAYER_CONFIG,
      visible: layer.defaultVisible,
      color: layer.defaultColor,
      order: index,
    };
  });
  return configs;
}

export function enabledTopics(configs: Record<string, LayerConfig>): TopicDefinition[] {
  const layers = new Set(
    LAYER_DEFINITIONS.filter((layer) => configs[layer.id]?.visible).map((layer) => layer.id),
  );
  const needsPose = layers.has("laser") || layers.has("robot");
  const laserTopic = selectedLaserTopic(configs.laser?.laserSource);
  return TOPIC_DEFINITIONS.filter(
    (topic) =>
      (topic.layerId && layers.has(topic.layerId) &&
        (topic.layerId !== "laser" || topic.wsTopic === laserTopic)) ||
      (needsPose && topic.wsTopic === "slam_pose"),
  );
}
