import { useEffect, useState } from "react";
import { SidePanelOpen } from "@carbon/icons-react";
import type { NavigationPanelModel } from "../hooks/useNavigationControl";
import { taskSummary, retryLabel } from "./NavigationControlPanel";

interface Props {
  navigation: NavigationPanelModel;
  /** Human-readable active robot profile name. */
  robotName: string;
  /** WebSocket endpoint shown as secondary context. */
  robotUrl: string;
  /** Number of image layers currently enabled. */
  imageStreams: number;
  /** Whether the inspector can be opened from the stage header. */
  showInspectorAction: boolean;
  /** Opens the inspector sheet on compact layouts. */
  onOpenInspector: () => void;
}

function endpointLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.host || url;
  } catch {
    return url;
  }
}

/**
 * @brief Page header for the live operations stage, carrying the page title,
 *        robot context, and low-frequency status chips.
 * @param[in] robotName Active profile name.
 * @param[in] robotUrl Active endpoint used for secondary context.
 * @param[in] imageStreams Count of enabled imagery streams.
 * @param[in] showInspectorAction Whether to render the compact inspector trigger.
 * @param[in] onOpenInspector Opens the inspector sheet.
 * @note The UTC clock updates once per second and is intentionally local to this
 *       header so higher-frequency render code is not re-rendered.
 */
export function StageHeader({
  navigation,
  robotName,
  robotUrl,
  imageStreams,
  showInspectorAction,
  onOpenInspector,
}: Props) {
  const [clock, setClock] = useState(() => utcClock());

  useEffect(() => {
    const timer = setInterval(() => setClock(utcClock()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { status, control, submitting } = navigation;
  if (
    submitting ||
    (status && status.state !== "Idle" && (navigation.enabled || control.active || status.state === "Failed"))
  ) {
    const failure = status?.failures?.[status.failures.length - 1];
    const unconfirmed = status?.state === "Unconfirmed";
    return (
      <div className={`stage-header nav-stage${unconfirmed || status?.state === "Failed" ? " nav-risk" : ""}`}>
        <span>
          {unconfirmed
            ? `${robotName} / Stop unconfirmed`
            : submitting && !control.active
              ? "Starting"
              : `${status?.state} / ${status && taskSummary(status)}`}
          {status && control.active && !navigation.ready && <small> · Checking status</small>}
          {status && control.active && !navigation.enabled && <small> · Background</small>}
          {status && ["Failed", "Retrying"].includes(status.state) && (
            <>
              <br />
              {retryLabel(status, Date.now())} · {failure ? failure.message : status.reason}
            </>
          )}
        </span>
        {showInspectorAction && (
          <button type="button" className="stage-action" onClick={onOpenInspector}>
            <SidePanelOpen size={16} />
            Inspector
          </button>
        )}
        {unconfirmed ? (
          <button
            type="button"
            className="nav-stop"
            data-testid="navigation-stage-retry"
            disabled={navigation.stopping || status.observer}
            onClick={control.verify}
          >
            Retry stop
          </button>
        ) : (
          (control.active || submitting) && (
            <button
              type="button"
              className="nav-stop"
              data-testid="navigation-stage-stop"
              disabled={!control.canStop}
              onClick={control.stop}
            >
              Stop navigation
            </button>
          )
        )}
      </div>
    );
  }

  return (
    <div className="stage-header">
      <div className="stage-heading">
        <div className="stage-title-row">
          <h1>Live operations</h1>
          <span className="stage-mode">2D</span>
        </div>
        <p className="stage-subtitle">
          map · {robotName} <span aria-hidden="true">/</span> {endpointLabel(robotUrl)}
        </p>
      </div>
      <div className="stage-meta">
        <span className="meta-chip">Low bandwidth</span>
        <span className="meta-chip">Imagery {imageStreams} on</span>
        <time className="stage-clock" dateTime={new Date().toISOString()}>
          {clock}
        </time>
        {showInspectorAction ? (
          <button type="button" className="stage-action" onClick={onOpenInspector}>
            <SidePanelOpen size={16} />
            Inspector
          </button>
        ) : null}
      </div>
    </div>
  );
}

function utcClock(): string {
  const now = new Date();
  const hours = now.getUTCHours().toString().padStart(2, "0");
  const minutes = now.getUTCMinutes().toString().padStart(2, "0");
  const seconds = now.getUTCSeconds().toString().padStart(2, "0");
  return `${hours}:${minutes}:${seconds} UTC`;
}
