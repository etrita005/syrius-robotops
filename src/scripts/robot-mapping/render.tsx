import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import {
  Activity,
  Add,
  ArrowLeft,
  Asleep,
  Camera,
  Checkmark,
  CheckmarkFilled,
  ChevronDown,
  Close,
  ConnectionSignal,
  Copy,
  Download,
  ErrorFilled,
  FitToScreen,
  Grid,
  Image,
  InformationFilled,
  Layers,
  List,
  LocationCurrent,
  Map as MapIcon,
  PlayFilled,
  Power,
  RecentlyViewed,
  Renew,
  Restart,
  RotateClockwise,
  Ruler,
  Search,
  SettingsAdjust,
  StopFilled,
  Subtract,
  Switcher,
  Time,
  Tools,
  View,
  WarningAltFilled,
  ZoomFit,
} from "@carbon/icons-react";
import { Floor } from "./floor.js";

const scenes = [
  "grid",
  "list",
  "prepare",
  "preparing",
  "ready",
  "starting",
  "mapping",
  "measure",
  "disconnected",
  "confirm_end",
  "saving",
  "unconfirmed",
  "result",
  "preview",
  "download",
  "partial",
  "exception",
  "restore",
  "compact",
  "prepare_failed",
  "loading_preview",
  "next_run",
  "restoring",
  "background",
  "marker",
  "idle",
  "observing",
  "target_changed",
] as const;
type Scene = (typeof scenes)[number];
const robots = ["AGV-02", "AGV-03", "AGV-04", "AGV-05", "AGV-06", "AGV-07", "AGV-08", "AGV-09"];

function Fleet({ grid }: { grid: boolean }) {
  const actions = (i: number) => (
    <div className="row actions">
      <Power />
      <Restart />
      <Activity />
      <View />
      <span className={i ? "" : "target"}>
        <MapIcon size={18} />
        {!i && <span className="tooltip">Open robot mapping</span>}
      </span>
      {!grid && (
        <>
          <span>Details</span>
          <span className="red">Delete</span>
        </>
      )}
    </div>
  );
  return (
    <>
      <div className="row fleet">
        <h1>Robots</h1>
        <span className="space" />
        <button className="outline">Download Template</button>
        <button>Import CSV</button>
        <button className="outline">Export CSV</button>
      </div>
      <div className="row fleet">
        <div className="search row">
          <Search />
          Search by alias, address, model or SN
        </div>
        <button className="primary">Add Robot</button>
        <span className="space" />
        <span>Sort</span>
        <button className={grid ? "primary" : "plain"}>
          <Grid />
        </button>
        <button className={grid ? "plain" : "primary"}>
          <List />
        </button>
      </div>
      <div className={grid ? "cards" : "table"}>
        {!grid && (
          <div className="record headings">
            {["", "Alias", "Address", "Model", "Robot SN", "ThingId", "Movebase", "Actions"].map((h) => (
              <b key={h}>{h}</b>
            ))}
          </div>
        )}
        {robots.map((robot, i) => {
          const ip = i ? `192.168.1.10${i + 2}:22` : "192.168.1.102:10053";
          const sn = `SY2005840${i + 2}`;
          return grid ? (
            <section className="card" key={robot}>
              <div className="row">
                <i className="box" />
                <span className="space" />
                <i className="dot" />
              </div>
              <div className="robot">Robot</div>
              <b>{robot}</b>
              <span>{ip} | Alpha2</span>
              <span>SN: {sn}</span>
              <span>Movebase: 2.4.0</span>
              {actions(i)}
            </section>
          ) : (
            <div className="record" key={robot}>
              <i className="box" />
              <b className="row">
                <i className="dot" />
                {robot}
              </b>
              <span>{ip}</span>
              <span>Alpha2</span>
              <span>{sn}</span>
              <span>M00000000000{i + 2}</span>
              <span>2.4.0</span>
              {actions(i)}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Stage({ scene, empty, live }: { scene: Scene; empty: boolean; live: boolean }) {
  const measure = scene === "measure";
  const offline = scene === "disconnected";
  return (
    <div className="stage">
      <div className="row bar">
        <span>
          <FitToScreen size={18} />
          Fit
        </span>
        <span>
          <LocationCurrent size={18} />
          Robot
        </span>
        <span>Follow</span>
        <i />
        <Add size={20} />
        <Subtract size={20} />
        <RotateClockwise size={19} />
        <ZoomFit size={19} />
        <i />
        <span className={measure ? "highlight" : ""}>
          <Ruler size={18} />
          Measure
        </span>
        <span className="space" />
        <Camera size={19} />
      </div>
      <div className="board">
        {empty ? (
          <div className="empty">
            <MapIcon size={52} />
            <h2>Waiting for a new map</h2>
            <span>Live layers will appear after mapping starts.</span>
          </div>
        ) : (
          <Floor mode={measure ? "measure" : live && !offline ? "live" : "frozen"} />
        )}
        {!empty && (
          <div className="row live">
            <i className={live && !offline ? "dot" : "dot amber"} />
            {live && !offline ? "LIVE" : "FROZEN"}
            <em>/</em> {live ? "14:26:08" : "14:28:43"}
          </div>
        )}
        {measure && (
          <div className="row distance">
            <Ruler />
            6.00 m<em>ΔX</em> +4.80 m<em>ΔY</em> +3.60 m<span>Clear</span>
          </div>
        )}
        {offline && (
          <div className="row offline">
            <WarningAltFilled size={20} />
            Monitor disconnected. Last map shown.<b>Reconnect</b>
          </div>
        )}
        {scene === "marker" && (
          <div className="marker">
            <b className="row">
              Marker pose
              <span className="space" />
              <Close />
            </b>
            <p>World position (m)</p>
            <code>10.04, 7.48, 1.92</code>
            <p>Quaternion (x, y, z, w)</p>
            <code>0.00, 0.00, 0.00, 1.00</code>
          </div>
        )}
      </div>
      <div className="row readout">
        <LocationCurrent size={18} /> <b>Robot pose</b>
        <span>X</span>
        {live && !offline ? "12.52 m" : "—"}
        <span>Y</span>
        {live && !offline ? "3.80 m" : "—"}
        <span>θ</span>
        {live && !offline ? "32.0°" : "—"}
        <span className="space" />
        {measure ? "Follow paused" : live && !offline ? "Laser / pose   18 ms" : "No live pose"}
      </div>
    </div>
  );
}

function LayerPanel({ visible, measure }: { visible: boolean; measure: boolean }) {
  return (
    <section className="layers">
      <h3 className="row">
        <Layers size={19} />
        Map layers
        <span className="space" />
        <SettingsAdjust size={18} />
      </h3>
      {["Global map", "Local map", "Robot pose", "Laser cloud", "Marker poses", "Mapping trail"].map(
        (label, i) => (
          <React.Fragment key={label}>
            <div className="row layer">
              <i className={i === 5 && !measure ? "box" : "box checked"}>
                {(i !== 5 || measure) && <Checkmark />}
              </i>
              <i className={`swatch s${i}`} />
              {label}
              <span className="space" />
              <small>
                {!visible
                  ? "—"
                  : ["3.2 s", "0.6 s", "0.1 s", "0.1 s", "6  ·  0.8 s", measure ? "3.2 s" : "Off"][i]}
              </small>
            </div>
            {i === 1 && (
              <div className="row opacity">
                Opacity
                <i />
                <small>45%</small>
              </div>
            )}
          </React.Fragment>
        ),
      )}
    </section>
  );
}

const phaseLabels: Partial<Record<Scene, string>> = {
  idle: "Not prepared",
  observing: "Mapping · View only",
  prepare: "Not prepared",
  preparing: "Preparing",
  prepare_failed: "Preparation failed",
  ready: "Ready to start",
  starting: "Starting",
  saving: "Saving map",
  background: "Saving map",
  restoring: "Restoring VRS",
  unconfirmed: "Save unconfirmed",
  exception: "Check status",
  partial: "Partial result",
};

const incidents: Partial<Record<Scene, [string, string]>> = {
  partial: ["Map package missing", "PreviewMap.png is valid. Check storage and the packaging log."],
  prepare_failed: [
    "Perception unavailable",
    "VRS stopped. No new perception process was ready after 45 seconds.",
  ],
  exception: [
    "Picasso exception",
    "State 4. Confirm the robot is idle, then select Prepare mapping to recover Picasso.",
  ],
  unconfirmed: [
    "No reply after 15 min",
    "Saving may still be in progress. Check status before taking further action.",
  ],
};

function Mapping({ scene }: { scene: Scene }) {
  if (scene === "target_changed")
    return (
      <div className="row title">
        <h1>Robot mapping</h1>
        <span role="alert">Robot changed or removed. Reopen mapping from the robot list.</span>
        <span className="space" />
        <button className="back-to-robots">
          Back to Robots <ArrowLeft size={16} />
        </button>
      </div>
    );
  const idle = scene === "idle";
  const observing = scene === "observing";
  const empty = ["idle", "prepare", "preparing", "ready", "starting", "prepare_failed", "exception"].includes(
    scene,
  );
  const live = [
    "observing",
    "mapping",
    "measure",
    "disconnected",
    "confirm_end",
    "compact",
    "marker",
  ].includes(scene);
  const ready = scene === "ready";
  const offline = scene === "disconnected";
  const partial = scene === "partial";
  const preparationError = scene === "prepare_failed";
  const failed = scene === "exception" || preparationError;
  const pending = scene === "unconfirmed";
  const results = [
    "result",
    "preview",
    "download",
    "restore",
    "partial",
    "loading_preview",
    "next_run",
    "restoring",
  ].includes(scene);
  const busy = scene in waiting || scene === "background";
  const alert = incidents[scene];
  const phase = phaseLabels[scene] ?? (live ? "Mapping" : "Map saved");
  return (
    <>
      <div className="row title">
        <h1>Robot mapping</h1>
        <span className="name">AGV-02</span>
        <span className="endpoint">192.168.1.102:10053 · ThingId M000000000002</span>
        <span className="space" />
        <span className="row link">
          <i className="dot" />
          SSH connected
        </span>
        <span className={`row link ${offline ? "red" : ""}`}>
          <ConnectionSignal size={17} />
          {offline ? "WS offline" : "WS 10081 · SSH tunnel"}
        </span>
        <button className="back-to-robots">
          Back to Robots <ArrowLeft size={16} />
        </button>
      </div>
      <div className="work">
        <Stage scene={scene} empty={empty} live={live} />
        <div className="rail">
          <section className="session">
            <div className="row">
              <b>{empty || observing ? "Mapping session" : "Run 02"}</b>
              <span className="space" />
              <Time />
              {observing ? "Unknown" : empty ? "00:00:00" : live ? "00:18:42" : "00:21:17"}
            </div>
            <h2 className="row">
              <i
                className={`dot ${failed ? "failure" : alert ? "amber" : busy || (empty && !ready) ? "grey" : ""}`}
              />
              {phase}
            </h2>
            {observing && <p>Mapping is in progress. Use the original session to end this run.</p>}
            {scene === "background" && (
              <div className="row job">
                <i className="spinner" />
                00:04:26
                <span className="space" />
                <span className="blue">Show progress</span>
              </div>
            )}
            <div className="buttons">
              <button disabled={!idle && scene !== "prepare" && scene !== "exception"} className="primary">
                Prepare mapping
                <Tools />
              </button>
              <button
                disabled={busy || (!ready && !(results && !partial))}
                className={ready ? "primary" : "outline"}
              >
                Start mapping
                <PlayFilled />
              </button>
              <button className="primary wide" disabled={!live || observing}>
                End mapping
                <StopFilled />
              </button>
            </div>
            <div className="row service">
              VRS {idle || scene === "prepare" ? "active" : "stopped"}
              {(idle || observing) && <span className="blue">Check status</span>}
              <span className="space" />
              <span
                className={
                  busy || live || idle || pending || scene === "exception" || scene === "prepare"
                    ? "muted"
                    : "blue"
                }
              >
                Exit &amp; restore services
              </span>
            </div>
          </section>
          <section className="result">
            <h3 className="row">
              {preparationError ? "Device check" : "Map result"}
              <span className="space" />
              <small>{partial ? "PNG only" : results ? "PNG + ZIP" : failed ? "Failed" : "Pending"}</small>
            </h3>
            {idle && <p>Previous files detected. Preserve them before starting.</p>}
            {alert && (
              <div className={`alert ${failed ? "error" : ""}`}>
                <b className="row">
                  {failed ? <ErrorFilled /> : <WarningAltFilled />}
                  {alert[0]}
                </b>
                <p>{alert[1]}</p>
                <div className="row blue">
                  <Renew />
                  {partial ? "Recheck files" : "Check status"}
                  <span className="space" />
                  <Copy />
                  Copy diagnostics
                </div>
              </div>
            )}
            {results && !partial && (
              <div className="row verified">
                <CheckmarkFilled />
                sketch.zip
                <span className="space" />
                48.0 MB
              </div>
            )}
            <div className="buttons">
              <button disabled={!results || busy} className="outline">
                Preview PNG
                <Image />
              </button>
              <button disabled={!results || partial || busy} className="primary">
                Download map
                <Download />
              </button>
            </div>
          </section>
          <LayerPanel visible={live && !offline} measure={scene === "measure"} />
        </div>
      </div>
      <Dialog scene={scene} />
    </>
  );
}

const confirmations = {
  prepare: [
    "Prepare AGV-02 for mapping?",
    "Prepare mapping",
    "Stop VRS and release old localization sessions over gRPC. Services restart only if recovery is needed, which may take several minutes.",
    "I verified the robot is stationary and no work will interfere.",
  ],
  confirm_end: [
    "End mapping and save?",
    "End mapping",
    "Run 02 will close. Studio will wait up to 15 minutes for a reply. You cannot add more scans to this run.",
    "I verified that AGV-02 is stationary.",
  ],
  restore: [
    "Exit and restore services?",
    "Exit & restore services",
    "Studio will restart VRS and verify its status. Other tasks remain available. Navigation is not resumed.",
    "I verified that AGV-02 is idle and ready for service.",
  ],
  next_run: [
    "Start a new run?",
    "Start mapping",
    "Saving the next run will replace the PNG and ZIP on AGV-02. Download the current package before continuing.",
    "I saved the map package for Run 02.",
  ],
};
const waiting = {
  preparing: [
    "Preparing mapping devices",
    "00:00:06",
    "Tool package verified",
    "VRS stopped",
    "Releasing the previous DaVinci session over gRPC",
  ],
  starting: [
    "Starting mapping",
    "00:00:14",
    "Previous result checked",
    "StartMapping sent",
    "Waiting for Picasso to confirm mapping",
  ],
  saving: [
    "Saving the map",
    "00:04:26",
    "End request sent",
    "Waiting for Picasso to finish",
    "Verify the new PNG and ZIP",
  ],
  download: [
    "Downloading map",
    "00:00:12",
    "sketch.zip   ·   Run 02",
    "Transferring to this workstation",
    "Verify SHA-256 and save a copy",
  ],
  loading_preview: [
    "Loading preview",
    "00:00:03",
    "Run 02 file identified",
    "Reading PreviewMap.png",
    "Check dimensions and open preview",
  ],
  restoring: [
    "Restoring services",
    "00:00:08",
    "Original service state confirmed",
    "Starting VRS",
    "Verify service status",
  ],
};

function Dialog({ scene }: { scene: Scene }) {
  if (scene === "preview")
    return (
      <div className="backdrop">
        <section className="viewer">
          <div className="row">
            <h2>PreviewMap.png</h2>
            <span className="space" />
            <Close size={22} />
          </div>
          <div className="row">
            AGV-02 / Run 02 / Saved 14:33:09 / 1920 × 1200 px
            <span className="space" />
            <Subtract />
            50%
            <Add />
            <FitToScreen />
            Fit
            <i />
            1:1
          </div>
          <Floor mode="png" />
          <div className="row">
            <CheckmarkFilled />
            Map package available
            <span className="space" />
            <button className="primary">
              Download map <Download />
            </button>
          </div>
        </section>
      </div>
    );
  if (scene in confirmations) {
    const [heading, action, body, confirm] = confirmations[scene as keyof typeof confirmations];
    return (
      <div className="backdrop">
        <section className="dialog">
          <div className="row">
            AGV-02 / 192.168.1.102:10053
            <span className="space" />
            <Close size={20} />
          </div>
          <h2>{heading}</h2>
          <p>{body}</p>
          <div className="notice">
            <InformationFilled size={18} />
            {scene === "prepare"
              ? "Other tasks remain available. Avoid conflicting operations."
              : scene === "next_run"
                ? "Run 02   ·   sketch.zip   ·   48.0 MB"
                : scene === "restore"
                  ? "VRS   ·   Stopped → Active"
                  : "VRS will stay stopped until you exit mapping mode."}
          </div>
          <div className="row confirm">
            <i className="box checked">
              <Checkmark />
            </i>
            {confirm}
          </div>
          <footer>
            <button>Cancel</button>
            <button className="primary">{action}</button>
          </footer>
        </section>
      </div>
    );
  }
  if (!(scene in waiting)) return null;
  const [heading, time, ...steps] = waiting[scene as keyof typeof waiting];
  const transfer = scene === "download";
  const running = scene === "preparing" || scene === "starting" ? 2 : 1;
  return (
    <div className="backdrop">
      <section className="dialog wait">
        <div className="row">
          AGV-02 / {running === 1 && scene !== "restoring" ? "Run 02" : "Mapping session"}
          <span className="space" />
          <Time />
          {time}
        </div>
        <h2>{heading}</h2>
        <div className={transfer ? "track known" : "track"}>
          <i />
        </div>
        {transfer && (
          <div className="row progress">
            30.72 MB of 48.00 MB
            <span className="space" />
            64%
          </div>
        )}
        {steps.map((step, i) => (
          <div key={step} className={`row step ${i > running ? "muted" : ""}`}>
            {i < running ? (
              <CheckmarkFilled size={18} />
            ) : (
              <i className={i === running ? "spinner" : "pending"} />
            )}
            {step}
          </div>
        ))}
        <p>
          {scene === "saving" ? "Picasso may take up to 15 minutes to reply. " : ""}You can hide this window.
          The operation will continue.
        </p>
        <footer>
          <button>Hide progress</button>
        </footer>
      </section>
    </div>
  );
}

function Screen({ scene }: { scene: Scene }) {
  const robotsPage = scene === "grid" || scene === "list";
  return (
    <>
      <header className="row">
        <span>
          RobotOps <b>Studio</b>
        </span>
        <em />
        <span className="active">Solutions</span>
        <span>Artifacts</span>
        <span>System Logs</span>
        <span className="space" />
        <RecentlyViewed size={18} />
        Recent solutions
        <ChevronDown />
        <Asleep size={20} />
      </header>
      <div className="row banner">
        <b>Active Solution:</b> Shanghai DC · Hall A <Switcher size={18} />
        <span className="space" />
        <span className="blue">Close</span>
      </div>
      <div className="shell">
        <nav>
          <div>Robots</div>
          <div>Tasks</div>
        </nav>
        <main>
          <div className="row crumbs">
            Solutions <em>/</em> Shanghai DC · Hall A <em>/</em>
            {robotsPage ? (
              <span>Robots</span>
            ) : (
              <>
                Robots <em>/</em>
                <span>Robot mapping</span>
              </>
            )}
          </div>
          {robotsPage ? <Fleet grid={scene === "grid"} /> : <Mapping scene={scene} />}
        </main>
      </div>
    </>
  );
}

const output = fileURLToPath(
  new URL("../../../documents/ui-ux/solution-management/robots/robot-mapping/", import.meta.url),
);
await mkdir(output, { recursive: true });
let css = await readFile(new URL("screen.css", import.meta.url), "utf8");
for (const [family, weight, style] of [
  ["Sans", 400, "Regular"],
  ["Sans", 600, "SemiBold"],
  ["Mono", 400, "Regular"],
] as const) {
  const url = `../../node_modules/@ibm/plex-${family.toLowerCase()}/fonts/complete/woff2/IBMPlex${family}-${style}.woff2`;
  const bytes = await readFile(new URL(url, import.meta.url));
  css += `@font-face{font-family:Plex${family};font-weight:${weight};src:url(data:font/woff2;base64,${bytes.toString("base64")})}`;
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true });
  const errors: string[] = [];
  for (const [index, scene] of scenes.entries()) {
    const compact = scene === "compact";
    await page.setViewportSize(compact ? { width: 720, height: 1024 } : { width: 1600, height: 1000 });
    await page.setContent(`<!doctype html><html lang="en"><meta charset="UTF-8"><style>${css}</style>
      <body>${renderToStaticMarkup(<Screen scene={scene} />)}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() =>
      Array.from(document.querySelectorAll("body,main,.rail,.row,button,section"))
        .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        .map((el) => [el.className, el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]),
    );
    if (overflow.length) errors.push(`${scene} overflow ${JSON.stringify(overflow)}`);
    const name = `${String(index + 1).padStart(2, "0")}_${scene}.png`;
    await page.screenshot({ path: join(output, name) });
    process.stdout.write(`Saved robot-mapping/${name}\n`);
  }
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
