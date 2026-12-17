import { requestDetailed } from "./client.js";

export type VisualizationTransport = "DIRECT" | "SSH_TUNNEL";
export type TunnelState = "STARTING" | "READY" | "FAILED" | "CLOSING" | "CLOSED";

export interface VisualizationRobotSnapshot {
  id: string;
  alias: string;
  address: string;
  sshPort: number;
  thingsId: string | null;
  webSocketPort: 10081;
}

export interface VisualizationTunnelSnapshot {
  state: TunnelState;
  localHost: "127.0.0.1";
  localPort: number;
  remoteHost: "127.0.0.1";
  remotePort: 10081;
  heartbeatIntervalMs: number;
  leaseTimeoutMs: number;
}

export interface VisualizationSessionResponse {
  sessionId: string | null;
  transport: VisualizationTransport;
  robot: VisualizationRobotSnapshot;
  webSocketUrl: string;
  tunnel: VisualizationTunnelSnapshot | null;
}

export interface VisualizationHeartbeatResponse {
  state: "READY" | "FAILED" | "CLOSED";
  leaseExpiresAt: string | null;
  error: string | null;
}

function basePath(solutionId: string, robotId: string): string {
  return `/solutions/${encodeURIComponent(solutionId)}/robots/${encodeURIComponent(robotId)}/visualization/session`;
}

function sessionPath(solutionId: string, robotId: string, sessionId: string): string {
  return `${basePath(solutionId, robotId)}/${encodeURIComponent(sessionId)}`;
}

export function createVisualizationSession(
  solutionId: string,
  robotId: string,
  pageInstanceId: string,
  signal?: AbortSignal
): Promise<VisualizationSessionResponse> {
  return requestDetailed<VisualizationSessionResponse>(basePath(solutionId, robotId), {
    method: "POST",
    body: JSON.stringify({ pageInstanceId }),
    signal,
  });
}

export function heartbeatVisualizationSession(
  solutionId: string,
  robotId: string,
  sessionId: string,
  pageInstanceId: string,
  signal?: AbortSignal,
): Promise<VisualizationHeartbeatResponse> {
  return requestDetailed<VisualizationHeartbeatResponse>(
    `${sessionPath(solutionId, robotId, sessionId)}/heartbeat`,
    { method: "POST", body: JSON.stringify({ pageInstanceId }), signal }
  );
}

export async function closeVisualizationPage(
  solutionId: string,
  robotId: string,
  pageInstanceId: string,
  beacon = false,
): Promise<void> {
  const path = `${basePath(solutionId, robotId)}/close-page`;
  const body = JSON.stringify({ pageInstanceId });
  if (beacon && navigator.sendBeacon?.(`/api${path}`, new Blob([body], { type: "text/plain" }))) return;
  await requestDetailed<void>(path, { method: "POST", body, keepalive: true, signal: AbortSignal.timeout(5_000) });
}
