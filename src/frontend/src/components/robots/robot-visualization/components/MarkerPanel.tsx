import { useEffect, useState } from "react";
import type { MarkerCollectionData } from "../types/dds";
import { latestDataStore } from "../state/latestDataStore";

/**
 * @brief Marker and POI details that remain meaningful without a spatial map
 *        position.
 * @note The panel refreshes once per second and caps the list at 20 entries to
 *       keep the inspector inspectable.
 */
export function MarkerPanel() {
  const [markers, setMarkers] = useState<MarkerCollectionData | undefined>(
    () => latestDataStore.get("slam_v2_marker")?.value as MarkerCollectionData | undefined,
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setMarkers(latestDataStore.get("slam_v2_marker")?.value as MarkerCollectionData | undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const count = markers?.markers.length ?? 0;

  return (
    <section className="panel marker-panel" aria-label="Markers">
      <header className="panel-header">
        <h2 className="panel-title">Markers / POI</h2>
        <span className="panel-meta">{count} detections</span>
      </header>
      {!markers || count === 0 ? (
        <p className="empty-state">No marker data.</p>
      ) : (
        <div className="marker-list">
          {markers.markers.slice(0, 20).map((marker, index) => (
            <article key={`${marker.data}-${index}`}>
              <header>
                <strong>{marker.data || "marker"}</strong>
                <span className="mono">score {marker.score.toFixed(2)}</span>
              </header>
              <span className="marker-poi">POI {marker.poi.length}</span>
              {Object.entries(marker.properties).map(([key, value]) => (
                <p key={key} className="muted">
                  {key}: {value}
                </p>
              ))}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
