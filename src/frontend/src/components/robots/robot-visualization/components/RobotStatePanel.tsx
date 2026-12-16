import { useEffect, useState } from "react";
import { DirectionStraight } from "@carbon/icons-react";
import { latestDataStore } from "../state/latestDataStore";
import type { Pose2f, RobotShadowData } from "../types/dds";
import type { SampleStatus } from "../types/visualization";

interface Props {
  /** Active profile name used as the inspector identity. */
  robotName: string;
}

interface Snapshot {
  pose?: Pose2f;
  status: SampleStatus;
  ageMs?: number;
  motion?: string;
  speed?: number;
}

function readSnapshot(): Snapshot {
  const poseSample = latestDataStore.get("slam_pose");
  const status = latestDataStore.getStatus("slam_pose", 3000);
  const pose =
    poseSample && status === "valid" && poseSample.value
      ? (poseSample.value as Pose2f)
      : undefined;
  const infoSample = latestDataStore.get("nav_robot_info");
  const info =
    infoSample && latestDataStore.getStatus("nav_robot_info", 3000) === "valid"
      ? (infoSample.value as RobotShadowData)
      : undefined;
  const ageMs = poseSample ? Math.max(0, Date.now() - poseSample.receivedAt) : undefined;
  const speed = info?.velocity && Number.isFinite(info.velocity.linear)
    ? info.velocity.linear
    : undefined;

  return {
    pose,
    status,
    ageMs,
    motion: info?.motionStatus?.trim() || undefined,
    speed,
  };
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
 * @brief Inspector-first robot state with motion, speed, pose, and an explicit
 *        freshness indicator.
 * @param[in] robotName Active profile name shown as the subject.
 * @note Values come from the latest-value store on a 1 s cadence. The age is a
 *       local receive age, not a synchronized latency estimate.
 */
export function RobotStatePanel({ robotName }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot>(readSnapshot);

  useEffect(() => {
    const timer = setInterval(() => setSnapshot(readSnapshot()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pose = snapshot.pose;

  return (
    <section className="panel state-panel" aria-label="Robot state">
      <header className="panel-header">
        <h2 className="panel-title">Robot state</h2>
        <span className={`state-badge ${snapshot.status}`}>{statusLabel(snapshot.status)}</span>
      </header>

      <div className="robot-identity">
        <strong>{robotName}</strong>
        <span>Read-only DDS visualization</span>
      </div>

      <div className="motion-card">
        <div className="motion-label">
          <DirectionStraight size={18} />
          <span>{snapshot.motion ?? "Motion unavailable"}</span>
        </div>
        <div className="motion-speed">
          <strong className="mono">{snapshot.speed !== undefined ? snapshot.speed.toFixed(2) : "—"}</strong>
          <span>m/s</span>
        </div>
      </div>

      <div className="pose-grid">
        <div>
          <span className="pose-label">X position</span>
          <strong className="mono">{pose ? pose.x.toFixed(2) : "—"}</strong>
          <span className="pose-unit">m</span>
        </div>
        <div>
          <span className="pose-label">Y position</span>
          <strong className="mono">{pose ? pose.y.toFixed(2) : "—"}</strong>
          <span className="pose-unit">m</span>
        </div>
        <div>
          <span className="pose-label">Heading θ</span>
          <strong className="mono">{pose ? pose.theta.toFixed(2) : "—"}</strong>
          <span className="pose-unit">rad</span>
        </div>
      </div>

      <p className="panel-footnote">
        Pose sample age{" "}
        <span className="mono">{snapshot.ageMs !== undefined ? `${snapshot.ageMs} ms` : "—"}</span>{" "}
        · clocks not synchronized
      </p>
    </section>
  );
}
