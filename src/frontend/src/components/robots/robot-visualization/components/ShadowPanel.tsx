import { useEffect, useState } from "react";
import { Filter, Location } from "@carbon/icons-react";
import { TextInput } from "@carbon/react";
import type { RobotShadowCollectionData, RobotShadowData } from "../types/dds";
import { latestDataStore } from "../state/latestDataStore";

function readShadows(): RobotShadowData[] {
  const collectionSample = latestDataStore.get("nav_shadow_collection");
  if (collectionSample && latestDataStore.getStatus("nav_shadow_collection", 3000) === "valid") {
    const collection = collectionSample.value as RobotShadowCollectionData;
    return collection.shadows;
  }
  const infoSample = latestDataStore.get("nav_robot_info");
  if (infoSample && latestDataStore.getStatus("nav_robot_info", 3000) === "valid") {
    return [infoSample.value as RobotShadowData];
  }
  return [];
}

interface Props {
  filter: string;
  onFilterChange: (value: string) => void;
}

/**
 * @brief Other-robot shadow list with an ID filter shared with the map shadow
 *        layer.
 * @param[in] filter Current robot ID or name filter.
 * @param[in] onFilterChange Updates the filter for both the list and map layer.
 * @note Rows refresh once per second and expose non-spatial motion details that
 *       are not readable from the map alone.
 */
export function ShadowPanel({ filter, onFilterChange }: Props) {
  const [shadows, setShadows] = useState<RobotShadowData[]>(readShadows);

  useEffect(() => {
    const timer = setInterval(() => setShadows(readShadows()), 1000);
    return () => clearInterval(timer);
  }, []);

  const filtered = shadows.filter((shadow) =>
    `${shadow.id} ${shadow.name}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  return (
    <section className="panel shadow-panel" aria-label="Robot shadows">
      <header className="panel-header">
        <h2 className="panel-title">Other robots</h2>
        <span className="panel-meta">
          <Filter size={14} />
          {filtered.length} shown
        </span>
      </header>
      <TextInput
        id="shadow-filter"
        labelText="Filter by robot ID"
        placeholder="Filter robot ID"
        size="sm"
        hideLabel
        value={filter}
        onChange={(event) => onFilterChange(event.target.value)}
      />
      {filtered.length === 0 ? (
        <p className="empty-state">{filter ? "No matching shadow data." : "No shadow data."}</p>
      ) : null}
      <div className="shadow-list">
        {filtered.map((shadow) => (
          <article key={shadow.id || shadow.name} className="shadow-row">
            <header>
              <span className="shadow-name">
                <Location size={14} />
                {shadow.name || shadow.id || "robot"}
              </span>
              <span className={`motion-status ${shadow.motionStatus}`}>
                {shadow.motionStatus || "unknown"}
              </span>
            </header>
            <p className="mono">
              x={shadow.pose.x.toFixed(2)} y={shadow.pose.y.toFixed(2)} θ=
              {shadow.pose.theta.toFixed(2)}
            </p>
            <p className="muted mono">
              v={shadow.velocity.linear.toFixed(2)} m/s · t={shadow.timestamp.toFixed(3)}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
