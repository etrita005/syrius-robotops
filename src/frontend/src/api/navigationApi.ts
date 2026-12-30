import { requestDetailed } from "./client.js";

export type NavigationMode = "single" | "loop" | "random";
export type SiteKind = "carrier" | "charger" | "gate" | "elevator" | "other";
export type ObjectDraft = {
  name: string;
  kind: SiteKind | "";
  carrierType: string;
  installPointWkt: string;
  footprintWkt: string;
  perceptionWkt: string;
  kinematicsText: string;
};
export type SiteObject = ObjectDraft & {
  kind: SiteKind;
  source: "builtin" | "custom";
  id: string;
  revision: string;
  references: number;
  issue?: string;
  deviceName?: string;
};
export type CarrierWrite = {
  state: "sending" | "accepted" | "rejected" | "unknown";
  name: string;
  type: string;
  operationId: string;
  reason?: string;
  at: number;
};
export type PreviewLayer = { geometry?: { type: string; paths: [number, number][][] }; error?: string };
export type ObjectPreview = {
  footprint: PreviewLayer;
  perception: PreviewLayer;
  installPoint: PreviewLayer;
  kinematicsError?: string;
};
export const objectsApi = {
  list: () => requestDetailed<SiteObject[]>("/site-objects", { cache: "no-store" }),
  create: (object: ObjectDraft) =>
    requestDetailed<SiteObject>("/site-objects", { method: "POST", body: JSON.stringify(object) }),
  update: (item: SiteObject, object: ObjectDraft) =>
    requestDetailed<SiteObject>(`/site-objects/${encodeURIComponent(item.id)}`, {
      method: "PUT",
      body: JSON.stringify({ ...object, revision: item.revision }),
    }),
  remove: (item: SiteObject) =>
    requestDetailed<void>(`/site-objects/${encodeURIComponent(item.id)}?revision=${item.revision}`, {
      method: "DELETE",
    }),
  preview: (fields: Omit<ObjectDraft, "name">, signal: AbortSignal) =>
    requestDetailed<ObjectPreview>("/site-objects/preview", {
      method: "POST",
      signal,
      body: JSON.stringify(fields),
    }),
};
export type NavigationPoint = {
  objectId?: string;
  bindingInvalid?: boolean;
  id: string;
  name: string;
  x: number;
  y: number;
};
export interface NavigationPoints {
  simulated?: boolean;
  sketchId?: string;
  vectorId: string;
  mapRevision: string;
  frame: string;
  unit: string;
  pointsVersion: string;
  bindingsVersion?: string;
  orphanBindings?: Array<{ pointId: string; pointName: string; objectId: string }>;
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
  phase?: string;
  retryCount?: number;
  attemptNumber?: number;
  retryAt?: number;
  failures?: Array<{
    message: string;
    code: string;
    source: string;
    stage: string;
    attemptNumber: number;
    retryable: boolean;
  }>;
  carrierWrite?: CarrierWrite;
  carrierBusy?: boolean;
  usedObjectIds?: string[];
  arrivalObject?: string;
  state:
    | "Idle"
    | "Retrying"
    | "ApplyingCarrier"
    | "Starting"
    | "Running"
    | "Stopping"
    | "Stopped"
    | "Completed"
    | "Failed"
    | "Unconfirmed";
  taskId: string | null;
  taskRequestId?: string | null;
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
    bind: (pointId: string, body: object) =>
      requestDetailed<Pick<NavigationPoints, "points" | "bindingsVersion" | "orphanBindings">>(
        `${base}/points/${encodeURIComponent(pointId)}/object`,
        { method: "PUT", body: JSON.stringify(body), signal: AbortSignal.timeout(6000) },
      ),
    carrier: (body: object) =>
      requestDetailed<CarrierWrite>(`${base}/carrier`, {
        method: "POST",
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      }),
    create: (body: {
      pageInstanceId: string;
      visualizationPageInstanceId: string;
      requestId: string;
      expectedTaskId: string | null;
      pointsVersion: string;
      mode: NavigationMode;
      retryCount: number;
      bindingsVersion?: string;
      pointIds: string[];
      rounds?: number;
    }) => post<NavigationStatus>("tasks", body),
    stop: (pageInstanceId: string, taskId: string, requestId: string) =>
      post("stop", { pageInstanceId, taskId, requestId, reason: "User stop" }, true),
    revoke: (pageInstanceId: string) => post("revoke", { pageInstanceId }, true),
    verify: (taskId: string | null) => post("verify", { taskId }),
  };
}
