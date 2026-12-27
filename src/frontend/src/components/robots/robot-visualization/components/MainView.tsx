import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@carbon/react";
import {
  Camera,
  CenterCircle,
  Crossroads,
  FitToScreen,
  Grid as GridIcon,
  RotateClockwise,
  RotateCounterclockwise,
  Ruler,
  ZoomIn,
  ZoomOut,
} from "@carbon/icons-react";
import { LAYER_DEFINITIONS } from "../config/topics";
import { latestDataStore } from "../state/latestDataStore";
import { SceneController } from "../render/SceneController";
import type { GridMapData, LaserFrame, Pose2f } from "../types/dds";
import type { LayerConfig, SampleStatus } from "../types/visualization";
import type { ConnectionStatus } from "../state/connectionManager";
import type { NavigationMapProps } from "../hooks/useNavigationControl";
import "../styles/navigation-map.scss";

interface Props {
  configs: Record<string, LayerConfig>;
  status: ConnectionStatus;
  theme: "light" | "dark";
  shadowFilter?: string;
  navigation?: NavigationMapProps;
}

function mapButton(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLButtonElement>(".nav-label-row > button") : null;
}

interface MapInfo {
  width: number;
  height: number;
  resolution: number;
}

interface Telemetry {
  pose?: Pose2f;
  poseStatus: SampleStatus;
  laserPoints: number;
  laserStatus: SampleStatus;
}

const LEGEND_IDS = [
  "global_path",
  "route_path",
  "hybrid_path",
  "dwa_path",
  "laser",
  "global_cspace",
];

const LASER_TOPICS = [
  "nav_laser_point_cloud",
  "nav_filtered_laser_point_cloud",
  "sensors_laser",
  "sensors_line_laser",
];

const NUMBER_FORMAT = new Intl.NumberFormat("en-US");

function readMapInfo(): MapInfo | undefined {
  const sample = latestDataStore.get("nav_global_map");
  if (!sample || sample.status !== "valid") {
    return undefined;
  }
  const map = sample.value as GridMapData;
  if (
    !map ||
    typeof map.width !== "number" ||
    typeof map.height !== "number" ||
    typeof map.resolution !== "number"
  ) {
    return undefined;
  }
  return { width: map.width, height: map.height, resolution: map.resolution };
}

function readTelemetry(): Telemetry {
  const poseSample = latestDataStore.get("slam_pose");
  const poseStatus = latestDataStore.getStatus("slam_pose", 3000);
  const pose =
    poseSample && poseStatus === "valid" && poseSample.value
      ? (poseSample.value as Pose2f)
      : undefined;

  let laserPoints = 0;
  let laserStatus: SampleStatus = "waiting";
  for (const topic of LASER_TOPICS) {
    const status = latestDataStore.getStatus(topic, 3000);
    if (status !== "valid") {
      continue;
    }
    const frame = latestDataStore.get(topic)?.value as LaserFrame | undefined;
    if (!frame || !Array.isArray(frame.points)) {
      continue;
    }
    laserPoints = frame.points.filter((point) => point.valid).length;
    laserStatus = "valid";
    break;
  }

  return { pose, poseStatus, laserPoints, laserStatus };
}

function statusLabel(status: SampleStatus): string {
  switch (status) {
    case "valid":
      return "Live";
    case "stale":
      return "Stale";
    default:
      return "Waiting";
  }
}

/**
 * @brief Map-first WebGL stage with floating tools, frame metadata, path legend,
 *        scale, compass, and live pose/laser status.
 * @param[in] configs Layer configuration used for rendering and the legend.
 * @param[in] status Connection status shown in the overlay legend.
 * @param[in] shadowFilter Optional filter forwarded to the shadow layer.
 * @note Data is read from the latest-value store on a 1 s cadence; high-frequency
 *       rendering stays inside SceneController. Screenshot export composes only
 *       the visible scene, visible-layer legend, map frame, and metric scale.
 */
export function MainView({ configs, status, theme, shadowFilter = "", navigation }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneController | null>(null);
  const configsRef = useRef(configs);
  const themeRef = useRef(theme);
  const [follow, setFollow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [measurement, setMeasurement] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showAxes, setShowAxes] = useState(false);
  const [mapInfo, setMapInfo] = useState<MapInfo | undefined>(readMapInfo);
  const [telemetry, setTelemetry] = useState<Telemetry>(readTelemetry);
  const [scale, setScale] = useState<{ meters: number; pixels: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const drag = useRef<{
    id: number; x: number; y: number; mode: "pan" | "rotate" | "measure";
    candidate?: HTMLButtonElement | null;
    scroll?: HTMLElement | null;
  } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastActivation = useRef<{ id: string; at: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);

  configsRef.current = configs;
  themeRef.current = theme;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let scene: SceneController;
    try {
      scene = new SceneController(container, configsRef.current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create WebGL scene");
      return;
    }
    sceneRef.current = scene;
    scene.setTheme(themeRef.current);
    setRotation(normalizeDegrees(scene.getRotationDegrees()));
    const zoomOnWheel = (event: WheelEvent) => {
      if (drag.current) drag.current.candidate = null;
      if (event.target instanceof Element && event.target.closest(".nav-label.expanded")) return;
      if (event.deltaY === 0) return;
      event.preventDefault();
      scene.zoomBy(Math.exp(-Math.sign(event.deltaY) * 0.18), {
        x: event.clientX,
        y: event.clientY,
      });
    };
    container.addEventListener("wheel", zoomOnWheel, { passive: false });
    const resetGesture = () => {
      drag.current = null;
      pointers.current.clear();
    };
    window.addEventListener("blur", resetGesture);
    const unsubscribe = latestDataStore.subscribe((topic, sample) => {
      scene.updateTopic(topic, sample);
    });
    return () => {
      container.removeEventListener("wheel", zoomOnWheel);
      window.removeEventListener("blur", resetGesture);
      unsubscribe();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    sceneRef.current?.setLayerConfigs(configs);
  }, [configs]);

  useLayoutEffect(() => {
    sceneRef.current?.setNavigation(status.state === "connected" ? navigation : undefined);
  }, [navigation, status.state]);

  useLayoutEffect(() => {
    if (drag.current) drag.current.candidate = null;
    lastActivation.current = null;
  }, [navigation?.version, measuring, status.state]);

  useEffect(() => {
    sceneRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    sceneRef.current?.setShadowFilter(shadowFilter);
  }, [shadowFilter]);

  useEffect(() => {
    const timer = setInterval(() => {
      setMapInfo(readMapInfo());
      setTelemetry(readTelemetry());
      const scene = sceneRef.current;
      if (!scene) {
        return;
      }
      const metersPerPixel = scene.metersPerPixel();
      const meters = niceScale(metersPerPixel, 90);
      setScale({
        meters,
        pixels: Math.min(170, Math.max(22, meters / Math.max(metersPerPixel, 1e-6))),
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const toggleFollow = (): void => {
    const next = !follow;
    setFollow(next);
    sceneRef.current?.setFollow(next);
  };

  const stopFollowing = (): void => {
    setFollow(false);
    sceneRef.current?.setFollow(false);
  };

  const clearMeasurement = (): void => {
    sceneRef.current?.clearMeasurement();
    setMeasurement(null);
  };

  const rotateBy = (radians: number): void => {
    sceneRef.current?.rotateBy(radians);
    syncRotation();
  };

  const syncRotation = (): void => {
    const scene = sceneRef.current;
    if (!scene) {
      return;
    }
    setRotation(normalizeDegrees(scene.getRotationDegrees()));
  };

  const activate = (button: HTMLButtonElement, pointer?: PointerEvent<HTMLDivElement>) => {
    if (!navigation || measuring || status.state !== "connected" || !containerRef.current?.contains(button) ||
        button.dataset.version !== navigation.version) return;
    const at = performance.now();
    // Reprioritizing labels or expanding a cluster can move a different name under a double tap.
    const previous = lastTap.current;
    if (pointer && previous && at - previous.at < 500 &&
        Math.hypot(pointer.clientX - previous.x, pointer.clientY - previous.y) <= 4) return;
    if (button.dataset.cluster) {
      if (pointer) lastTap.current = { x: pointer.clientX, y: pointer.clientY, at };
      sceneRef.current?.toggleNavigationCluster(button.dataset.cluster);
      return;
    }
    const id = button.dataset.point;
    if (!id || navigation.disabled || button.getAttribute("aria-disabled") === "true" || !navigation.points.some(p => p.id === id)) return;
    if (lastActivation.current?.id === id && at - lastActivation.current.at < 500) return;
    lastActivation.current = { id, at };
    if (pointer) lastTap.current = { x: pointer.clientX, y: pointer.clientY, at };
    navigation.onFocus(id);
  };

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const rightButton = event.button === 2;
    if (!sceneRef.current) return;
    if (drag.current) drag.current.candidate = null;
    if (event.button !== 0 && !rightButton) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointers.current.size > 1) {
      drag.current = null;
      return;
    }
    const mode = rightButton || event.shiftKey ? "rotate" : measuring ? "measure" : "pan";
    const button = mode === "pan" && event.isPrimary ? mapButton(event.target) : null;
    const candidate = button?.dataset.cluster || !navigation?.disabled ? button : null;
    (candidate ?? event.currentTarget).focus({ preventScroll: true });
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      mode, candidate,
      scroll: event.pointerType === "touch" && event.target instanceof Element ? event.target.closest<HTMLElement>(".nav-label.expanded") : null,
    };
  };

  const movePointer = (event: PointerEvent<HTMLDivElement>) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const previous = pointers.current.get(event.pointerId);
    if (previous) {
      const next = { x: event.clientX, y: event.clientY };
      pointers.current.set(event.pointerId, next);
      if (pointers.current.size === 2) {
        const other = [...pointers.current.values()].find(p => p !== next)!;
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(next.x - other.x, next.y - other.y);
        if (before && after) scene.zoomBy(after / before, { x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 });
        return;
      }
    }
    const active = drag.current;
    if (!active || active.mode === "measure") {
      if (measuring) scene.previewMeasurement(event.clientX, event.clientY);
      return;
    }
    if (active.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (active.candidate) {
      if (event.shiftKey) active.mode = "rotate";
      if (!event.shiftKey && event.buttons === 1 && Math.hypot(x - active.x, y - active.y) <= 4) return;
      active.candidate = null;
    }
    if (active.mode === "rotate") {
      scene.rotateBy((x - active.x) * 0.01);
      syncRotation();
    } else if (active.scroll && active.scroll.scrollHeight > active.scroll.clientHeight) {
      active.scroll.scrollTop += active.y - y;
    } else if (x !== active.x || y !== active.y) {
      stopFollowing();
      scene.pan(active.x, active.y, x, y);
    }
    active.x = x;
    active.y = y;
  };

  const cancelDrag = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (drag.current?.id === event.pointerId) drag.current = null;
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    cancelDrag(event);
    if (active?.id !== event.pointerId) return;
    if (active.candidate && event.isPrimary && event.button === 0 && !event.shiftKey &&
        Math.hypot(event.clientX - active.x, event.clientY - active.y) <= 4 &&
        mapButton(document.elementFromPoint(event.clientX, event.clientY)) === active.candidate) {
      activate(active.candidate, event);
      return;
    }
    if (
      active.mode !== "measure" ||
      !measuring ||
      Math.hypot(event.clientX - active.x, event.clientY - active.y) > 5
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      return;
    }
    const distance = sceneRef.current?.measureAt(event.clientX, event.clientY);
    setMeasurement(distance === undefined ? "Select the second point" : `${distance.toFixed(2)} m`);
  };

  const downloadScreenshot = async (): Promise<void> => {
    try {
      const scene = sceneRef.current;
      const dataUrl = scene?.screenshot();
      if (!scene || !dataUrl) return;
      const drawLabels = scene.navigationSnapshot();
      const image = await loadImage(dataUrl);
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");
      context.drawImage(image, 0, 0);

      const visible = LAYER_DEFINITIONS.filter(
        (layer) => layer.scene && configs[layer.id]?.visible,
      ).map((layer) => layer.label);
      const legend = ["Robot Visualization", ...visible, "map frame · meters"];
      const legendWidth = Math.min(430, Math.max(250, canvas.width * 0.38));
      const legendHeight = 28 + legend.length * 18;
      context.fillStyle = "rgba(22, 22, 22, 0.82)";
      context.fillRect(12, canvas.height - legendHeight - 12, legendWidth, legendHeight);
      context.font = "14px IBM Plex Sans, sans-serif";
      context.fillStyle = "#f4f4f4";
      legend.forEach((line, index) =>
        context.fillText(line, 24, canvas.height - legendHeight + 10 + index * 18),
      );

      const meters = niceScale(scene.metersPerPixel(), 90);
      const pixels = meters / scene.metersPerPixel();
      const y = canvas.height - 24;
      context.strokeStyle = "#f1c21b";
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(canvas.width - 24 - pixels, y);
      context.lineTo(canvas.width - 24, y);
      context.stroke();
      context.fillStyle = "#f1c21b";
      context.fillText(`${meters} m`, canvas.width - 24 - pixels, y - 8);
      drawLabels?.(context);

      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `robot-visualization-${Date.now()}.png`;
      link.click();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Screenshot failed");
    }
  };

  const legend = LEGEND_IDS.map((id) => {
    const definition = LAYER_DEFINITIONS.find((layer) => layer.id === id);
    const config = configs[id];
    if (!definition || !config?.visible) {
      return null;
    }
    return {
      id,
      label: id === "global_cspace" ? "CSpace" : definition.label,
      color: config.color,
    };
  }).filter((entry): entry is { id: string; label: string; color: string } => !!entry);

  const pose = telemetry.pose;
  const rotationLabel = rotation < 0.5 || rotation > 359.5 ? "North up" : `${Math.round(rotation)}° rotated`;

  return (
    <section
      className="main-view"
      aria-label="Robot visualization"
      onKeyDown={(event) => {
        if (event.key === "Escape" && measuring) {
          clearMeasurement();
          setMeasuring(false);
        }
      }}
    >
      <div
        ref={containerRef}
        className={`scene-container${measuring ? " measuring" : ""}`}
        tabIndex={0}
        aria-label="Map viewport"
        onPointerDown={startDrag}
        onKeyDown={(event) => {
          if (event.key === "Escape") sceneRef.current?.toggleNavigationCluster();
          if ((event.shiftKey || event.key === "Escape") && drag.current) drag.current.candidate = null;
          const button = mapButton(event.target);
          if (button && event.key === "Enter") {
            event.preventDefault();
            if (!event.repeat && !event.shiftKey && !pointers.current.size) activate(button);
          }
        }}
        onContextMenu={(event) => {
          if (drag.current) drag.current.candidate = null;
          event.preventDefault();
        }}
        onPointerMove={movePointer}
        onPointerUp={finishDrag}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={cancelDrag}
      />

      {error ? <div className="scene-error">{error}</div> : null}

      <div className="scene-toolbar" role="toolbar" aria-label="Map tools">
        <Button
          size="sm"
          kind="ghost"
          renderIcon={FitToScreen}
          onClick={() => {
            stopFollowing();
            sceneRef.current?.fitToView();
            syncRotation();
          }}
        >
          Fit
        </Button>
        <Button size="sm" kind="ghost" renderIcon={CenterCircle} onClick={() => sceneRef.current?.focusRobot()}>
          Robot
        </Button>
        <Button
          size="sm"
          kind={follow ? "primary" : "ghost"}
          aria-pressed={follow}
          onClick={toggleFollow}
        >
          Follow
        </Button>
        <span className="toolbar-separator" aria-hidden="true" />
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          iconDescription="Zoom in"
          renderIcon={ZoomIn}
          onClick={() => sceneRef.current?.zoomBy(1.25)}
        />
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          iconDescription="Zoom out"
          renderIcon={ZoomOut}
          onClick={() => sceneRef.current?.zoomBy(0.8)}
        />
        <span className="toolbar-separator" aria-hidden="true" />
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          iconDescription="Rotate left"
          renderIcon={RotateCounterclockwise}
          onClick={() => rotateBy(-Math.PI / 12)}
        />
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          iconDescription="Rotate right"
          renderIcon={RotateClockwise}
          onClick={() => rotateBy(Math.PI / 12)}
        />
        <span className="toolbar-separator" aria-hidden="true" />
        <Button
          size="sm"
          kind={showGrid ? "primary" : "ghost"}
          aria-pressed={showGrid}
          renderIcon={GridIcon}
          onClick={() => {
            setShowGrid((value) => {
              const next = !value;
              sceneRef.current?.setHelpersVisible(next, showAxes);
              return next;
            });
          }}
        >
          Grid
        </Button>
        <Button
          size="sm"
          kind={showAxes ? "primary" : "ghost"}
          aria-pressed={showAxes}
          renderIcon={Crossroads}
          onClick={() => {
            setShowAxes((value) => {
              const next = !value;
              sceneRef.current?.setHelpersVisible(showGrid, next);
              return next;
            });
          }}
        >
          Axes
        </Button>
        <Button
          size="sm"
          kind={measuring ? "primary" : "ghost"}
          aria-pressed={measuring}
          renderIcon={Ruler}
          onClick={() => {
            clearMeasurement();
            setMeasuring(!measuring);
          }}
        >
          Measure
        </Button>
        {measuring ? (
          <Button size="sm" kind="ghost" onClick={clearMeasurement}>
            Clear measurement
          </Button>
        ) : null}
        <span className="toolbar-spacer" aria-hidden="true" />
        <Button
          size="sm"
          kind="ghost"
          hasIconOnly
          iconDescription="Screenshot"
          renderIcon={Camera}
          onClick={() => void downloadScreenshot()}
        />
      </div>

      <div className="map-frame-badge" aria-live="off">
        <span className="map-frame-name">Global map</span>
        {mapInfo ? (
          <span className="mono">
            {mapInfo.width} × {mapInfo.height} · {mapInfo.resolution.toFixed(2)} m
          </span>
        ) : (
          <span className="mono muted">waiting for frame</span>
        )}
      </div>

      <div
        className={`map-compass${rotation > 0.5 ? " rotated" : ""}`}
        data-rotation={Math.round(rotation)}
        aria-hidden="true"
      >
        <span className="compass-dial">
          <span className="compass-needle" style={{ transform: `rotate(${rotation}deg)` }} />
          <span className="compass-north">N</span>
        </span>
        <span className="compass-label">{rotationLabel}</span>
      </div>

      {measuring ? (
        <output className="scene-measurement" aria-label="Map measurement">
          {measurement ?? "Select the first point (Esc to exit)"}
        </output>
      ) : null}

      {legend.length > 0 ? (
        <div className="scene-legend">
          <span className="legend-title">Visible navigation overlays</span>
          {legend.map((entry) => (
            <span key={entry.id} className="legend-item">
              <span
                className={`legend-swatch${entry.id === "laser" ? " is-dotted" : ""}`}
                style={{ borderColor: entry.color, backgroundColor: entry.id === "laser" ? entry.color : undefined }}
                aria-hidden="true"
              />
              {entry.label}
            </span>
          ))}
        </div>
      ) : null}

      {scale ? (
        <div className="map-scale" aria-hidden="true">
          <span className="map-scale-bar" style={{ width: scale.pixels }} />
          <span className="mono">{scale.meters} m</span>
        </div>
      ) : null}

      <div className="map-axis" data-rotation={Math.round(rotation)} aria-hidden="true">
        <svg
          viewBox="0 0 42 42"
          style={{ transform: `rotate(${-rotation}deg)`, transformOrigin: "center" }}
        >
          <line x1="8" y1="34" x2="34" y2="34" stroke="#fa4d56" strokeWidth="1.5" />
          <line x1="8" y1="34" x2="8" y2="8" stroke="#42be65" strokeWidth="1.5" />
          <text x="36" y="37" fill="#fa4d56" fontSize="7">X</text>
          <text x="4" y="7" fill="#42be65" fontSize="7">Y</text>
        </svg>
      </div>

      <div className="map-status-strip">
        <div className="status-cluster">
          <span className={`status-led ${telemetry.poseStatus}`} aria-hidden="true" />
          <span className={`status-mode ${telemetry.poseStatus}`}>{statusLabel(telemetry.poseStatus)}</span>
          <span className={`laser-state ${telemetry.laserStatus}`}>
            {telemetry.laserStatus === "valid"
              ? `${NUMBER_FORMAT.format(telemetry.laserPoints)} laser points`
              : "laser idle"}
          </span>
          <span className="status-divider" aria-hidden="true" />
          <span className={`connection-inline ${status.state}`}>{status.error ?? status.state}</span>
        </div>
        <div className="pose-readout mono">
          <span>X {pose ? pose.x.toFixed(2) : "—"}</span>
          <span>Y {pose ? pose.y.toFixed(2) : "—"}</span>
          <span>θ {pose ? pose.theta.toFixed(2) : "—"}</span>
        </div>
      </div>
    </section>
  );
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Cannot compose screenshot"));
    image.src = source;
  });
}

function niceScale(metersPerPixel: number, targetPixels: number): number {
  const raw = Math.max(1, metersPerPixel * targetPixels);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized < 2 ? 1 : normalized < 5 ? 2 : 5;
  return step * magnitude;
}

function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}
