import { useEffect, useRef, useState } from "react";
import {
  Add,
  Subtract,
  FitToScreen,
  Camera,
  Ruler,
  RotateClockwise,
  LocationCurrent,
  ZoomFit,
  Map as MapIcon,
} from "@carbon/react/icons";
import { draw, pick, type Options } from "./canvas";
import { distance, world, type Point, type Scene } from "./scene";
import type { MapMarkerPose } from "../robot-visualization/dds/decoders/marker";

export function MapBoard({
  scene: s,
  round,
  options: o,
  connected,
  reconnect,
  now,
}: {
  scene: Scene;
  round?: number;
  options: Options;
  connected: boolean;
  reconnect: () => void;
  now: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [measure, toggle] = useState(false);
  const [cursor, move] = useState<Point>();
  const [marker, select] = useState<MapMarkerPose>();
  const [, update] = useState(0);
  const drag = useRef<{ id: number; x: number; y: number; rotate: boolean; moved: boolean }>();
  const followBefore = useRef(false);
  const paint = () => {
    if (ref.current) draw(ref.current, s, o, measure ? cursor : undefined);
  };
  function cancelDrag({ pointerId }: { pointerId: number }) {
    if (drag.current?.id === pointerId) drag.current = undefined;
  }
  useEffect(paint, [now, o, cursor, measure]);
  useEffect(() => {
    const observer = new ResizeObserver(paint);
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [o]);
  function zoom(ratio: number, pointer?: { x: number; y: number }) {
    const canvas = ref.current;
    const before = pointer && canvas && pick(canvas, s, pointer.x, pointer.y);
    s.view.scale = Math.max(0.01, Math.min(5000, s.view.scale * ratio));
    if (pointer && canvas && before && !s.follow) {
      const after = pick(canvas, s, pointer.x, pointer.y);
      s.view.x += before.x - after.x;
      s.view.y += before.y - after.y;
    }
    paint();
  }
  function measuring(enable: boolean) {
    if (enable) {
      followBefore.current = s.follow;
      s.follow = false;
      move({ x: s.view.x, y: s.view.y });
      ref.current?.focus();
    } else {
      s.follow = followBefore.current;
      s.measure = [];
    }
    toggle(enable);
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        select(undefined);
        if (measure) measuring(false);
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [measure]);
  const [a, b = cursor] = s.measure;
  const d = a && b && distance(a, b);
  const p = s.pose();
  const live =
    connected &&
    s.live &&
    (["global", "local"] as const).some((k) => o[k] && performance.now() - (s.ages[k] ?? -Infinity) <= 10000);
  const stamp = `${live ? "LIVE" : "FROZEN"}  /  ${s.updated ? new Date(s.updated).toLocaleTimeString() : "—"}`;
  function screenshot() {
    const target = document.createElement("canvas"),
      source = ref.current!;
    target.width = source.width;
    target.height = source.height;
    const ctx = target.getContext("2d")!;
    ctx.drawImage(source, 0, 0);
    ctx.fillStyle = "#161616";
    ctx.fillRect(10, 10, 370, 28);
    ctx.fillStyle = "#fff";
    ctx.font = "14px monospace";
    ctx.fillText(`Screenshot / ${round ? "Run " + round : "Monitor"} / ${stamp}`, 18, 29);
    target.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "mapping-observation-" + Date.now() + ".png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    });
  }
  return (
    <div className="rm-board">
      <div className="rm-tools" aria-label="Map tools">
        <button
          onClick={() => {
            s.fit = true;
            s.follow = false;
            paint();
          }}
        >
          <FitToScreen />
          Fit
        </button>
        <button
          disabled={!p}
          onClick={() => {
            if (p) {
              s.view.x = p.x;
              s.view.y = p.y;
              paint();
            }
          }}
        >
          <LocationCurrent />
          Robot
        </button>
        <button
          disabled={measure}
          aria-pressed={s.follow}
          onClick={() => {
            s.follow = !s.follow;
            update((n) => n + 1);
          }}
        >
          Follow
        </button>
        <button aria-label="Zoom in" onClick={() => zoom(1.25)}>
          <Add />
        </button>
        <button aria-label="Zoom out" onClick={() => zoom(0.8)}>
          <Subtract />
        </button>
        <button
          aria-label="Rotate clockwise"
          title="Rotate 45° clockwise. Right-drag or Shift + drag on the map to rotate freely."
          onClick={() => {
            s.view.angle += Math.PI / 4;
            paint();
          }}
        >
          <RotateClockwise />
        </button>
        <button
          aria-label="Reset orientation"
          onClick={() => {
            s.view.angle = 0;
            paint();
          }}
        >
          <ZoomFit />
        </button>
        <button aria-pressed={measure} onClick={() => measuring(!measure)}>
          <Ruler />
          Measure
        </button>
        <button aria-label="Save screenshot" onClick={screenshot}>
          <Camera />
        </button>
      </div>
      <div className="rm-surface">
        <canvas
          ref={ref}
          aria-label="Mapping canvas"
          aria-description="Drag to pan. Right-drag or Shift + drag horizontally to rotate."
          onContextMenu={(e) => e.preventDefault()}
          tabIndex={0}
          onKeyDown={(e) => {
            if (!measure) return;
            const point = cursor ?? s.view;
            if (e.key === "Enter") {
              e.preventDefault();
              s.measure = s.measure.length === 1 ? [s.measure[0], point] : [point];
              update((n) => n + 1);
              paint();
              return;
            }
            const direction: Record<string, [number, number]> = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowDown: [0, 1],
              ArrowUp: [0, -1],
            };
            const step = direction[e.key];
            if (!step) return;
            e.preventDefault();
            const delta = e.shiftKey ? 10 : 1;
            move(world({ x: step[0] * delta, y: step[1] * delta }, { ...s.view, x: point.x, y: point.y }));
          }}
          style={{ cursor: measure ? "crosshair" : "grab" }}
          onWheel={(e) => zoom(e.deltaY > 0 ? 0.86 : 1.16, { x: e.clientX, y: e.clientY })}
          onPointerDown={(e) => {
            if (drag.current || (e.button !== 0 && e.button !== 2)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              rotate: e.button === 2 || e.shiftKey,
              moved: false,
            };
          }}
          onPointerMove={(e) => {
            const prev = drag.current;
            if (prev && prev.id !== e.pointerId) return;
            if (prev) {
              const dx = e.clientX - prev.x;
              const dy = e.clientY - prev.y;
              if (prev.rotate) {
                s.view.angle = (s.view.angle + dx * 0.01) % (2 * Math.PI);
              } else if (prev.moved || Math.hypot(dx, dy) > 3) {
                const center = world({ x: -dx, y: -dy }, s.view);
                s.follow = false;
                s.view.x = center.x;
                s.view.y = center.y;
                prev.moved = true;
              }
              if (prev.rotate || prev.moved) {
                prev.x = e.clientX;
                prev.y = e.clientY;
              }
            }
            move(pick(e.currentTarget, s, e.clientX, e.clientY));
          }}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          onPointerUp={(e) => {
            const prev = drag.current;
            if (!prev || prev.id !== e.pointerId) return;
            cancelDrag(e);
            if (prev.rotate || prev.moved || e.button !== 0) return;
            const at = pick(e.currentTarget, s, e.clientX, e.clientY);
            move(at);
            if (measure) s.measure = s.measure.length === 1 ? [s.measure[0], at] : [at];
            else
              select(
                o.markers ? s.markers?.find((m) => distance(m, at).length * s.view.scale < 14) : undefined,
              );
          }}
        />
        {!s.updated && !p && !a && (
          <div className="rm-empty">
            <MapIcon size={48} />
            <strong>Waiting for a new map</strong>
            <span>
              {s.live ? "Waiting for SLAM preview frames." : "Live layers will appear after mapping starts."}
            </span>
          </div>
        )}
        {s.updated && <span className="rm-badge">{stamp}</span>}
        {measure && (
          <div className="rm-distance">
            {d
              ? `${d.length.toFixed(2)} m · ΔX ${d.dx.toFixed(2)} m · ΔY ${d.dy.toFixed(2)} m`
              : "Select two points"}{" "}
            <button
              onClick={() => {
                s.measure = [];
                move(undefined);
              }}
            >
              Clear
            </button>
          </div>
        )}
        {marker && o.markers && s.markers?.includes(marker) && (
          <div className="rm-marker">
            <button onClick={() => select(undefined)}>Close</button>
            <strong>Marker pose</strong>
            <p>World position (m)</p>
            {[marker.x, marker.y, marker.z].map((n) => n.toFixed(2)).join(", ")}
            <p>Quaternion (x, y, z, w)</p>
            {[marker.qx, marker.qy, marker.qz, marker.qw].map((n) => n.toFixed(3)).join(", ")}
          </div>
        )}
        {!connected ? (
          <div className="rm-disconnected">
            Monitor unavailable. <button onClick={reconnect}>Reconnect</button>
          </div>
        ) : performance.now() < s.measurementClearedUntil ? (
          <div className="rm-disconnected">Measurement cleared after a session change.</div>
        ) : (
          s.hint && <div className="rm-disconnected">{s.hint}</div>
        )}
      </div>
      <footer>
        <LocationCurrent /> Robot pose{" "}
        {p
          ? `X ${p.x.toFixed(2)} m · Y ${p.y.toFixed(2)} m · θ ${((p.theta * 180) / Math.PI).toFixed(1)}°`
          : "—"}
        <span>{s.laser ? `Laser / pose ${s.laser.dt.toFixed(0)} ms` : "No paired cloud"}</span>
        {cursor && (
          <span>
            Cursor {cursor.x.toFixed(2)}, {cursor.y.toFixed(2)} m
          </span>
        )}
      </footer>
    </div>
  );
}
