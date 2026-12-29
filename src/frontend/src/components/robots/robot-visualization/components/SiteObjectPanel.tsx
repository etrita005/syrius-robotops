import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Close, Add, Locked, User, View, Edit, TrashCan } from "@carbon/icons-react";
import {
  objectsApi,
  type ObjectDraft,
  type SiteKind,
  type ObjectPreview,
  type SiteObject,
} from "../../../../api/navigationApi.js";
import { ApiError } from "../../../../api/client.js";
import type { NavigationPanelModel } from "../hooks/useNavigationControl";
import { latestDataStore } from "../state/latestDataStore";
import type { RobotShapeData } from "../types/dds";

const kinds: Record<SiteKind, string> = {
  carrier: "Carrier",
  charger: "Charger",
  gate: "Gate",
  elevator: "Elevator",
  other: "Other",
};
const typeOptions = Object.entries(kinds).map(([value, name]) => (
  <option key={value} value={value}>
    {name}
  </option>
));
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Object service unavailable");
const normalized = (s: string) => s.trim().normalize("NFKC").toUpperCase();
function sourceLabel(item: SiteObject) {
  return item.source === "builtin" ? "Built-in" : "Custom";
}

function Preview({ data, readOnly = false }: { data: ObjectPreview; readOnly?: boolean }) {
  const layers = [data.footprint.geometry, data.perception.geometry];
  const geometry = layers.flatMap((layer) => layer?.paths.flat() ?? []);
  const install = data.installPoint.geometry?.paths[0]?.[0];
  const coords = install ? [...geometry, install] : geometry;
  if (!coords.length)
    return (
      <div className="object-placeholder">
        {readOnly ? "No geometry provided." : "Enter WKT to preview the object."}
      </div>
    );
  const bounds = (i: number) => {
    const axis = (geometry.length ? geometry : coords).map((p) => p[i]);
    return [Math.min(...axis), Math.max(...axis)];
  };
  const [l, r] = bounds(0),
    [b, t] = bounds(1);
  const left = Math.min(0, l, install?.[0] ?? 0),
    right = Math.max(0, r, install?.[0] ?? 0),
    bottom = Math.min(0, b, install?.[1] ?? 0),
    top = Math.max(0, t, install?.[1] ?? 0);
  const scale = Math.min(310 / Math.max(right - left, 0.01), 245 / Math.max(top - bottom, 0.01));
  const x = (v: number) => 180 + (v - (left + right) / 2) * scale;
  const y = (v: number) => 147 - (v - (bottom + top) / 2) * scale;
  return (
    <div className="geometry">
      <svg viewBox="0 0 360 300" role="img" aria-label="Local coordinates in meters">
        <defs>
          <pattern id="object-grid" x={x(0)} y={y(0)} width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke="currentColor" opacity=".15" />
          </pattern>
        </defs>
        <rect width="360" height="300" fill="url(#object-grid)" />
        <path d={`M0 ${y(0)}H360 M${x(0)} 0V300`} stroke="currentColor" opacity=".45" />
        {layers.map((layer, i) =>
          layer?.paths.map((path, j) => {
            const color = i ? "#009d9a" : "#4589ff";
            const points = path.map(([a, b]) => x(a) + "," + y(b)).join(" ");
            return path.length === 1 ? (
              <circle key={i + "-" + j} cx={x(path[0][0])} cy={y(path[0][1])} r="4" fill={color} />
            ) : (
              <polyline
                key={i + "-" + j}
                data-layer={i ? "perception" : "footprint"}
                points={points}
                fill={layer.type.endsWith("POLYGON") ? color : "none"}
                fillOpacity={i ? 0.55 : 0.16}
                stroke={color}
                strokeWidth="2"
              />
            );
          }),
        )}
        <circle cx={x(0)} cy={y(0)} r="3" fill="currentColor" />
        {install && (
          <circle
            data-layer="install-point"
            cx={x(install[0])}
            cy={y(install[1])}
            r="6"
            stroke="#a56eff"
            strokeWidth="3"
            fill="none"
          >
            <title>Install point ({install.join(", ")}) m</title>
          </circle>
        )}
        <g fill="currentColor" fontSize="12">
          <text x="340" y={y(0) - 5}>
            +X
          </text>
          <text x={x(0) + 5} y="14">
            +Y
          </text>
        </g>
      </svg>
      <div className="geometry-legend">
        <span>Footprint</span>
        <span>Perception</span>
        {install && <span>Install point</span>}
      </div>
      {!!geometry.length && (
        <small>
          Width {(r - l).toFixed(2)} m · Height {(t - b).toFixed(2)} m
        </small>
      )}
    </div>
  );
}

const blankPreview: ObjectPreview = { footprint: {}, perception: {}, installPoint: {} };
const trailerTemplate = JSON.stringify(
  {
    model: "1dof_uncontraint_trailer",
    pivotal_point: "",
    rear_wheel_center: "",
  },
  null,
  2,
);
const kinematicsHints: Record<string, string> = {
  INVALID_KINEMATICS_JSON: "Enter valid JSON.",
  KINEMATICS_OBJECT_REQUIRED:
    "Enter only the inner JSON object. Omit type, name, install_point and the kinematics wrapper.",
  INVALID_TRAILER_KINEMATICS:
    "Use model 1dof_uncontraint_trailer and two POINT values. Pivotal X must exceed rear wheel X.",
};

function draftFrom(item?: SiteObject): ObjectDraft {
  return {
    name: item?.name ?? "",
    kind: item?.kind ?? "",
    carrierType: item?.carrierType ?? "",
    installPointWkt: item?.installPointWkt ?? "",
    perceptionWkt: item?.perceptionWkt ?? "",
    footprintWkt: item?.footprintWkt ?? "",
    kinematicsText: item?.kinematicsText ?? "",
  };
}

function ObjectDetails({ item }: { item: SiteObject }) {
  const fields = [
    ["Perception · WKT", item.perceptionWkt],
    ["Footprint · WKT", item.footprintWkt],
    ...(item.kind === "carrier" && item.id !== "builtin:empty"
      ? [
          ["Type name", item.carrierType],
          ["Install point · WKT", item.installPointWkt],
        ]
      : []),
    ["Kinematics · JSON", item.kinematicsText],
  ];
  return (
    <dl className="object-fields object-details">
      {fields.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value.trim() ? <pre>{value}</pre> : <small>Not provided</small>}</dd>
        </div>
      ))}
    </dl>
  );
}

function ObjectDialog({
  model,
  item,
  editing,
  close,
}: {
  model: NavigationPanelModel;
  item?: SiteObject;
  editing: boolean;
  close: (id?: string) => void;
}) {
  const readOnly = !!item && !editing;
  const inUse = editing && item && model.status?.usedObjectIds?.includes(item.id);
  const title = readOnly ? "Object details" : editing ? "Edit object" : "Add object";
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, set] = useState(() => draftFrom(item));
  const [preview, setPreview] = useState<ObjectPreview>(blankPreview);
  const [pending, setPending] = useState(!!item);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const { name, kind, carrierType, installPointWkt, perceptionWkt, footprintWkt, kinematicsText } = draft;
  const carrier = kind === "carrier";
  const trailer = carrier && carrierType === "trailer";
  const duplicate = model.objects.some((o) => o.id !== item?.id && normalized(name) === normalized(o.name));
  const kinematicsError = preview.kinematicsError && kinematicsHints[preview.kinematicsError];
  function change(fields: Partial<ObjectDraft>) {
    if (Object.entries(fields).every(([key, value]) => draft[key as keyof ObjectDraft] === value)) return;
    setError("");
    setPending(true);
    set({ ...draft, ...fields });
  }
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const request = new AbortController();
    if (!perceptionWkt && !footprintWkt && !installPointWkt && !kinematicsText) {
      setPreview(blankPreview);
      setPending(false);
      return;
    }
    const timer = setTimeout(() => {
      void objectsApi
        .preview({ kind, carrierType, installPointWkt, perceptionWkt, footprintWkt, kinematicsText }, request.signal)
        .then(
          (data) => {
            if (!request.signal.aborted) {
              setPreview(data);
              setPending(false);
            }
          },
          (e) => {
            if (!request.signal.aborted) {
              setError(errorText(e));
              setPending(true);
            }
          },
        );
    }, 90);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [kind, carrierType, installPointWkt, perceptionWkt, footprintWkt, kinematicsText]);
  const invalid =
    inUse ||
    !name.trim() ||
    !kind ||
    duplicate ||
    pending ||
    preview.kinematicsError ||
    preview.perception.error ||
    preview.footprint.error ||
    (carrier && (!carrierType || !installPointWkt.trim() || !footprintWkt.trim() || preview.installPoint.error));
  async function save() {
    if (readOnly || invalid || saving) return;
    setSaving(true);
    try {
      const saved = item ? await objectsApi.update(item, draft) : await objectsApi.create(draft);
      await model.control.objectSaved(saved.id);
      close(saved.id);
    } catch (e) {
      if (e instanceof ApiError && e.code === "OBJECT_IN_USE") {
        setError("A task or carrier write is using this object. Try again when it finishes.");
      } else if (e instanceof ApiError && (e.code === "OBJECT_CHANGED" || e.code === "OBJECT_NOT_FOUND")) {
        setError("This object changed or was deleted. Close the dialog and reopen the latest version.");
        void model.control.loadObjects();
      } else setError(errorText(e));
      setSaving(false);
    }
  }
  function field(key: "perceptionWkt" | "footprintWkt", label: string) {
    const layer = key === "perceptionWkt" ? "perception" : "footprint";
    const problem = preview[layer].error;
    const required = carrier && layer === "footprint";
    return (
      <label>
        {label} · WKT {required ? "*" : "(optional)"}
        <textarea
          required={required}
          rows={layer === "perception" ? 5 : 3}
          value={draft[key]}
          aria-invalid={!!problem}
          aria-label={label}
          spellCheck={false}
          onChange={(e) => {
            setPreview({ ...preview, [layer]: {} });
            change({ [key]: e.target.value });
          }}
        />
        {problem && <span role="alert">{problem}</span>}
      </label>
    );
  }
  return (
    <dialog
      className="object-dialog"
      ref={dialog}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <header className="nav-line">
        <h2>{title}</h2>
        <button type="button" disabled={saving} aria-label="Close" onClick={() => close()}>
          <Close size={22} />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="object-body">
          {readOnly && item ? (
            <>
              <div className="object-summary">
                <h3>{item.name}</h3>
                <span>
                  {kinds[item.kind]} · {sourceLabel(item)}
                </span>
              </div>
              <ObjectDetails item={item} />
            </>
          ) : (
            <>
              <label>
                Name *
                <input
                  required
                  maxLength={100}
                  autoFocus
                  aria-label="Name"
                  value={name}
                  onChange={(e) => set({ ...draft, name: e.target.value })}
                  aria-invalid={duplicate}
                />
                {duplicate ? (
                  <span role="alert">Name already in use.</span>
                ) : (
                  <small>Unique across all solutions.</small>
                )}
              </label>
              <label>
                Type *
                <select
                  aria-label="Type"
                  required
                  value={kind}
                  onChange={(e) =>
                    change({ kind: e.target.value as SiteKind | "", carrierType: "", installPointWkt: "" })
                  }
                >
                  <option value="">Choose type</option>
                  {typeOptions}
                </select>
              </label>
              {carrier && (
                <>
                  <label>
                    Type name *
                    <select
                      required
                      aria-label="Type name"
                      value={carrierType}
                      onChange={(e) => change({ carrierType: e.target.value })}
                    >
                      <option value="">Choose carrier type</option>
                      <option value="cart">cart · Four-leg cart</option>
                      <option value="cubic">cubic · Fixed platform</option>
                      <option value="trailer">trailer · Trailer</option>
                    </select>
                  </label>
                  <label>
                    Install point · WKT *
                    <input
                      required
                      aria-label="Install point"
                      placeholder="POINT (x y)"
                      value={installPointWkt}
                      spellCheck={false}
                      aria-invalid={!!preview.installPoint.error}
                      onChange={(e) => {
                        setPreview({ ...preview, installPoint: {} });
                        change({ installPointWkt: e.target.value });
                      }}
                    />
                    {preview.installPoint.error && <span role="alert">{preview.installPoint.error}</span>}
                  </label>
                </>
              )}
              <div className="object-fields">
                {field("perceptionWkt", "Perception")}
                {field("footprintWkt", "Footprint")}
                <div className="nav-line">
                  <label htmlFor="kinematics">Kinematics · JSON (optional)</label>
                  {trailer && (
                    <button
                      type="button"
                      disabled={!!kinematicsText.trim()}
                      onClick={() => change({ kinematicsText: trailerTemplate })}
                    >
                      Insert template
                    </button>
                  )}
                </div>
                <textarea
                  id="kinematics"
                  aria-label="Kinematics"
                  rows={trailer ? 5 : 3}
                  aria-invalid={!!kinematicsError}
                  spellCheck={false}
                  value={kinematicsText}
                  onChange={(e) => change({ kinematicsText: e.target.value })}
                />
                {kinematicsError && <span role="alert">{kinematicsError}</span>}
                <small>
                  {trailer
                    ? "Enter only the inner JSON object. A trailer needs kinematics before it can be applied."
                    : "Enter a JSON object for reference. Only trailers use kinematics on the robot."}
                </small>
              </div>
            </>
          )}
          <div className="object-preview">
            {readOnly ? "Preview" : "Live preview"} · Local coordinates (m)
            {readOnly && pending ? (
              <div className="object-placeholder">{error ? "Preview unavailable." : "Loading preview…"}</div>
            ) : (
              <Preview data={preview} readOnly={readOnly} />
            )}
          </div>
          {!readOnly && (
            <small className="object-note">
              {item?.references
                ? `Changes apply to ${item.references} linked ${item.references === 1 ? "point" : "points"} on future tasks.`
                : "Saving updates the shared library only."}
            </small>
          )}
          {inUse && (
            <div className="object-note" role="alert">
              This object is in use. Wait for the task or write to finish.
            </div>
          )}
          {error && (
            <div className="object-note" role="alert">
              {error}
            </div>
          )}
        </div>
        <footer>
          {model.control.canStop && (
            <button type="button" className="nav-stop" onClick={model.control.stop}>
              Stop navigation
            </button>
          )}
          <button type="button" disabled={saving} onClick={() => close()}>
            {readOnly ? "Done" : "Cancel"}
          </button>
          {!readOnly && (
            <button className="nav-start" type="submit" disabled={!!invalid || saving}>
              {editing ? "Save changes" : "Save object"}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}

function Observation({ model }: { model: NavigationPanelModel }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const write = model.status?.carrierWrite;
  const shape = latestDataStore.get("nav_robot_shape");
  const carrier = (shape?.value as RobotShapeData | undefined)?.carrier;
  const fresh =
    model.connected &&
    shape &&
    latestDataStore.getStatus("nav_robot_shape", 6000, now) === "valid" &&
    shape.receivedAt >= (write?.at ?? 0);
  const name = model.objects.find((o) => o.deviceName === carrier?.type)?.name;
  return (
    <div
      className={write?.state === "unknown" || write?.state === "rejected" ? "nav-risk" : "nav-diagnostic"}
      aria-live="polite"
    >
      <strong>{model.status?.live ? "Live robot" : model.status ? "Simulation" : "Checking robot…"}</strong>
      {write ? (
        <span>
          {write.type === "empty" ? "Clear carrier" : "Set " + write.name} · {write.state}
        </span>
      ) : (
        <span>No recent request</span>
      )}
      {write?.state === "unknown" || write?.state === "rejected" ? (
        <span>{write.reason || "Request failed"}</span>
      ) : (
        <small>VRS syncs changes on the next behavior.</small>
      )}
      <span>
        Observed shape · {fresh && carrier ? (carrier.type ? name || carrier.type : "No carrier") : "Unknown"}
      </span>
    </div>
  );
}

export function SiteObjectPanel({ model }: { model: NavigationPanelModel }) {
  const { objects, control, libraryOpen, status } = model;
  const [selected, select] = useState("");
  const [filter, filterBy] = useState("");
  const [dialog, setDialog] = useState<{ item?: SiteObject; editing?: boolean }>();
  const [deleting, setDeleting] = useState<SiteObject>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verified, verify] = useState("");
  const write = status?.carrierWrite;
  const item = objects.find((o) => o.id === selected);
  const blocked =
    !model.connected ||
    !status ||
    (!status.live && !status.canControl) ||
    busy ||
    control.active ||
    model.submitting ||
    status.carrierBusy ||
    (write?.state === "unknown" && verified !== write.operationId);
  const settable = item?.kind === "carrier" && !!item.deviceName && item.id !== "builtin:empty";
  async function apply(action: "set" | "clear" | "delete") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "delete" && deleting?.source === "custom" && !deleting.references) {
        await objectsApi.remove(deleting);
        if (selected === deleting.id) select("");
        setDeleting(undefined);
        await control.loadObjects();
      } else if (action !== "delete")
        await control.setCarrier(action === "set" ? item : undefined, verified || undefined);
    } catch (e) {
      setError(errorText(e));
      setDeleting(undefined);
      void control.loadObjects();
    } finally {
      setBusy(false);
      verify("");
    }
  }
  return (
    <section className="panel rv-navigation object-library" data-testid="site-objects">
      <h2 className="panel-title">
        <button type="button" aria-expanded={libraryOpen} onClick={() => control.showLibrary(!libraryOpen)}>
          Carriers &amp; facilities {libraryOpen ? <ChevronUp /> : <ChevronDown />}
        </button>
      </h2>
      {libraryOpen && (
        <>
          <Observation model={model} />
          {write?.state === "unknown" && (
            <label>
              <input
                type="checkbox"
                checked={verified === write.operationId}
                onChange={(e) => verify(e.target.checked ? write.operationId : "")}
              />{" "}
              I verified the previous carrier request on site. Allow a new write.
            </label>
          )}
          <div className="nav-line">
            <select
              aria-label="Filter objects"
              value={filter}
              onChange={(e) => {
                filterBy(e.target.value);
                select("");
                setDeleting(undefined);
              }}
            >
              <option value="">All types</option>
              {typeOptions}
            </select>
            <button type="button" className="nav-start" onClick={() => setDialog({})}>
              Add object <Add />
            </button>
          </div>
          <div className="object-rows">
            <div className="object-head" aria-hidden="true">
              <span>Name</span>
              <span>Type</span>
              <span>Source</span>
              <span>Actions</span>
            </div>
            {objects
              .filter((o) => !filter || o.kind === filter)
              .map((o) => {
                const custom = o.source === "custom";
                const inUse = status?.usedObjectIds?.includes(o.id);
                const Source = custom ? User : Locked;
                return (
                  <div className="object-row" key={o.id}>
                    <button
                      type="button"
                      className="object-select"
                      title={o.name}
                      aria-pressed={selected === o.id}
                      onClick={() => {
                        select(o.id);
                        setDeleting(undefined);
                        setError("");
                      }}
                    >
                      <span>{o.name}</span>
                      <span>{kinds[o.kind]}</span>
                      <span
                        className={custom ? "source-custom" : ""}
                        role="img"
                        aria-label={sourceLabel(o)}
                        title={sourceLabel(o)}
                      >
                        <Source aria-hidden="true" />
                      </span>
                    </button>
                    <button
                      type="button"
                      className="object-icon"
                      aria-label={`View details for ${o.name}`}
                      title="View object details"
                      aria-haspopup="dialog"
                      onClick={() => setDialog({ item: o })}
                    >
                      <View size={18} />
                    </button>
                    {custom && (
                      <button
                        type="button"
                        className="object-icon"
                        aria-label={`Edit ${o.name}`}
                        title={inUse ? "In use by a task or carrier write" : "Edit object"}
                        aria-haspopup="dialog"
                        disabled={busy || inUse}
                        onClick={() => setDialog({ item: o, editing: true })}
                      >
                        <Edit size={18} />
                      </button>
                    )}
                    {custom && (
                      <button
                        type="button"
                        className="object-icon object-delete"
                        aria-label={`Delete ${o.name}`}
                        title={o.references ? "Unlink from all points before deleting" : "Delete object"}
                        disabled={busy || inUse || o.references > 0}
                        onClick={() => {
                          setDeleting(o);
                          setError("");
                        }}
                      >
                        <TrashCan size={18} />
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
          {item && !deleting && (
            <>
              <div className="nav-line">
                <strong>{item.name}</strong>
                <small>{sourceLabel(item)}</small>
              </div>
              {item.issue && <small>{item.issue}</small>}
              {item.source === "custom" && status?.usedObjectIds?.includes(item.id) && (
                <small>In use by a task or carrier write. Editing is unavailable.</small>
              )}
              {item.references > 0 && (
                <small>
                  Linked to {item.references} {item.references === 1 ? "point" : "points"}.
                  {item.source === "custom" && " Unlink before deleting."}
                </small>
              )}
            </>
          )}
          {deleting && (
            <div className="nav-risk" role="alert">
              Delete {deleting.name} from the shared library?
              <div className="nav-line">
                <button type="button" disabled={busy} onClick={() => setDeleting(undefined)}>
                  Cancel
                </button>
                <button type="button" className="nav-stop" disabled={busy} onClick={() => void apply("delete")}>
                  Delete object
                </button>
              </div>
            </div>
          )}
          {!deleting && (
            <div className="object-actions">
              <button
                type="button"
                className="nav-start"
                disabled={blocked || !settable}
                onClick={() => void apply("set")}
              >
                Set carrier
              </button>
              <button
                type="button"
                className="nav-start secondary"
                disabled={blocked}
                onClick={() => void apply("clear")}
              >
                Clear carrier
              </button>
            </div>
          )}
          {(error || model.catalogError) && <div role="alert">{error || model.catalogError}</div>}
          <small>Shared across all solutions</small>
          {dialog && (
            <ObjectDialog
              model={model}
              item={dialog.item}
              editing={!!dialog.editing}
              close={(id) => {
                setDialog(undefined);
                if (id) {
                  select(id);
                  filterBy("");
                  setDeleting(undefined);
                }
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
