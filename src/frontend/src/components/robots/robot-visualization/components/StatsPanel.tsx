import { useMemo } from "react";
import { TOPICS_BY_WS } from "../config/topics";
import { useStats } from "../hooks/useStats";
import { latestDataStore } from "../state/latestDataStore";

/**
 * @brief Topic health summary with a compact per-topic table.
 * @note Rows refresh once per second and retain the full topic id as a title so
 *       long DDS names remain discoverable without widening the inspector.
 */
export function StatsPanel() {
  const stats = useStats();
  const now = Date.now();
  const rows = useMemo(
    () =>
      stats
        .filter((entry) => entry.received > 0 || entry.decodeErrors > 0)
        .sort((a, b) => a.topic.localeCompare(b.topic)),
    [stats],
  );

  const summary = useMemo(() => {
    return rows.reduce(
      (total, entry) => ({
        received: total.received + entry.received,
        decoded: total.decoded + entry.decoded,
        errors: total.errors + entry.decodeErrors,
      }),
      { received: 0, decoded: 0, errors: 0 },
    );
  }, [rows]);

  return (
    <section className="panel stats-panel" aria-label="Topic statistics">
      <header className="panel-header">
        <h2 className="panel-title">Topic health</h2>
        <span className="panel-meta">{rows.length} active</span>
      </header>

      <div className="topic-summary">
        <div>
          <span>Frames</span>
          <strong className="mono">{summary.decoded.toLocaleString("en-US")}</strong>
        </div>
        <div>
          <span>Received</span>
          <strong className="mono">{summary.received.toLocaleString("en-US")}</strong>
        </div>
        <div className={summary.errors > 0 ? "has-error" : ""}>
          <span>Decode errors</span>
          <strong className="mono">{summary.errors.toLocaleString("en-US")}</strong>
        </div>
      </div>

      {rows.length === 0 ? <p className="empty-state">No messages received yet.</p> : null}

      {rows.length > 0 ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Topic</th>
                <th>Rate</th>
                <th>Frames</th>
                <th>Errors</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => {
                const definition = TOPICS_BY_WS.get(entry.topic);
                const state = latestDataStore.getStatus(
                  entry.topic,
                  definition?.staleAfterMs,
                  now,
                );
                return (
                  <tr key={entry.topic}>
                    <td title={entry.topic}>
                      <span className="stats-topic">{entry.topic}</span>
                      {entry.detail ? (
                        <span className="stats-detail" title={entry.detail}>
                          {entry.detail}
                        </span>
                      ) : null}
                    </td>
                    <td className="mono">{entry.rateHz.toFixed(1)}</td>
                    <td className="mono">{entry.decoded}</td>
                    <td className="mono">{entry.decodeErrors}</td>
                    <td>
                      <span className={`state-badge ${state}`}>{state}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
