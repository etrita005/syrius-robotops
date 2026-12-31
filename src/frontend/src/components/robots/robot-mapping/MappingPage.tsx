import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal } from "@carbon/react";
import { Download, Image, Layers, PlayFilled, StopFilled, Tools, Renew } from "@carbon/react/icons";
import { BackToRobotsButton } from "../BackToRobotsButton";
import { MapBoard } from "./MapBoard";
import { Scene, layers, type Layer } from "./scene";
import { defaults, layerNames } from "./canvas";
import { useControl, useMonitor, type Action, type Status } from "./connection";
import { useRobotVisualizationRobot } from "../../../hooks/useRobotVisualizationRobot.js";
import type { RobotWithBasicInfoResponse } from "../../../types/robot.js";
import "./mapping.css";

const leaveMessage =
  "Other tasks remain available. Leaving this page keeps mapping work running and does not restore VRS. Save your results and restore services before changing the address or port, or deleting the robot or solution.";
const labels = {
  prepare: "Prepare mapping",
  start: "Start mapping",
  stop: "End mapping",
  preview: "Preview PNG",
  download: "Download map",
  restore: "Exit & restore services",
};
const titles = {
  Idle: "Not prepared",
  Ready: "Ready to start",
  Mapping: "Mapping",
  Review: "Check device",
  Results: "Map saved",
};
const steps = {
  prepare: "Preparing",
  start: "Starting",
  stop: "Saving map",
  preview: "Loading preview",
  download: "Downloading map",
  restore: "Restoring services",
};
const elapsed = (ms: number) => new Date(Math.max(0, ms)).toISOString().slice(11, 19);
const size = (bytes?: number) =>
  !bytes ? "" : bytes < 1024 ? bytes + " B" : (bytes / 1024 ** 2).toFixed(2) + " MB";
type Props = { solutionId: string; robotId: string; onBack: () => void; theme: string };

function Preview({ url, state, close }: { url: string; state: Status; close: () => void }) {
  const [zoom, setZoom] = useState(0);
  const [info, setInfo] = useState("Loading…");
  const [width, setWidth] = useState(0);
  const start = useRef<PointOfDrag>();
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [close]);
  return (
    <Modal
      open
      passiveModal
      size="lg"
      onRequestClose={close}
      modalHeading={`PreviewMap.png · Run ${state.round}`}
    >
      <div className="rm-preview-tools">
        <button onClick={() => setZoom(0)}>Fit</button>
        <button onClick={() => setZoom(1)}>1:1</button>
        <button aria-label="Enlarge preview" onClick={() => setZoom(Math.min((zoom || 1) * 1.25, 8))}>
          +
        </button>
        <button aria-label="Shrink preview" onClick={() => setZoom(Math.max((zoom || 1) * 0.8, 0.1))}>
          −
        </button>
        {info} · {new Date(Number(state.artifacts.png.modified) * 1000).toLocaleString()}
      </div>
      <div
        className="rm-preview"
        onPointerDown={(e) => {
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop };
        }}
        onPointerMove={(e) => {
          if (start.current)
            e.currentTarget.scrollTo(start.current.x - e.clientX, start.current.y - e.clientY);
        }}
        onPointerUp={() => {
          start.current = undefined;
        }}
      >
        <img
          alt="Saved map preview"
          src={url}
          draggable={false}
          onError={() => setInfo("Preview unavailable. Retry preview.")}
          onLoad={(e) => {
            const img = e.currentTarget;
            setWidth(img.naturalWidth);
            setInfo(`${img.naturalWidth} × ${img.naturalHeight} px`);
          }}
          style={zoom ? { width: width * zoom, maxWidth: "none" } : { maxWidth: "100%", maxHeight: "55vh" }}
        />
      </div>
    </Modal>
  );
}
type PointOfDrag = { x: number; y: number };

export default function MappingPage(props: Props) {
  const context = useRobotVisualizationRobot(props.solutionId, props.robotId);
  const [changed, setChanged] = useState(false);
  const address = context.robot?.address;
  const port = context.robot?.port;
  const checkTarget = useCallback(
    (host?: string, sshPort?: number) => {
      if (host === address && sshPort === port) return true;
      setChanged(true);
      return false;
    },
    [address, port],
  );
  if (changed || context.loading || !context.robot || context.error) {
    return (
      <header className="rm-heading">
        <h1>Robot mapping</h1>
        {context.loading ? (
          <span role="status">Loading robot…</span>
        ) : (
          <span role="alert">
            {changed
              ? "Robot changed or removed. Reopen mapping from the robot list."
              : (context.error?.replace("Reopen visualization", "Reopen mapping") ?? "Robot unavailable.")}
          </span>
        )}
        <BackToRobotsButton testId="robot-mapping-back" onBack={props.onBack} />
      </header>
    );
  }
  return <Workspace {...props} info={context.robot} checkTarget={checkTarget} />;
}

function Workspace({
  solutionId,
  robotId,
  onBack,
  info,
  checkTarget,
}: Props & { info: RobotWithBasicInfoResponse; checkTarget: (address?: string, port?: number) => boolean }) {
  const base = `/api/solutions/${solutionId}/robots/${robotId}/mapping`;
  const [scene] = useState(() => new Scene());
  const [opts, options] = useState(defaults);
  const [filtered, setFiltered] = useState(false);
  const { state: s, busy, checking, act, refresh, error } = useControl(base, checkTarget);
  const stream = s?.observingExternal ? "external" : s?.runId;
  const { session, ws, reconnect } = useMonitor(base, scene, filtered, checkTarget, stream);
  const [confirm, ask] = useState<{ action: Action | "back"; snapshot: Status }>();
  const [sending, send] = useState<Action>();
  const [hidden, hide] = useState(false);
  const [notice, setNotice] = useState("");
  const [preview, show] = useState("");
  const [now, setNow] = useState(Date.now());
  const requested = useRef<string>();
  const inFlight = useRef(false);
  const op = s?.operation;
  const pending = sending || (busy ? op?.action : undefined);
  const robot = {
    alias: info.alias,
    address: info.address,
    sshPort: info.port,
    thingsId: info.basicInfo?.thingsId ?? session?.robot.thingsId,
  };
  const target = `${robot.alias || robotId} · ${robot.address}:${robot.sshPort}`;
  const connected = ws === "Connected";
  const step = s?.waitingForReceipt ? "Waiting for device receipt" : op?.step;
  const transferError = op?.action === "preview" || op?.action === "download" ? op.error : undefined;
  const warning = error || (!s?.observingExternal && !s?.waitingForReceipt && (s?.error || transferError));
  const leaveRisk = Boolean(s?.modeId || busy || sending);
  const active =
    !pending &&
    !error &&
    Boolean((s?.phase === "Mapping" && !s.error && s.observedState === 1) || s?.observingExternal);
  useEffect(() => {
    const ticker = setInterval(() => {
      scene.tick(performance.now());
      setNow(Date.now());
    }, 150);
    return () => {
      clearInterval(ticker);
      scene.reset();
    };
  }, [scene]);
  useEffect(() => {
    scene.reset();
    setNotice("");
    show("");
    options(defaults);
  }, [stream, scene]);
  useEffect(() => {
    scene.live = active;
    if (!active) scene.reset(false);
  }, [scene, active]);
  useEffect(() => {
    if (!leaveRisk) return;
    function before(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    function guard(e: MouseEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest(
          ".solution-workspace-nav button,.cds--header__nav a,.solution-workspace-banner button",
        ) &&
        !window.confirm(`Leave mapping? ${leaveMessage}`)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", guard, true);
    };
  }, [leaveRisk]);
  useEffect(() => {
    if (!op?.finished || op.id !== requested.current || !s) return;
    requested.current = undefined;
    if (op.error) return;
    const url = base + "/runs/" + s.runId + "/files/";
    if (op.action === "preview") show(url + "png");
    if (op.action === "download") {
      const a = document.createElement("a");
      a.href = url + "zip";
      a.download = "";
      a.click();
      setNotice("Verified ZIP sent to browser. Confirm the saved file before the next run.");
    }
  }, [op, s, base]);
  async function execute(action: Action, snapshot: Status) {
    if (inFlight.current) return;
    inFlight.current = true;
    ask(undefined);
    hide(false);
    send(action);
    setNotice("");
    try {
      requested.current = await act(action, snapshot);
    } catch (err) {
      setNotice((err as Error).message);
      void refresh();
    } finally {
      inFlight.current = false;
      send(undefined);
    }
  }
  function choose(action: Action) {
    if (!s) return;
    if (action === "preview" || action === "download") void execute(action, s);
    else ask({ action, snapshot: s });
  }
  function disabled(a: Action) {
    return !!(error || checking || pending) || !s?.allowedActions.includes(a);
  }
  const phase = pending
    ? steps[pending]
    : s?.observingExternal
      ? "Mapping · View only"
      : s
        ? s.error
          ? "Check status"
          : titles[s.phase]
        : "Checking status";
  const q = confirm?.action;
  const risk = q === "start" && confirm && (confirm.snapshot.history || confirm.snapshot.phase === "Results");
  const details =
    q === "back"
      ? leaveMessage
      : q === "prepare" && confirm
        ? `Other tasks remain available during mapping. Confirm the robot is stationary and no other operator or task will interfere. Studio will stop VRS (currently ${confirm.snapshot.services.vrs}) and release old localization sessions over gRPC. ${confirm.snapshot.observedState === 4 ? "Picasso will restart to recover from state 4. " : ""}Services restart only if recovery is needed, which may take several minutes. ${confirm.snapshot.history ? "Previous results exist. Preserve them before starting." : ""}`
        : q === "start"
          ? `Verify the robot is ready. Studio will send StartMapping to Picasso. ${connected ? "" : "Monitoring is offline. Reconnect first if possible."} ${risk ? "Confirm you have saved the previous result or accept that it may be overwritten." : ""}`
          : q === "stop"
            ? "Confirm the robot is stationary. Ending mapping saves this run and cannot be undone. This does not stop robot motion."
            : `Original VRS: ${s?.services.original}. Current VRS: ${s?.services.vrs}. ${s?.services.original === "active" && s.services.vrs === "inactive" ? "Start VRS and verify its state." : "Keep VRS in its original state."} Other tasks remain available. Navigation is not resumed.${s?.history ? " Keep a copy of your results." : ""}`;
  function age(k: Layer) {
    const at = scene.ages[k];
    if (at === undefined) return "Waiting";
    const ms = performance.now() - at;
    if (ms > (k === "pose" || k === "cloud" ? 3000 : 10000))
      return k === "local" || k === "global" ? "Frozen" : "Stale";
    return (k === "markers" ? `${scene.markers?.length ?? 0} · ` : "") + (ms / 1000).toFixed(1) + " s";
  }
  const disabledReason = warning || "Check the session state and complete the previous step.";
  return (
    <div className="rm-page" data-testid="robot-mapping-page">
      <header className="rm-heading">
        <h1>Robot mapping</h1>
        <strong>{robot.alias}</strong>
        <span>
          {`${robot.address}:${robot.sshPort}`} {robot.thingsId && " · ThingId " + robot.thingsId}
        </span>
        <span className="rm-grow" />
        {s?.mock && <b className="rm-mock">Simulation</b>}
        <span className={s?.ssh && !error ? "rm-ok" : "rm-warn"}>
          SSH {s?.ssh && !error ? "connected" : "unconfirmed"}
        </span>
        <span title={session?.webSocketUrl} className={connected ? "rm-ok" : "rm-warn"}>
          WS {connected ? (session?.tunnel ? "10081 · SSH tunnel" : "10081 · Direct") : ws}
        </span>
        <BackToRobotsButton
          testId="robot-mapping-back"
          onBack={() => (s && leaveRisk ? ask({ action: "back", snapshot: s }) : onBack())}
        />
      </header>
      <div className="rm-layout">
        <MapBoard
          key={scene.generation}
          round={s?.observingExternal ? undefined : s?.round}
          scene={scene}
          options={opts}
          connected={connected}
          reconnect={reconnect}
          now={now}
        />
        <aside>
          <section>
            <h2>
              {s?.round && !s.observingExternal
                ? `Run ${String(s.round).padStart(2, "0")}`
                : "Mapping session"}
              <span className="rm-grow" />
              <code>
                {s?.observingExternal || (s?.phase === "Mapping" && !s.started)
                  ? "Unknown"
                  : elapsed(
                      s?.started
                        ? (s.stopped ?? (op?.action === "stop" && busy ? op.started : now)) - s.started
                        : 0,
                    )}
              </code>
            </h2>
            <div className="rm-state">
              <strong aria-live="polite" role="status">
                {phase}
              </strong>
              <span>VRS {s?.services.vrs === "inactive" ? "stopped" : (s?.services.vrs ?? "—")}</span>
            </div>
            {s?.observingExternal ? (
              <p>Mapping is in progress. Use the original session to end this run.</p>
            ) : (
              s?.recovered && <p>Recovered from device status</p>
            )}
            {s?.restoring && !pending && (
              <p>
                Service restoration is incomplete. Check status before retrying Exit &amp; restore services.
              </p>
            )}
            {pending && hidden && (
              <button className="rm-note" onClick={() => hide(false)}>
                View progress · {step}
              </button>
            )}
            {warning && (
              <div className="rm-alert" role="alert">
                {warning}
                <p>
                  Last state {s?.observedState ?? "unknown"} ·{" "}
                  {s?.observedAt ? new Date(s.observedAt).toLocaleTimeString() : "unavailable"}
                </p>
                <button
                  onClick={() =>
                    void navigator.clipboard.writeText(
                      JSON.stringify({
                        robotId,
                        phase,
                        operationId: op?.id,
                        action: op?.action,
                        step: op?.step,
                        observedAt: s?.observedAt,
                        services: s?.services,
                        state: s?.observedState,
                        error: warning,
                      }),
                    )
                  }
                >
                  Copy diagnostics
                </button>
              </div>
            )}
            {notice && <p role="status">{notice}</p>}
            {(["prepare", "start", "stop"] as const).map((a) => (
              <div
                key={a}
                tabIndex={disabled(a) ? 0 : undefined}
                title={disabled(a) ? disabledReason : undefined}
              >
                <Button
                  size="md"
                  kind={disabled(a) ? "secondary" : "primary"}
                  renderIcon={{ prepare: Tools, start: PlayFilled, stop: StopFilled }[a]}
                  disabled={disabled(a)}
                  onClick={() => choose(a)}
                >
                  {labels[a]}
                </Button>
              </div>
            ))}
            <div className="rm-bottom">
              <button
                disabled={!!pending || checking}
                onClick={() => {
                  setNotice("");
                  void refresh(true);
                }}
              >
                <Renew />
                {checking ? "Checking…" : "Check status"}
              </button>
              <button
                disabled={disabled("restore")}
                title={
                  disabled("restore")
                    ? "End the active run and resolve pending checks before restoring services."
                    : undefined
                }
                onClick={() => choose("restore")}
              >
                {labels.restore}
              </button>
            </div>
          </section>
          <section>
            <h2>Map result</h2>
            {s?.history && !s.runId && <p>Previous files detected. Preserve them before starting.</p>}
            {(["png", "zip"] as const).map((k) => {
              const file = s?.artifacts[k];
              const a = k === "png" ? "preview" : "download";
              return (
                <div
                  key={k}
                  className="rm-file"
                  tabIndex={disabled(a) ? 0 : undefined}
                  title={disabled(a) ? disabledReason : undefined}
                >
                  <div>
                    <strong>{k === "png" ? "PreviewMap.png" : "sketch.zip"}</strong>
                    <small>
                      {file?.state} {size(file?.bytes)}
                    </small>
                  </div>
                  <Button
                    size="sm"
                    kind="ghost"
                    disabled={disabled(a)}
                    onClick={() => choose(a)}
                    renderIcon={k === "png" ? Image : Download}
                  >
                    {labels[a]}
                  </Button>
                </div>
              );
            })}
            {s?.phase === "Results" && s.artifacts.zip.state !== "READY" && (
              <p className="rm-alert">Map package unavailable. Check storage and inspect again.</p>
            )}
          </section>
          <section>
            <h2>
              <Layers /> Map layers
            </h2>
            {layers.map((k) => (
              <div key={k}>
                <label>
                  <input
                    type="checkbox"
                    checked={opts[k]}
                    onChange={(e) => options({ ...opts, [k]: e.target.checked })}
                  />
                  {layerNames[k]}
                  <small>{age(k)}</small>
                </label>
                {k === "local" && (
                  <label className="rm-opacity">
                    Opacity{" "}
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={opts.opacity}
                      onChange={(e) => options({ ...opts, opacity: +e.target.value })}
                    />
                    {opts.opacity}%
                  </label>
                )}
              </div>
            ))}
            <label>
              <input
                type="checkbox"
                checked={opts.trail}
                onChange={(e) => options({ ...opts, trail: e.target.checked })}
              />
              Mapping trail
            </label>
            <label>
              Laser source
              <select
                value={filtered ? "filtered" : "default"}
                onChange={(e) => setFiltered(e.target.value === "filtered")}
              >
                <option value="default">Preprocessed</option>
                <option value="filtered">Filtered</option>
              </select>
            </label>
            {active && !scene.markers?.length && (
              <p>Check visible markers and perception if no marker poses arrive.</p>
            )}
          </section>
        </aside>
      </div>
      {confirm && q && (
        <Modal
          open
          size="sm"
          modalLabel={target}
          modalHeading={q === "back" ? "Leave mapping?" : risk ? "Start another run?" : labels[q]}
          primaryButtonText={q === "back" ? "Leave page" : risk ? "Accept & start" : labels[q]}
          secondaryButtonText="Cancel"
          danger={!!risk || q === "stop"}
          onRequestClose={() => ask(undefined)}
          onRequestSubmit={() => (q === "back" ? onBack() : void execute(q, confirm.snapshot))}
        >
          <p>{details}</p>
        </Modal>
      )}
      {pending && !hidden && (
        <Modal
          open
          passiveModal
          size="sm"
          modalLabel={target}
          modalHeading={steps[pending]}
          onRequestClose={() => hide(true)}
        >
          <div className="rm-wait" role="status">
            <progress max={op?.total} value={op?.total ? op.bytes : undefined} />
            <p>
              {busy ? step : "Submitting request"} · {elapsed(busy && op ? now - op.started : 0)}
            </p>
            {busy && op?.total && (
              <p>
                {size(op.bytes)} / {size(op.total)} · {Math.floor((100 * (op.bytes ?? 0)) / op.total)}%
              </p>
            )}
            <p>Wait for confirmation. Hiding this dialog keeps the operation running.</p>
            <Button size="sm" onClick={() => hide(true)}>
              Hide progress
            </Button>
          </div>
        </Modal>
      )}
      {preview && s && <Preview url={preview} state={s} close={() => show("")} />}
    </div>
  );
}
