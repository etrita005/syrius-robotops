import { useEffect, useState } from "react";
import type { ImuData, OdomData, SonarData } from "../types/dds";
import { latestDataStore } from "../state/latestDataStore";
import type { SampleStatus } from "../types/visualization";

interface Snapshot {
  imu?: ImuData;
  odom?: OdomData;
  sonar?: SonarData;
  imuStatus: SampleStatus;
  odomStatus: SampleStatus;
  sonarStatus: SampleStatus;
}

function readSnapshot(): Snapshot {
  return {
    imu: latestDataStore.get("sensors_imu")?.value as ImuData | undefined,
    odom: latestDataStore.get("sensors_odom")?.value as OdomData | undefined,
    sonar: latestDataStore.get("sensors_sonar")?.value as SonarData | undefined,
    imuStatus: latestDataStore.getStatus("sensors_imu", 3000),
    odomStatus: latestDataStore.getStatus("sensors_odom", 3000),
    sonarStatus: latestDataStore.getStatus("sensors_sonar", 3000),
  };
}

function formatVector(value: [number, number, number] | null): string {
  return value ? value.map((entry) => entry.toFixed(1)).join("/") : "—";
}

function vectorMagnitude(value: [number, number, number] | null): number | undefined {
  if (!value) {
    return undefined;
  }
  return Math.hypot(value[0], value[1], value[2]);
}

function statusLabel(status: SampleStatus): string {
  switch (status) {
    case "valid":
      return "Valid";
    case "stale":
      return "Stale";
    default:
      return "Waiting";
  }
}

/**
 * @brief Compact sensor status tiles for IMU, wheel odometry, and sonar.
 * @note Snapshot values refresh once per second; each tile carries its own
 *       freshness state so a stale stream is not hidden by a healthy one.
 */
export function SensorStatusPanel() {
  const [snapshot, setSnapshot] = useState(readSnapshot);

  useEffect(() => {
    const timer = setInterval(() => setSnapshot(readSnapshot()), 1000);
    return () => clearInterval(timer);
  }, []);

  const accel = vectorMagnitude(snapshot.imu?.linearAcceleration ?? null);

  return (
    <section className="panel sensor-panel" aria-label="Sensor status">
      <header className="panel-header">
        <h2 className="panel-title">Sensors</h2>
        <span className="panel-meta">1 Hz snapshot</span>
      </header>
      <div className="sensor-grid">
        <article className="sensor-tile">
          <header>
            <h3>IMU</h3>
            <span className={`state-badge ${snapshot.imuStatus}`}>
              {statusLabel(snapshot.imuStatus)}
            </span>
          </header>
          <p className="sensor-primary mono">
            {accel !== undefined ? accel.toFixed(2) : "—"}
            <span>m/s²</span>
          </p>
          <p className="sensor-detail mono">gyro {formatVector(snapshot.imu?.angularVelocity ?? null)}</p>
        </article>
        <article className="sensor-tile">
          <header>
            <h3>Wheels</h3>
            <span className={`state-badge ${snapshot.odomStatus}`}>
              {statusLabel(snapshot.odomStatus)}
            </span>
          </header>
          <div className="sensor-pairs">
            <span>L</span>
            <strong className="mono">{snapshot.odom?.values.left_vel?.toFixed(2) ?? "—"}</strong>
            <span>R</span>
            <strong className="mono">{snapshot.odom?.values.right_vel?.toFixed(2) ?? "—"}</strong>
          </div>
          <p className="sensor-detail mono">
            dist {snapshot.odom?.values.left_dis?.toFixed(1) ?? "—"}/
            {snapshot.odom?.values.right_dis?.toFixed(1) ?? "—"} m
          </p>
        </article>
        <article className="sensor-tile">
          <header>
            <h3>Sonar</h3>
            <span className={`state-badge ${snapshot.sonarStatus}`}>
              {statusLabel(snapshot.sonarStatus)}
            </span>
          </header>
          <p className="sensor-primary mono">
            {snapshot.sonar ? snapshot.sonar.range.toFixed(2) : "—"}
            <span>m</span>
          </p>
          <p className="sensor-detail mono">device {snapshot.sonar?.deviceId ?? "—"}</p>
        </article>
      </div>
    </section>
  );
}
