import { useEffect, useState } from "react";
import { Close } from "@carbon/icons-react";
import { TOPICS_BY_WS } from "../config/topics";
import { latestDataStore } from "../state/latestDataStore";
import type { PathData } from "../types/dds";
import type { LayerConfig, SampleStatus } from "../types/visualization";

interface PathRow {
  label: string;
  topic: string;
  layerId: string;
  color: string;
  status: SampleStatus;
  path?: PathData;
}

const PATHS = [
  ["Global Path", "nav_global_path", "global_path"],
  ["Marie Route", "nav_route_path", "route_path"],
  ["Hybrid A* Last Successful Plan", "nav_hybrid_a_star_path", "hybrid_path"],
  ["DWA Selected Prediction", "nav_dwa_path", "dwa_path"],
] as const;

function statusLabel(status: SampleStatus): string {
  switch (status) {
    case "valid":
      return "Valid";
    case "stale":
      return "Stale";
    case "cleared":
      return "Cleared";
    default:
      return "Waiting";
  }
}

function readPaths(configs: Record<string, LayerConfig>): PathRow[] {
  return PATHS.map(([label, topic, layerId]) => {
    const definition = TOPICS_BY_WS.get(topic);
    const sample = latestDataStore.get(topic);
    return {
      label,
      topic,
      layerId,
      color: configs[layerId]?.color ?? "#8d8d8d",
      status: latestDataStore.getStatus(topic, definition?.staleAfterMs),
      path: sample?.value as PathData | undefined,
    };
  });
}

/**
 * @brief Path status and properties for all four navigation trajectories, each
 *        keyed to its configured layer color.
 * @note Rows update once per second from the latest-value store; color changes in
 *       the layer panel are reflected without changing path meaning.
 */
export function PathPropertiesPanel({ configs }: { configs: Record<string, LayerConfig> }) {
  const [rows, setRows] = useState(() => readPaths(configs));

  useEffect(() => {
    const update = () => setRows(readPaths(configs));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [configs]);

  return (
    <section className="panel path-properties-panel" aria-label="Path properties">
      <header className="panel-header">
        <h2 className="panel-title">Path properties</h2>
        <span className="panel-meta">4 routes</span>
      </header>
      <div className="path-list">
        {rows.map((row) => (
          <article key={row.label} className="path-item">
            <div className="path-row-heading">
              <span
                className="path-rail"
                style={{ backgroundColor: row.color }}
                aria-hidden="true"
              />
              <strong>{row.label}</strong>
              <button
                type="button"
                className="path-clear"
                aria-label={`Clear ${row.label} locally`}
                title="Clear locally until the next path update"
                disabled={row.status === "waiting" || row.status === "cleared" || !row.path}
                onClick={() => {
                  latestDataStore.clearLocal(row.topic);
                  setRows(readPaths(configs));
                }}
              >
                <Close size={12} />
                <span className="path-clear-label">Clear</span>
              </button>
              <span className={`state-badge ${row.status}`}>{statusLabel(row.status)}</span>
            </div>
            {row.path ? (
              <>
                <p className="path-meta">
                  <span className="mono">{row.path.poses.length}</span> poses
                  {row.path.empty ? <span className="muted"> · empty</span> : null}
                  {row.path.goal ? (
                    <span className="mono path-goal">
                      goal {row.path.goal.x.toFixed(2)}, {row.path.goal.y.toFixed(2)}
                    </span>
                  ) : null}
                </p>
                {row.path.poses[0]?.properties.length ? (
                  <p className="muted path-properties">
                    {row.path.poses[0].properties.slice(0, 3).join(" · ")}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="empty-state">No data</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
