import { useLayoutEffect, useRef, useEffect, useState } from "react";
import type { NavigationMode, NavigationStatus, SiteObject } from "../../../../api/navigationApi.js";
import type { NavigationPanelModel } from "../hooks/useNavigationControl";
import { useInlineStopAlert } from "../state/navigationAlerts";

const modes: Record<NavigationMode, string> = { single: "Point to point", loop: "Loop", random: "Random" };

function objectLabel(item: SiteObject) {
  if (item.id === "builtin:empty") return "Empty · Unload or clear";
  return (
    item.name +
    " · " +
    (item.issue ??
      (item.kind === "carrier"
        ? item.perceptionWkt
          ? "Dock + Lift"
          : "Set carrier"
        : item.kind === "charger"
          ? "Dock to charge"
          : item.kind))
  );
}
export function retryLabel(s: NavigationStatus, now: number) {
  if (s.state === "Retrying" && s.retryAt)
    return `Retry ${s.attemptNumber} of ${s.retryCount} in ${Math.max(0, Math.ceil((s.retryAt - now) / 1000))} s`;
  if (s.attemptNumber && s.retryCount != null) return `Attempt ${s.attemptNumber} of ${s.retryCount + 1}`;
  return "";
}
function Attempts({ status: s }: { status: NavigationStatus }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!s.retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [s.retryAt]);
  const failures = s.failures ?? [];
  const last = failures[failures.length - 1];
  return (
    <>
      {s.attemptNumber && <small>{retryLabel(s, now)}</small>}
      {s.arrivalObject && (
        <span>
          {s.state === "ApplyingCarrier" ? "Arrived · Applying" : "On arrival"} · {s.arrivalObject}
        </span>
      )}
      {last && (
        <div className={s.state === "Failed" ? "nav-risk" : "nav-diagnostic"}>
          <span>
            {last.stage === "arrival" ? "Arrived · Carrier write" : last.stage} · {last.source} {last.code}
          </span>
          <span>{last.message}</span>
          {!last.retryable && s.state === "Failed" && <small>Not eligible for automatic retry.</small>}
          {failures.length > 1 && (
            <details>
              <summary>View all {failures.length} attempts</summary>
              {failures.map((f) => (
                <div key={f.attemptNumber}>
                  {f.attemptNumber} · {f.code} · {f.message}
                </div>
              ))}
            </details>
          )}
        </div>
      )}
    </>
  );
}

export function taskSummary(s: NavigationStatus) {
  return [
    s.mode && modes[s.mode],
    s.target?.name,
    s.phase && s.phase !== "Navigate" ? s.phase : null,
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
  const options = model.objects.map((item) => (
    <option key={item.id} value={item.id}>
      {objectLabel(item)}
    </option>
  ));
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
  const allChecked = points.length > 0 && checked.size === points.length;
  const partiallyChecked = checked.size > 0 && !allChecked;
  const selectionHint = "Shift + click to invert selection";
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
      {enabled && (
        <small>Navigation continues after disconnect or page close. Turn Off or use Stop to end the task.</small>
      )}
      {!enabled && control.active && status?.state !== "Unconfirmed" && (
        <small>
          {status?.observer ? "Viewing another robot entry" : "Backend task"} · {status?.state}
        </small>
      )}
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
            <button type="button" data-testid="navigation-refresh" disabled={model.binding} onClick={control.refresh}>
              Refresh
            </button>
          </div>
          <div className="nav-line nav-point-controls">
            <label title={selectionHint}>
              <input
                type="checkbox"
                checked={allChecked}
                ref={(input) => {
                  if (input) input.indeterminate = partiallyChecked;
                }}
                aria-description={selectionHint}
                disabled={!points.length}
                onChange={(event) => {
                  const invert = event.nativeEvent instanceof MouseEvent && event.nativeEvent.shiftKey;
                  const select = event.target.checked;
                  control.edit({
                    checkedIds: points.filter((p) => (invert ? !checked.has(p.id) : select)).map((p) => p.id),
                  });
                }}
              />
              Select all
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={model.showMapPoints}
              className="nav-switch"
              data-testid="navigation-map-points-toggle"
              onClick={() => model.setShowMapPoints((visible) => !visible)}
            >
              Show points on map
              <span aria-hidden="true" />
            </button>
          </div>
          {model.loading && <div role="status">Loading map points...</div>}
          {model.error && <div role="alert">{model.error}</div>}
          {snapshot?.warnings.map((warning, index) => (
            <div key={index}>{warning}</div>
          ))}
          {snapshot?.orphanBindings?.map((link) => (
            <div className="nav-line" key={link.pointId}>
              <small>
                {link.pointName} removed · {model.objects.find((o) => o.id === link.objectId)?.name}
              </small>
              <button
                type="button"
                disabled={model.binding || model.loading || model.stale}
                onClick={() => void control.bind(link.pointId, null)}
              >
                Unlink
              </button>
            </div>
          ))}
          {snapshot && !points.length && <div>No valid points.</div>}
          {snapshot?.bindingsVersion && points.length > 0 && (
            <div className="nav-line nav-point-headings">
              <small>Point</small>
              <small>Object on arrival</small>
            </div>
          )}
          <div ref={listRef} className="nav-list" data-testid="navigation-list">
            {points.map(({ id, name, x, y, objectId, bindingInvalid }) => (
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
                    {x.toFixed(2)}, {y.toFixed(2)} m
                  </small>
                </button>
                {snapshot?.bindingsVersion && (
                  <select
                    aria-label={`On arrival at ${name}`}
                    title={
                      bindingInvalid
                        ? "Point changed. Unlink or replace the object."
                        : model.objects.find((o) => o.id === objectId)?.name
                    }
                    value={bindingInvalid ? "stale" : (objectId ?? "")}
                    disabled={model.binding || model.loading || model.stale || !snapshot.canControl}
                    onChange={(e) => void control.bind(id, e.target.value || null)}
                  >
                    {bindingInvalid && (
                      <option value="stale" disabled>
                        Point changed
                      </option>
                    )}
                    <option value="">None · Keep current carrier</option>
                    {options}
                  </select>
                )}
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
          <div className="nav-line">
            <label htmlFor="navigation-retries">Retries</label>
            <div className="nav-rounds">
              <button
                type="button"
                aria-label="Decrease retries"
                disabled={Number(model.retries) <= 0}
                onClick={() => control.edit({ retries: String(Number(model.retries) - 1) })}
              >
                −
              </button>
              <input
                id="navigation-retries"
                data-testid="navigation-retries"
                type="number"
                min="0"
                max="10"
                step="1"
                value={model.retries}
                onChange={(e) => control.edit({ retries: e.target.value })}
              />
              <button
                type="button"
                aria-label="Increase retries"
                disabled={Number(model.retries) >= 10}
                onClick={() => control.edit({ retries: String(Number(model.retries) + 1) })}
              >
                +
              </button>
            </div>
            <small>Navigation · 0 = off</small>
          </div>
          {snapshot?.points.some((p) => p.objectId && (mode === "single" ? p.id === focusedId : checked.has(p.id))) && (
            <small>Dock and undock each allow 3 retries. Lift and unlift run once.</small>
          )}
          {model.catalogError && <div role="alert">{model.catalogError}</div>}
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
            {status?.phase === "Verify departure" && <small>Checking distance from charger (&gt; 1.0 m)</small>}
            {status?.distanceRemaining != null && <small>{status.distanceRemaining.toFixed(2)} m remaining</small>}
            {status && status.state !== "Idle" && <Attempts status={status} />}
            {status?.carrierWrite?.state === "accepted" && (
              <button
                type="button"
                onClick={() => {
                  control.showLibrary(true);
                  requestAnimationFrame(() =>
                    document.querySelector(".object-library")?.scrollIntoView({ block: "nearest" }),
                  );
                }}
              >
                {status.carrierWrite.name} accepted · Sync on next behavior · View carrier status
              </button>
            )}
            {!status?.failures?.length && status?.reason && <div>{status.reason.replace(/_/g, " ")}</div>}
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
