import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Close, ZoomIn } from "@carbon/icons-react";
import type { DecodedImage, MediaFrame } from "../types/dds";
import { decodeMediaFrame, drawDepthToCanvas } from "../protocol/mediaFrame";
import { latestDataStore } from "../state/latestDataStore";
import { statsStore } from "../state/statsStore";
import type { LayerConfig } from "../types/visualization";

interface Props {
  configs: Record<string, LayerConfig>;
  /** Toggles an imagery layer and its independent subscription. */
  onVisible?: (id: string, visible: boolean) => void;
  onStopNavigation?: () => void;
}

const IMAGE_TOPICS = [
  { topic: "sensors_camera_image", layer: "camera_image", label: "Camera", code: "CAM 01" },
  {
    topic: "sensors_top_camera_image",
    layer: "top_camera_image",
    label: "Top camera",
    code: "CAM 02",
  },
  { topic: "sensors_depth_image", layer: "depth_image", label: "Depth", code: "DEPTH 01" },
] as const;

function isMediaFrame(value: unknown): value is MediaFrame {
  return (
    !!value &&
    typeof value === "object" &&
    "header" in value &&
    "payload" in value &&
    (value as MediaFrame).payload instanceof Uint8Array
  );
}

function useDecodedImage(
  topic: string,
  active: boolean,
  rateHz: number | null,
): {
  image: DecodedImage | null;
  error: string | null;
  codec: string | null;
  measuredHz: number;
} {
  const [image, setImage] = useState<DecodedImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codec, setCodec] = useState<string | null>(null);
  const [measuredHz, setMeasuredHz] = useState(0);
  const rateRef = useRef(rateHz);
  rateRef.current = rateHz;

  useEffect(() => {
    let disposed = false;
    let decoding = false;
    let generation = 0;
    let pending: MediaFrame | null = null;
    let lastDecodeAt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let bitmap: ImageBitmap | null = null;
    const decodeTimes: number[] = [];

    const clearImage = () => {
      bitmap?.close();
      bitmap = null;
      decodeTimes.length = 0;
      setImage(null);
      setError(null);
      setCodec(null);
      setMeasuredHz(0);
    };
    clearImage();
    if (!active) {
      return;
    }

    const pump = (): void => {
      if (disposed || decoding || !pending) return;
      const frame = pending;
      pending = null;
      const request = generation;
      decoding = true;
      lastDecodeAt = Date.now();
      void decodeMediaFrame(frame).then((result) => {
        if (disposed || request !== generation) {
          if (result.ok && result.image.kind === "bitmap") result.image.bitmap.close();
          decoding = false;
          schedule();
          return;
        }
        if (result.ok) {
          decodeTimes.push(lastDecodeAt);
          if (decodeTimes.length > 6) {
            decodeTimes.shift();
          }
          if (decodeTimes.length >= 2) {
            const span = decodeTimes[decodeTimes.length - 1] - decodeTimes[0];
            setMeasuredHz(span > 0 ? ((decodeTimes.length - 1) * 1000) / span : 0);
          }
          setCodec(frame.header.codec || null);
          bitmap?.close();
          bitmap = result.image.kind === "bitmap" ? result.image.bitmap : null;
          setImage(result.image);
          setError(null);
        } else {
          statsStore.recordError(topic);
          setError(result.error.message);
        }
        decoding = false;
        schedule();
      });
    };

    const schedule = (): void => {
      if (disposed || decoding || !pending) return;
      const interval = rateRef.current ? 1000 / rateRef.current : 0;
      const wait = Math.max(0, interval - (Date.now() - lastDecodeAt));
      if (wait > 0) {
        if (!timer) {
          timer = setTimeout(() => {
            timer = null;
            pump();
          }, wait);
        }
        return;
      }
      pump();
    };

    const unsubscribe = latestDataStore.subscribe((changedTopic, sample) => {
      if (changedTopic !== topic) return;
      if (sample.status !== "valid") {
        generation += 1;
        pending = null;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        clearImage();
        return;
      }
      if (!isMediaFrame(sample.value)) return;
      pending = sample.value;
      schedule();
    });

    return () => {
      disposed = true;
      generation += 1;
      pending = null;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      unsubscribe();
      bitmap?.close();
    };
  }, [topic, active]);

  return { image, error, codec, measuredHz };
}

function LiveImage({
  image,
  label,
  metadata,
  time,
  rateHz,
  error,
  onStopNavigation,
}: {
  image: DecodedImage;
  label: string;
  metadata: string;
  time: string;
  rateHz: number | null;
  error: string | null;
  onStopNavigation?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  // Move a single canvas between empty hosts. Switching views never decodes or paints a second frame.
  const [canvas] = useState(() => document.createElement("canvas"));
  const mountCanvas = useCallback(
    (host: HTMLSpanElement | null) => {
      if (host) host.append(canvas);
    },
    [canvas],
  );

  useLayoutEffect(() => {
    if (!expanded) return;
    const viewer = dialog.current!;
    viewer.showModal();
    return () => viewer.close();
  }, [expanded]);

  useEffect(() => {
    if (image.kind === "depth") {
      drawDepthToCanvas(image, canvas, 5000);
      return;
    }

    canvas.width = image.bitmap.width;
    canvas.height = image.bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.save();
    context.translate(canvas.width, canvas.height);
    context.rotate(Math.PI);
    context.drawImage(image.bitmap, 0, 0);
    context.restore();
  }, [canvas, image]);

  function closeViewer() {
    dialog.current?.close();
    setExpanded(false);
  }

  const { width, height } = image.kind === "depth" ? image : image.bitmap;
  return (
    <>
      <button
        type="button"
        className="image-zoom"
        aria-label={`Enlarge ${label}`}
        title={`Enlarge ${label}`}
        aria-haspopup="dialog"
        onClick={() => setExpanded(true)}
      >
        {!expanded && <span ref={mountCanvas} />}
        <ZoomIn size={16} aria-hidden="true" />
      </button>
      {expanded && (
        <dialog
          ref={dialog}
          className="image-viewer"
          aria-label={`${label} live view`}
          style={{ width: `max(400px, calc((94dvh - 100px) * ${width / height}))` }}
          onKeyDown={(event) => event.stopPropagation()}
          onCancel={(event) => {
            event.preventDefault();
            closeViewer();
          }}
        >
          <div className="viewer-heading">
            <h2>{label}</h2>
            <span className="mono">{metadata}</span>
            <button type="button" aria-label="Close live view" onClick={closeViewer}>
              <Close size={22} />
            </button>
          </div>
          <span className="viewer-frame" ref={mountCanvas} />
          {error && <p role="alert">{error}</p>}
          <div className="viewer-footer mono">
            <span>{time}</span>
            <strong>{rateHz === null ? "Full" : `${rateHz} fps`}</strong>
            {onStopNavigation && (
              <button
                type="button"
                className="nav-stop"
                onClick={() => {
                  closeViewer();
                  onStopNavigation();
                }}
              >
                Stop navigation
              </button>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}

function ImageTile({
  topic,
  label,
  code,
  active,
  onToggle,
  onStopNavigation,
}: {
  topic: string;
  label: string;
  code: string;
  active: boolean;
  onToggle?: (visible: boolean) => void;
  onStopNavigation?: () => void;
}) {
  const [rateHz, setRateHz] = useState<number | null>(1);
  const { image, error, codec, measuredHz } = useDecodedImage(topic, active, rateHz);
  const size = image?.kind === "bitmap" ? image.bitmap : image;
  const metadata = size
    ? `${size.width} × ${size.height}${codec ? ` · ${codec.toUpperCase()}` : ""}`
    : active
      ? "waiting"
      : "off";
  const time = image
    ? `t=${image.timestamp.toFixed(3)}${measuredHz > 0 ? ` · ${measuredHz.toFixed(1)} Hz` : ""}`
    : "no frame";

  return (
    <article className={`image-tile${active ? " is-active" : ""}`}>
      <header>
        <span className="image-source">
          <strong>{label}</strong>
          <span className="image-code">{code}</span>
        </span>
        <span className="image-meta mono" title={codec ? `${codec.toUpperCase()} stream` : undefined}>
          {metadata}
        </span>
      </header>
      {image && active ? (
        <LiveImage
          image={image}
          label={label}
          metadata={metadata}
          time={time}
          rateHz={rateHz}
          error={error}
          onStopNavigation={onStopNavigation}
        />
      ) : (
        <p className="image-empty">{active ? "Subscribed · waiting for frame" : "Stream disabled"}</p>
      )}
      {error ? <p className="image-error">{error}</p> : null}
      <footer className="image-tile-footer">
        <span className={`stream-led${active ? (image ? " live" : " waiting") : ""}`} aria-hidden="true" />
        <span className="image-time mono">{time}</span>
        <select
          className="image-rate"
          aria-label={`${label} stream rate`}
          value={rateHz === null ? "full" : String(rateHz)}
          onChange={(event) => setRateHz(event.target.value === "full" ? null : Number(event.target.value))}
        >
          <option value="0.5">0.5 fps</option>
          <option value="1">1 fps</option>
          <option value="2">2 fps</option>
          <option value="5">5 fps</option>
          <option value="10">10 fps</option>
          <option value="full">Full</option>
        </select>
        <button
          type="button"
          className="image-toggle"
          aria-pressed={active}
          aria-label={`${label} stream`}
          disabled={!onToggle}
          onClick={() => onToggle?.(!active)}
        >
          {active ? "On" : "Off"}
        </button>
      </footer>
    </article>
  );
}

/**
 * @brief Collapsible imagery dock for camera, top camera, and depth streams.
 * @param[in] configs Layer configuration supplying stream visibility.
 * @param[in] onVisible Toggles an imagery layer and therefore its subscription.
 * @param[in] onStopNavigation Existing stop action while a navigation task is controllable.
 * @note Each tile owns its decoder and renders independently; toggling a stream
 *       never creates another WebGL scene or blocks the map tools.
 */
export function ImagePanel({ configs, onVisible, onStopNavigation }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const activeStreams = IMAGE_TOPICS.filter((entry) => configs[entry.layer]?.visible).length;

  return (
    <section className={`panel image-panel${collapsed ? " is-collapsed" : ""}`} aria-label="Imagery">
      <header className="image-panel-header">
        <div>
          <h2 className="panel-title">Imagery</h2>
          <p className="panel-subtitle">
            {activeStreams} of {IMAGE_TOPICS.length} streams · independent on/off and rate
          </p>
        </div>
        <button
          type="button"
          className="image-collapse"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? "Expand" : "Collapse"}
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </header>
      {!collapsed ? (
        <div className="image-grid">
          {IMAGE_TOPICS.map((entry) => (
            <ImageTile
              key={entry.topic}
              topic={entry.topic}
              label={entry.label}
              code={entry.code}
              active={configs[entry.layer]?.visible ?? false}
              onStopNavigation={onStopNavigation}
              onToggle={onVisible ? (visible) => onVisible(entry.layer, visible) : undefined}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
