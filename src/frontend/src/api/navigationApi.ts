import { requestDetailed } from "./client.js";

export type NavigationMode = "single" | "loop" | "random";
export type NavigationPoint = { id: string; name: string; x: number; y: number };
export interface NavigationPoints {
  simulated?: boolean;
  sketchId?: string;
  vectorId: string;
  mapRevision: string;
  frame: string;
  unit: string;
  pointsVersion: string;
  points: NavigationPoint[];
  warnings: string[];
  canControl: boolean;
  reason: string | null;
}

export interface NavigationStatus {
  solutionId: string;
  robotId: string;
  revision: number;
  observer?: boolean;
  live?: boolean;
  alertOnly?: boolean;
  state: "Idle" | "Starting" | "Running" | "Stopping" | "Stopped" | "Completed" | "Failed" | "Unconfirmed";
  taskId: string | null;
  pendingTaskId: string | null;
  mode: NavigationMode | null;
  target: NavigationPoint | null;
  pendingTarget: NavigationPoint | null;
  index: number | null;
  count: number | null;
  round: number | null;
  rounds: number | null;
  distanceRemaining: number | null;
  reason: string | null;
  errorCode: string | null;
  canControl: boolean;
  vectorId: string | null;
  mapRevision: string | null;
}

export type Lease = { controlEpoch: number; leaseToken: string };
export function navigationApi(solutionId: string, robotId: string) {
  const base = `/solutions/${encodeURIComponent(solutionId)}/robots/${encodeURIComponent(robotId)}/navigation`;
  function post<T = NavigationStatus>(action: string, body: object, keepalive = false) {
    return requestDetailed<T>(`${base}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
      keepalive,
      signal: AbortSignal.timeout(6500),
    });
  }
  return {
    points: (sketchId?: string, visual?: string) =>
      requestDetailed<NavigationPoints>(`${base}/points`, {
        headers: {
          ...(sketchId && { "X-Navigation-Sketch-Id": sketchId }),
          ...(visual && { "X-Visualization-Page": visual }),
        },
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      }),
    status: () =>
      requestDetailed<NavigationStatus>(`${base}/status`, { cache: "no-store", signal: AbortSignal.timeout(5000) }),
    create: (
      body: {
        pageInstanceId: string;
        visualizationPageInstanceId: string;
        requestId: string;
        expectedTaskId: string | null;
        pointsVersion: string;
        mode: NavigationMode;
        confirmLiveMotion?: boolean;
        pointIds: string[];
        rounds?: number;
      } & Partial<Lease>,
    ) => post<NavigationStatus & Lease>("tasks", body),
    heartbeat: (pageInstanceId: string, lease: Lease) => post("heartbeat", { pageInstanceId, ...lease }),
    stop: (pageInstanceId: string, lease: Lease, taskId: string, requestId: string) =>
      post("stop", { pageInstanceId, ...lease, taskId, requestId, reason: "User stop" }, true),
    revoke: (pageInstanceId: string) => post("revoke", { pageInstanceId }, true),
    verify: (taskId: string | null) => post("verify", { taskId }),
  };
}
