import * as THREE from "three";
import { LAYER_DEFINITIONS, selectedLaserTopic, TOPICS_BY_WS } from "../config/topics";
import type { MapMarkerPose } from "../dds/decoders/marker";
import { latestDataStore } from "../state/latestDataStore";
import type {
  GridMapData,
  LaserFrame,
  MapPreviewData,
  PathData,
  Pose2f,
  RobotShadowCollectionData,
  RobotShadowData,
  RobotShapeData,
} from "../types/dds";
import type { LayerConfig, TopicSample } from "../types/visualization";
import { PoseHistory } from "../utils/geometry";
import { GridMapLayer } from "./layers/GridMapLayer";
import { NavigationPointsLayer } from "./layers/NavigationPointsLayer";
import type { NavigationMapProps } from "../hooks/useNavigationControl";
import type { GridTheme } from "./layers/gridPalette";
import { HelpersLayer } from "./HelpersLayer";
import { LaserLayer } from "./layers/LaserLayer";
import { PathLayer } from "./layers/PathLayer";
import { PreviewMapLayer } from "./layers/PreviewMapLayer";
import { RobotLayer } from "./layers/RobotLayer";
import { ShadowLayer } from "./layers/ShadowLayer";
import { RenderScheduler } from "./RenderScheduler";

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export class SceneController {
  private readonly container: HTMLElement;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scheduler: RenderScheduler;
  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly poseHistory = new PoseHistory(2000, 200);
  private readonly markerLayers = new Map(
    ["map_markers", "mapping_markers"].map((id) => [id, new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false }),
    )] as const),
  );
  private readonly measurement = new THREE.Line(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3)),
    new THREE.LineBasicMaterial({ color: 0xffc400, transparent: true, depthTest: false, depthWrite: false }),
  );
  private measurementStart: THREE.Vector3 | undefined;
  private measurementEnd: THREE.Vector3 | undefined;

  private readonly gridLayers = new Map<string, GridMapLayer>();
  private readonly previewLayers = new Map<string, PreviewMapLayer>();
  private readonly pathLayers = new Map<string, PathLayer>();
  private readonly robotLayer: RobotLayer;
  private readonly navigationLayer: NavigationPointsLayer;
  private navigation?: NavigationMapProps;
  private globalMapReady = false;
  private readonly laserLayer: LaserLayer;
  private readonly shadowLayer: ShadowLayer;
  private readonly helpers: HelpersLayer;
  private shadowFilter = "";
  private readonly laserFrames = new Map<string, LaserFrame>();
  private shadowInfo: RobotShadowData | null = null;
  private shadowCollection: RobotShadowCollectionData | null = null;

  private configs: Record<string, LayerConfig> = {};
  private bounds: Bounds | null = null;
  private currentPose: Pose2f | undefined;
  private follow = false;
  private viewHeight = 40;
  private disposed = false;
  private staleTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onWindowResize = (): void => this.resize();

  constructor(container: HTMLElement, configs: Record<string, LayerConfig>) {
    this.container = container;
    this.configs = configs;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    this.renderer.domElement.setAttribute("data-testid", "scene-canvas");
    container.appendChild(this.renderer.domElement);
    this.navigationLayer = new NavigationPointsLayer(this.scene, container, this.renderer.getPixelRatio());

    this.camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 1000);
    this.camera.position.set(0, 0, 100);
    this.camera.lookAt(0, 0, 0);
    this.measurement.visible = false;
    this.measurement.renderOrder = 100;
    this.scene.add(this.measurement);
    for (const layer of this.markerLayers.values()) {
      layer.visible = false;
      layer.renderOrder = 90;
      this.scene.add(layer);
    }

    let z = 0;
    for (const id of [
      "global_map",
      "realtime_map",
      "context_map",
      "depth_map",
      "shadow_map",
      "linear_laser_map",
    ]) {
      const layer = new GridMapLayer("map", z);
      this.gridLayers.set(id, layer);
      this.scene.add(layer.group);
      z += 0.1;
    }
    for (const id of ["global_cspace", "local_cspace"]) {
      const layer = new GridMapLayer("cspace", z);
      this.gridLayers.set(id, layer);
      this.scene.add(layer.group);
      z += 0.1;
    }
    for (const id of ["preview_local", "preview_global"]) {
      const layer = new PreviewMapLayer(z);
      this.previewLayers.set(id, layer);
      this.scene.add(layer.group);
      z += 0.1;
    }

    for (const id of ["global_path", "route_path", "hybrid_path", "dwa_path"]) {
      const layer = new PathLayer(z, this.configs[id]?.color ?? "#ffffff");
      this.pathLayers.set(id, layer);
      this.scene.add(layer.group);
      z += 0.1;
    }

    this.laserLayer = new LaserLayer(z, this.poseHistory, {
      angleSign: -1,
      extrinsic: { timestamp: 0, x: 0, y: 0, theta: 0 },
      poseToleranceMs: 200,
    });
    this.scene.add(this.laserLayer.group);
    z += 0.1;

    this.robotLayer = new RobotLayer(z);
    this.scene.add(this.robotLayer.group);
    z += 0.1;

    this.shadowLayer = new ShadowLayer(z);
    this.scene.add(this.shadowLayer.group);
    this.helpers = new HelpersLayer(z + 1);
    this.scene.add(this.helpers.group);

    this.applyConfigs();
    this.scheduler = new RenderScheduler(() => this.render());
    this.scheduler.start();
    this.staleTimer = setInterval(() => this.refreshStale(), 1000);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    } else {
      window.addEventListener("resize", this.onWindowResize);
    }
    this.resize();
  }

  updateTopic(topic: string, sample: TopicSample): void {
    if (this.disposed) return;
    if (topic === "nav_global_map" && sample.status !== "valid") {
      this.globalMapReady = false;
      this.setNavigation(this.navigation);
    }
    if (sample.status === "waiting" || sample.status === "cleared") {
      this.clearTopic(topic);
      return;
    }
    if (sample.status !== "valid" || sample.value === undefined) return;
    const definition = TOPICS_BY_WS.get(topic);
    const layerId = definition?.layerId;
    if (!layerId) return;

    switch (topic) {
      case "nav_marker_pose":
      case "slam_mapping_marker_pose":
        this.updateMapMarkers(layerId, sample.value as MapMarkerPose[]);
        return;
      case "slam_pose":
        this.onPose(sample.value as Pose2f);
        return;
      case "nav_robot_shape":
        this.robotLayer.updateShape(
          sample.value as RobotShapeData,
          this.configs[layerId] ?? this.fallbackConfig(),
        );
        return;
      case "nav_robot_info": {
        this.shadowInfo = sample.value as RobotShadowData;
        this.updateShadowLayer();
        return;
      }
      case "nav_shadow_collection": {
        this.shadowCollection = sample.value as RobotShadowCollectionData;
        this.updateShadowLayer();
        return;
      }
      default:
        break;
    }

    const grid = this.gridLayers.get(layerId);
    if (grid) {
      const map = sample.value as GridMapData;
      grid.update(map, this.configs[layerId] ?? this.fallbackConfig());
      if (topic === "nav_global_map") {
        this.globalMapReady = grid.group.children.length > 0;
        this.setNavigation(this.navigation);
      }
      this.addMapBounds(map);
      return;
    }

    if (layerId === "laser") {
      this.laserFrames.set(topic, sample.value as LaserFrame);
      this.refreshLaser();
      return;
    }

    const path = this.pathLayers.get(layerId);
    if (path) {
      path.update(sample.value as PathData, this.configs[layerId] ?? this.fallbackConfig());
      return;
    }

    const preview = this.previewLayers.get(layerId);
    if (preview) {
      void preview.update(
        sample.value as MapPreviewData,
        this.configs[layerId] ?? this.fallbackConfig(),
      );
    }
  }

  setLayerConfigs(configs: Record<string, LayerConfig>): void {
    this.configs = configs;
    this.applyConfigs();
    this.setNavigation(this.navigation);
  }

  setNavigation(nav?: NavigationMapProps): void {
    if (this.disposed) return;
    this.navigation = nav;
    const map = this.configs.global_map;
    const hadPoints = this.navigationLayer.hasPoints;
    this.navigationLayer.update(this.globalMapReady && map?.visible && map.opacity > 0 ? nav : undefined);
    // The preserved WebGL buffer must lose its dots in the same commit as the DOM labels.
    if (hadPoints && !this.navigationLayer.hasPoints) this.render();
  }

  toggleNavigationCluster(id?: string): void {
    this.navigationLayer.toggleCluster(id);
  }

  navigationSnapshot() {
    return this.navigationLayer.snapshot();
  }

  setHelpersVisible(grid: boolean, axes: boolean): void {
    this.helpers.setVisible(grid, axes);
  }

  /**
   * @brief Repaints occupancy maps with the palette for the active theme.
   * @param[in] theme Carbon visual theme.
   * @note Overlay layer colors and path hues are intentionally unchanged.
   */
  setTheme(theme: GridTheme): void {
    for (const layer of this.gridLayers.values()) {
      layer.setTheme(theme);
    }
  }

  /** @brief Returns the camera rotation in degrees for compass/axes display. */
  getRotationDegrees(): number {
    return THREE.MathUtils.radToDeg(this.camera.rotation.z);
  }

  setShadowFilter(filter: string): void {
    this.shadowFilter = filter.trim().toLowerCase();
    this.updateShadowLayer();
  }

  metersPerPixel(): number {
    return this.viewHeight / Math.max(1, this.container.clientHeight) / this.camera.zoom;
  }

  setFollow(value: boolean): void {
    this.follow = value;
  }

  isFollowing(): boolean {
    return this.follow;
  }

  fitToView(): void {
    this.camera.rotation.z = 0;
    if (!this.bounds) {
      this.camera.position.set(0, 0, 100);
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      return;
    }
    const { minX, maxX, minY, maxY } = this.bounds;
    const width = Math.max(maxX - minX, 1);
    const height = Math.max(maxY - minY, 1);
    const aspect = Math.max(this.container.clientWidth / Math.max(this.container.clientHeight, 1), 0.1);
    this.camera.position.set((minX + maxX) / 2, (minY + maxY) / 2, 100);
    this.camera.zoom = Math.min(
      (this.viewHeight * aspect) / width,
      this.viewHeight / height,
    ) * 0.85;
    this.camera.updateProjectionMatrix();
  }

  focusRobot(): void {
    if (!this.currentPose) return;
    this.camera.position.set(this.currentPose.x, this.currentPose.y, 100);
    this.camera.zoom = this.viewHeight / 12;
    this.camera.updateProjectionMatrix();
  }

  zoomBy(factor: number, anchor?: { x: number; y: number }): void {
    const before = anchor && !this.follow ? this.mapPoint(anchor.x, anchor.y) : undefined;
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.001, 100);
    this.camera.updateProjectionMatrix();
    if (before && anchor) {
      this.camera.position.add(before.sub(this.mapPoint(anchor.x, anchor.y)));
    }
  }

  rotateBy(radians: number): void {
    this.camera.rotation.z = (this.camera.rotation.z + radians) % (2 * Math.PI);
  }

  pan(fromX: number, fromY: number, toX: number, toY: number): void {
    this.camera.position.add(this.mapPoint(fromX, fromY).sub(this.mapPoint(toX, toY)));
  }

  measureAt(x: number, y: number): number | undefined {
    const point = this.mapPoint(x, y);
    if (!this.measurementStart || this.measurementEnd) {
      this.clearMeasurement();
      this.measurementStart = point;
      this.previewMeasurement(x, y);
      return undefined;
    }

    this.measurementEnd = point;
    this.drawMeasurement(point);
    return this.measurementStart.distanceTo(point);
  }

  previewMeasurement(x: number, y: number): void {
    if (this.measurementStart && !this.measurementEnd) {
      this.drawMeasurement(this.mapPoint(x, y));
    }
  }

  clearMeasurement(): void {
    this.measurementStart = undefined;
    this.measurementEnd = undefined;
    this.measurement.visible = false;
  }

  private drawMeasurement(end: THREE.Vector3): void {
    if (!this.measurementStart) return;
    const positions = this.measurement.geometry.getAttribute("position");
    positions.setXYZ(0, this.measurementStart.x, this.measurementStart.y, 0);
    positions.setXYZ(1, end.x, end.y, 0);
    positions.needsUpdate = true;
    this.measurement.geometry.computeBoundingSphere();
    this.measurement.visible = true;
  }

  private mapPoint(clientX: number, clientY: number): THREE.Vector3 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    const point = new THREE.Vector3(
      (2 * (clientX - rect.left)) / Math.max(1, rect.width) - 1,
      1 - (2 * (clientY - rect.top)) / Math.max(1, rect.height),
      0,
    ).unproject(this.camera);
    // The top-down orthographic rays are parallel to the world Z axis.
    point.z = 0;
    return point;
  }

  clearTopic(topic: string): void {
    switch (topic) {
      case "nav_global_map":
        this.globalMapReady = false;
        this.setNavigation(undefined);
        break;
      case "nav_marker_pose":
      case "slam_mapping_marker_pose":
        this.updateMapMarkers(TOPICS_BY_WS.get(topic)?.layerId ?? "", []);
        return;
      case "slam_pose":
        this.currentPose = undefined;
        this.poseHistory.clear();
        this.robotLayer.clearPose();
        this.refreshLaser();
        return;
      case "nav_robot_shape":
        this.robotLayer.clearShape();
        return;
      case "nav_robot_info":
        this.shadowInfo = null;
        this.updateShadowLayer();
        return;
      case "nav_shadow_collection":
        this.shadowCollection = null;
        this.updateShadowLayer();
        return;
      case "sensors_laser":
      case "sensors_line_laser":
      case "nav_laser_point_cloud":
      case "nav_filtered_laser_point_cloud":
        this.laserFrames.delete(topic);
        this.refreshLaser();
        return;
      default:
        break;
    }
    const definition = TOPICS_BY_WS.get(topic);
    const layerId = definition?.layerId;
    if (!layerId) return;
    this.gridLayers.get(layerId)?.clear();
    this.pathLayers.get(layerId)?.clear();
    this.previewLayers.get(layerId)?.clear();
  }

  screenshot(): string {
    this.render();
    return this.renderer.domElement.toDataURL("image/png");
  }

  resize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const aspect = width / height;
    this.camera.left = (-this.viewHeight * aspect) / 2;
    this.camera.right = (this.viewHeight * aspect) / 2;
    this.camera.top = this.viewHeight / 2;
    this.camera.bottom = -this.viewHeight / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, true);
  }

  dispose(): void {
    this.disposed = true;
    this.scheduler.stop();
    this.navigation = undefined;
    this.navigationLayer.clear();
    if (this.staleTimer) clearInterval(this.staleTimer);
    this.resizeObserver?.disconnect();
    window.removeEventListener("resize", this.onWindowResize);
    for (const layer of this.gridLayers.values()) layer.dispose();
    for (const layer of this.previewLayers.values()) layer.dispose();
    for (const layer of this.pathLayers.values()) layer.dispose();
    this.laserLayer.dispose();
    this.robotLayer.dispose();
    this.shadowLayer.dispose();
    this.helpers.dispose();
    this.measurement.geometry.dispose();
    this.measurement.material.dispose();
    for (const layer of this.markerLayers.values()) {
      layer.geometry.dispose();
      layer.material.dispose();
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.scene.clear();
  }

  private refreshStale(): void {
    const now = Date.now();
    const poseDefinition = TOPICS_BY_WS.get("slam_pose");
    if (
      poseDefinition &&
      latestDataStore.getStatus("slam_pose", poseDefinition.staleAfterMs, now) === "stale"
    ) {
      this.clearTopic("slam_pose");
    }
    const dwa = TOPICS_BY_WS.get("nav_dwa_path");
    if (dwa && latestDataStore.getStatus("nav_dwa_path", dwa.staleAfterMs, now) === "stale") {
      this.pathLayers.get("dwa_path")?.clear();
    }
    for (const topic of ["sensors_laser", "sensors_line_laser", "nav_laser_point_cloud", "nav_filtered_laser_point_cloud"]) {
      const definition = TOPICS_BY_WS.get(topic);
      if (definition && latestDataStore.getStatus(topic, definition.staleAfterMs, now) === "stale") {
        this.laserFrames.delete(topic);
      }
    }
    this.refreshLaser();
    this.updateShadowLayer();
  }

  private onPose(pose: Pose2f): void {
    this.currentPose = pose;
    this.poseHistory.add(pose);
    this.robotLayer.updatePose(pose, this.configs.robot ?? this.fallbackConfig());
    this.refreshLaser();
    this.addPointBounds(pose.x, pose.y);
    if (this.follow) {
      this.camera.position.x = pose.x;
      this.camera.position.y = pose.y;
    }
  }

  private refreshLaser(): void {
    if (this.disposed) return;
    const config = this.configs.laser ?? this.fallbackConfig();
    const topic = selectedLaserTopic(config.laserSource);
    const frame = this.laserFrames.get(topic);
    if (!config.visible || !frame || !this.currentPose ||
        latestDataStore.getStatus(topic, TOPICS_BY_WS.get(topic)?.staleAfterMs) !== "valid") {
      this.laserLayer.clear();
      return;
    }

    this.laserLayer.update(frame, config);
  }

  private updateShadowLayer(): void {
    const collectionDefinition = TOPICS_BY_WS.get("nav_shadow_collection");
    const infoDefinition = TOPICS_BY_WS.get("nav_robot_info");
    const collectionFresh =
      this.shadowCollection &&
      (!collectionDefinition ||
        latestDataStore.getStatus("nav_shadow_collection", collectionDefinition.staleAfterMs) === "valid");
    const infoFresh =
      this.shadowInfo &&
      (!infoDefinition ||
        latestDataStore.getStatus("nav_robot_info", infoDefinition.staleAfterMs) === "valid");

    let shadows: RobotShadowData[] = [];
    if (collectionFresh) {
      shadows = this.shadowCollection?.shadows ?? [];
    } else if (infoFresh && this.shadowInfo) {
      shadows = [this.shadowInfo];
    }

    if (this.shadowFilter) {
      shadows = shadows.filter((shadow) =>
        `${shadow.id} ${shadow.name}`.toLowerCase().includes(this.shadowFilter),
      );
    }

    if (shadows.length === 0) {
      this.shadowLayer.clear();
      return;
    }
    this.shadowLayer.update(
      {
        shadows,
        shadowDelay: this.shadowCollection?.shadowDelay ?? 0,
        receivedAt: Date.now(),
      },
      this.configs.shadow ?? this.fallbackConfig(),
    );
  }

  /** Projects local X/Y/Z onto the map using the robotics RGB convention. */
  private updateMapMarkers(id: string, poses: MapMarkerPose[]): void {
    const layer = this.markerLayers.get(id);
    if (!layer) return;
    const lines: number[] = [];
    const colors: number[] = [];
    const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
    const rotation = new THREE.Quaternion();
    const direction = new THREE.Vector3();
    for (const pose of poses) {
      const { x, y, qx, qy, qz, qw } = pose;
      rotation.set(qx, qy, qz, qw);
      axes.forEach((axis) => {
        direction.copy(axis).applyQuaternion(rotation);
        const color = axis.toArray();
        if (Math.hypot(direction.x, direction.y) < 0.08) {
          // A normal pointing into/out of the map projects to a point.
          const r = 0.045;
          lines.push(x - r, y, 0, x + r, y, 0, x, y - r, 0, x, y + r, 0);
          colors.push(...color, ...color, ...color, ...color);
        } else {
          lines.push(x, y, 0, x + 0.3 * direction.x, y + 0.3 * direction.y, 0);
          colors.push(...color, ...color);
        }
      });
    }
    layer.geometry.dispose();
    layer.geometry = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.Float32BufferAttribute(lines, 3))
      .setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    this.applyMapMarkerConfig(id, layer);
  }

  private applyMapMarkerConfig(id: string, layer: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>): void {
    const config = this.configs[id];
    layer.visible = !!config?.visible &&
      (layer.geometry.getAttribute("position")?.count ?? 0) > 0;
    if (config) {
      layer.material.opacity = config.opacity;
    }
  }

  private applyConfigs(): void {
    for (const [id, layer] of this.markerLayers) this.applyMapMarkerConfig(id, layer);
    for (const [id, layer] of this.gridLayers) {
      const config = this.configs[id];
      if (config) {
        layer.group.position.z = config.order * 0.05;
        layer.setConfig(config);
      }
    }
    for (const [id, layer] of this.previewLayers) {
      const config = this.configs[id];
      if (config) {
        layer.group.position.z = config.order * 0.05;
        layer.setConfig(config);
      }
    }
    for (const [id, layer] of this.pathLayers) {
      const config = this.configs[id];
      if (config) {
        layer.group.position.z = config.order * 0.05;
        layer.setConfig(config);
      }
    }
    if (this.configs.laser) {
      this.laserLayer.group.position.z = this.configs.laser.order * 0.05;
      this.laserLayer.setConfig(this.configs.laser);
    }
    if (this.configs.robot) {
      this.robotLayer.group.position.z = this.configs.robot.order * 0.05;
      this.robotLayer.setConfig(this.configs.robot);
    }
    if (this.configs.shadow) {
      this.shadowLayer.group.position.z = this.configs.shadow.order * 0.05;
      this.shadowLayer.setConfig(this.configs.shadow);
    }
    for (const [id, layer] of this.markerLayers) {
      const config = this.configs[id];
      if (config) layer.position.z = config.order * 0.05;
    }
  }

  private render(): void {
    if (this.disposed) return;
    if (this.follow && this.currentPose) {
      this.camera.position.x = this.currentPose.x;
      this.camera.position.y = this.currentPose.y;
    }
    this.renderer.render(this.scene, this.camera);
    if (this.navigationLayer.hasPoints) {
      const robot = this.robotLayer.group;
      const markers = this.markerLayers.get("map_markers");
      const vertex = markers?.visible && markers.geometry.getAttribute("position");
      this.navigationLayer.render(this.camera, robot.visible ? robot.position : undefined,
        vertex ? { x: vertex.getX(0), y: vertex.getY(0) } : undefined);
    }
  }

  private addMapBounds(map: GridMapData): void {
    this.addBounds(
      map.origin[0],
      map.origin[0] + map.width * map.resolution,
      map.origin[1],
      map.origin[1] + map.height * map.resolution,
    );
  }

  private addPointBounds(x: number, y: number): void {
    this.addBounds(x - 1, x + 1, y - 1, y + 1);
  }

  private addBounds(minX: number, maxX: number, minY: number, maxY: number): void {
    if (!this.bounds) {
      this.bounds = { minX, maxX, minY, maxY };
      return;
    }
    this.bounds = {
      minX: Math.min(this.bounds.minX, minX),
      maxX: Math.max(this.bounds.maxX, maxX),
      minY: Math.min(this.bounds.minY, minY),
      maxY: Math.max(this.bounds.maxY, maxY),
    };
  }

  private fallbackConfig(): LayerConfig {
    return {
      visible: true,
      opacity: 0.85,
      color: "#0f62fe",
      pointSize: 2,
      maxPoints: 25_000,
      order: Math.max(0, LAYER_DEFINITIONS.findIndex((layer) => layer.id === "robot")),
    };
  }
}
