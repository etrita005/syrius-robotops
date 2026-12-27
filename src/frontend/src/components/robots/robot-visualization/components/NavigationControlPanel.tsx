import { useLayoutEffect, useRef } from "react";
import type { NavigationMode, NavigationStatus } from "../../../../api/navigationApi.js";
import type { NavigationPanelModel } from "../hooks/useNavigationControl";
import { useInlineStopAlert } from "../state/navigationAlerts";

const modes: Record<NavigationMode, string> = { single: "Point to point", loop: "Loop", random: "Random" };

export function taskSummary(s: NavigationStatus) {
  return [
    s.mode && modes[s.mode],
    s.target?.name,
    s.index && s.count ? `Point ${s.index} of ${s.count}` : null,
    s.round && s.rounds != null ? `Round ${s.round}${s.rounds ? ` of ${s.rounds}` : " (Continuous)"}` : null,
    s.pendingTarget && `Pending: ${s.pendingTarget.name}`,
  ]
    .filter(Boolean)
    .join(" / ");
}

export function NavigationControlPanel({ model }: { model: NavigationPanelModel }) {
  const { enabled, control, points, snapshot, mode, rounds, focusedId, checkedIds, status, startReason } = model;
  useInlineStopAlert(status);
  const checked = new Set(checkedIds);
  const listRef = useRef<HTMLDivElement>(null);
  const target = points.find((point) => point.id === focusedId);
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(".is-focused");
    if (!list || !row) return;
    const bounds = list.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
  }, [focusedId, points, model.focusRequest]);
  const select = (invert: boolean) =>
    control.edit({
      checkedIds: points.filter((p) => !invert || !checked.has(p.id)).map((p) => p.id),
    });
  return (
    <section className="panel rv-navigation" data-testid="navigation-panel">
      <div className="nav-line">
        <h2 className="panel-title">Navigation control</h2>
        {enabled && snapshot?.sketchId && <small className="nav-live">Live robot</small>}
        {enabled && snapshot?.simulated && <small className="nav-simulation">Simulation</small>}
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Navigation control"
          disabled={!model.connected && !enabled}
          className="nav-switch"
          data-testid="navigation-toggle"
          onClick={control.toggle}
        >
          {enabled ? "On" : "Off"}
          <span />
        </button>
      </div>
      {status?.state === "Unconfirmed" && (
        <div className="nav-risk" role="alert">
          <strong>{status.robotId} / Stop unconfirmed</strong>
          <span>Robot may still be moving. Check on site and use the emergency stop if needed.</span>
          <button
            type="button"
            className="nav-stop"
            disabled={model.stopping || status.observer}
            onClick={control.verify}
          >
            Retry stop
          </button>
        </div>
      )}
      {enabled && (
        <>
          <div className="nav-line">
            <span>Map points</span>
            <span>
              {checked.size} / {points.length} checked
            </span>
            <button type="button" data-testid="navigation-refresh" onClick={control.refresh}>
              Refresh
            </button>
          </div>
          <div className="nav-line">
            <button type="button" onClick={() => select(false)}>
              Select all
            </button>
            <button type="button" onClick={() => select(true)}>
              Invert selection
            </button>
            <small>X, Y (m)</small>
          </div>
          {model.loading && <div role="status">Loading map points...</div>}
          {model.error && <div role="alert">{model.error}</div>}
          {snapshot?.warnings.map((warning, index) => (
            <div key={index}>{warning}</div>
          ))}
          {snapshot && !points.length && <div>No valid points.</div>}
          <div ref={listRef} className="nav-list" data-testid="navigation-list">
            {points.map(({ id, name, x, y }) => (
              <div key={id} data-testid={`navigation-point-${id}`} className={focusedId === id ? "is-focused" : ""}>
                <input
                  type="checkbox"
                  aria-label={`Select ${name}`}
                  checked={checked.has(id)}
                  onChange={(event) => {
                    if (event.target.checked) checked.add(id);
                    else checked.delete(id);
                    control.edit({ checkedIds: Array.from(checked) });
                  }}
                />
                <button type="button" aria-pressed={focusedId === id} onClick={() => control.edit({ focusedId: id })}>
                  <span title={name}>{name}</span>
                  {model.map.targetId === id && <strong>Target</strong>}
                  <small>
                    {x.toFixed(2)}, {y.toFixed(2)}
                  </small>
                </button>
              </div>
            ))}
          </div>
          <h3 className="panel-title">Create task</h3>
          <div className="nav-modes" data-testid="navigation-mode" role="group" aria-label="Navigation mode">
            {(Object.keys(modes) as NavigationMode[]).map((key) => (
              <button
                key={key}
                type="button"
                data-testid={`navigation-mode-${key}`}
                aria-pressed={mode === key}
                onClick={() => control.edit({ mode: key })}
              >
                {modes[key]}
              </button>
            ))}
          </div>
          {mode === "single" && target && <small data-testid="navigation-draft-target">Selected: {target.name}</small>}
          {mode === "loop" && (
            <div className="nav-line">
              <label htmlFor="navigation-rounds">Rounds</label>
              <div className="nav-rounds">
                <button
                  type="button"
                  aria-label="Decrease rounds"
                  disabled={!Number.isSafeInteger(Number(rounds)) || Number(rounds) <= 0}
                  onClick={() => control.edit({ rounds: String(Number(rounds) - 1) })}
                >
                  −
                </button>
                <input
                  id="navigation-rounds"
                  type="number"
                  min="0"
                  step="1"
                  data-testid="navigation-rounds"
                  value={rounds}
                  onChange={(event) => control.edit({ rounds: event.target.value })}
                />
                <button
                  type="button"
                  aria-label="Increase rounds"
                  disabled={!Number.isSafeInteger(Number(rounds)) || Number(rounds) >= Number.MAX_SAFE_INTEGER}
                  onClick={() => control.edit({ rounds: String(Number(rounds) + 1) })}
                >
                  +
                </button>
              </div>
              <small>{rounds && Number(rounds) === 0 ? "Continuous" : "0 = Continuous"}</small>
            </div>
          )}
          {mode === "random" && <small>Visit each checked point once.</small>}
          {snapshot?.sketchId && snapshot.canControl && status?.live && (
            <label className="nav-confirm">
              <input
                type="checkbox"
                data-testid="navigation-confirm-live"
                checked={model.confirmed}
                disabled={model.loading || model.submitting || model.stale || (control.active && !control.canStop)}
                onChange={(event) => control.confirmLive(event.target.checked)}
              />
              <span>
                <strong>Live motion</strong> · I verified the robot, map and target. I have exclusive control, the area
                is clear and the emergency stop is within reach.
              </span>
            </label>
          )}
          <button
            type="button"
            data-testid="navigation-start"
            className="nav-start"
            disabled={!!startReason}
            aria-describedby="navigation-start-hint"
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.repeat) event.preventDefault();
            }}
            onClick={(event) => {
              if (event.detail < 2) void control.start();
            }}
          >
            Start navigation
          </button>
          <small id="navigation-start-hint">
            {startReason ||
              (control.active
                ? "Starting will replace the current task."
                : "Check your selection, then click Start navigation.")}
          </small>
          <div className="nav-current" data-testid="navigation-status" aria-live="polite">
            <div className="nav-line">
              Current task <strong>{status?.state ?? "Checking..."}</strong>
            </div>
            {status && <div>{status.state === "Idle" ? "No active task" : taskSummary(status)}</div>}
            {status?.distanceRemaining != null && <small>{status.distanceRemaining.toFixed(2)} m remaining</small>}
            {status?.reason && <div>{status.reason.replace(/_/g, " ")}</div>}
            {status?.errorCode && status.errorCode !== status.reason && <div>Error {status.errorCode}</div>}
            <button
              type="button"
              className="nav-stop"
              data-testid="navigation-cancel"
              disabled={!control.canStop}
              onClick={control.stop}
            >
              {status?.pendingTaskId ? "Stop and cancel replacement" : "Stop navigation"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
