import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "../../../../api/client.js";
import {
  navigationApi,
  objectsApi,
  type SiteObject,
  type NavigationMode,
  type NavigationPoint,
  type NavigationPoints,
  type NavigationStatus,
} from "../../../../api/navigationApi.js";
import { getBackendGeneration, subscribeNavigation } from "../../../../api/sseClient.js";
import { latestDataStore } from "../state/latestDataStore";
import { TOPICS_BY_WS } from "../config/topics";
import type { Pose2f } from "../types/dds";
import { connectionManager } from "../state/connectionManager";
import { createPageInstanceId } from "./useVisualizationConnection";
import { reportStopStatus } from "../state/navigationAlerts";

export type { NavigationPoint };
export interface NavigationMapProps {
  points: NavigationPoint[];
  focusedId: string | null;
  checkedIds: string[];
  targetId: string | null;
  onFocus: (id: string) => void;
  disabled: boolean;
  disabledReason: string;
  version: string;
  active: boolean;
}

interface PanelState {
  retries: string;
  binding: boolean;
  libraryOpen: boolean;
  objects: SiteObject[];
  catalogError: string;
  enabled: boolean;
  loading: boolean;
  stale: boolean;
  ready: boolean;
  submitting: boolean;
  stopping: boolean;
  error: string;
  snapshot: NavigationPoints | null;
  status: NavigationStatus | null;
  focusedId: string | null;
  checkedIds: string[];
  mode: NavigationMode;
  rounds: string;
  focusRequest: number;
}

const empty: PanelState = {
  retries: "3",
  binding: false,
  libraryOpen: false,
  objects: [],
  catalogError: "",
  enabled: false,
  loading: false,
  stale: false,
  ready: false,
  submitting: false,
  stopping: false,
  error: "",
  snapshot: null,
  status: null,
  focusedId: null,
  checkedIds: [],
  mode: "single",
  rounds: "1",
  focusRequest: 0,
};
const noPoints: NavigationPoint[] = [];
const mapError = "Map unverified or changed. Refresh to check the current Global Map.";
const message = (error: unknown) => (error instanceof Error ? error.message : "Navigation unavailable.");
const mapVisible = () => latestDataStore.getStatus("nav_global_map") === "valid";
const watchMap = (notify: () => void) =>
  latestDataStore.subscribe((topic) => {
    if (topic === "nav_global_map") notify();
  });

const poseLifetime = TOPICS_BY_WS.get("slam_pose")!.staleAfterMs!;
function currentSketch() {
  if (latestDataStore.getStatus("slam_pose", poseLifetime) !== "valid") return;
  const pose = latestDataStore.get("slam_pose")?.value as Pose2f | undefined;
  const id = pose?.sketch_id;
  return typeof id === "string" && id.trim() ? id : undefined;
}

function matches(status: NavigationStatus | null, snapshot: NavigationPoints) {
  if (snapshot.sketchId !== undefined) {
    if (!status || snapshot.simulated) return false;
    const active = ["Starting", "Running", "Retrying", "ApplyingCarrier", "Stopping", "Unconfirmed"].includes(
      status.state,
    );
    const scopeMatches = snapshot.canControl
      ? status.live === true &&
        (!active || (status.vectorId === snapshot.vectorId && status.mapRevision === snapshot.mapRevision))
      : !status.canControl &&
        (status.vectorId === null || status.vectorId === snapshot.vectorId) &&
        (status.mapRevision === null || status.mapRevision === snapshot.mapRevision);
    return (
      scopeMatches &&
      snapshot.sketchId === currentSketch() &&
      snapshot.frame === "map" &&
      snapshot.unit === "m" &&
      !!snapshot.vectorId &&
      !!snapshot.mapRevision
    );
  }
  return (
    !status?.live &&
    !!status?.vectorId &&
    !!status.mapRevision &&
    status.vectorId === snapshot.vectorId &&
    status.mapRevision === snapshot.mapRevision &&
    snapshot.frame === "map" &&
    snapshot.unit === "m"
  );
}

function validate({ mode, rounds, checkedIds, focusedId, retries, snapshot, binding, objects }: PanelState) {
  if (binding) return "Saving point association...";
  if (!/^\d+$/.test(retries) || Number(retries) > 10) return "Enter 0 to 10 retries.";
  const selected = new Set(mode === "single" ? [focusedId] : checkedIds);
  const errors = snapshot?.points.flatMap((p) => {
    if (!p.objectId || !selected.has(p.id)) return [];
    const obj = objects.find((o) => o.id === p.objectId);
    const error = p.bindingInvalid || !obj ? "Refresh or change the association" : obj.issue;
    return error ? [p.name + " · " + error] : [];
  });
  if (errors?.length) return errors.join(" / ");
  if (mode === "single") return focusedId ? "" : "Select a point in the list.";
  if (checkedIds.length < 2 || new Set(checkedIds).size !== checkedIds.length)
    return "Check at least two distinct points.";
  if (mode === "loop" && (!/^\d+$/.test(rounds) || !Number.isSafeInteger(Number(rounds)))) {
    return "Enter a whole number of rounds, 0 or greater.";
  }
  return "";
}

// One instance per keyed visualization page, independent of sheet and panel lifetimes.
class NavigationControl {
  private state = empty;
  private listeners = new Set<() => void>();
  private api;
  private page?: { id: string; requestId: string };
  private request = 0;
  private sketchId?: string;
  private poseExpiry?: number;
  private sync = 0;
  private online = false;
  private attempt = "";
  private visible = false;

  constructor(
    private solutionId: string,
    private robotId: string,
  ) {
    this.api = navigationApi(solutionId, robotId);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  read = () => this.state;
  private update = (patch: Partial<PanelState>) => {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((notify) => notify());
  };
  edit = (patch: Partial<Pick<PanelState, "focusedId" | "checkedIds" | "mode" | "rounds" | "retries">>) =>
    this.update(patch);
  private catalogRequest = 0;
  loadObjects = async () => {
    const request = ++this.catalogRequest;
    try {
      const objects = await objectsApi.list();
      if (request === this.catalogRequest) this.update({ objects, catalogError: "" });
    } catch (error) {
      if (request === this.catalogRequest) this.update({ catalogError: message(error) });
    }
  };
  objectSaved = async (id: string) => {
    const { snapshot, enabled } = this.state;
    if (
      enabled &&
      snapshot &&
      (snapshot.points.some((p) => p.objectId === id) || snapshot.orphanBindings?.some((p) => p.objectId === id))
    ) {
      await this.refreshPoints(false);
    }
    await this.loadObjects();
  };
  showLibrary = (libraryOpen: boolean) => {
    this.update({ libraryOpen });
    if (libraryOpen) {
      void this.loadObjects();
      void this.checkDevice();
    }
  };
  checkDevice = async () => {
    const attempt = this.attempt;
    const sync = this.sync;
    const current = () => attempt === this.attempt && sync === this.sync;
    try {
      const status = await this.api.status();
      if (current()) this.accept(status);
    } catch (error) {
      if (current()) this.update({ catalogError: message(error) });
    }
  };
  setCarrier = async (item?: SiteObject, resolveOperationId?: string) => {
    if (!this.attempt || this.active || connectionManager.getStatus().state !== "connected")
      throw Error("Robot unavailable");
    try {
      return await this.api.carrier({
        action: item ? "set" : "clear",
        objectId: item?.id,
        revision: item?.revision,
        requestId: createPageInstanceId(),
        visualizationPageInstanceId: this.attempt,
        resolveOperationId,
      });
    } finally {
      await this.checkDevice();
    }
  };
  bind = async (id: string, objectId: string | null) => {
    const { snapshot, binding } = this.state;
    if (!snapshot || binding || !this.attempt) return;
    this.update({ binding: true, error: "" });
    try {
      const result = await this.api.bind(id, {
        objectId,
        pointsVersion: snapshot.pointsVersion,
        bindingsVersion: snapshot.bindingsVersion,
        visualizationPageInstanceId: this.attempt,
      });
      if (snapshot === this.state.snapshot) this.update({ snapshot: { ...snapshot, ...result } });
      void this.loadObjects();
    } catch (error) {
      if (snapshot === this.state.snapshot) this.update({ error: message(error), stale: true });
    } finally {
      if (this.state.enabled) this.update({ binding: false });
    }
  };
  selectOnMap = (focusedId: string) => {
    this.update({ focusedId, mode: "single", focusRequest: this.state.focusRequest + 1 });
  };

  get active() {
    return ["Starting", "Running", "Retrying", "ApplyingCarrier", "Stopping", "Unconfirmed"].includes(
      this.state.status?.state ?? "",
    );
  }

  private validStatus(status: NavigationStatus, baseline: number) {
    return (
      !status.alertOnly &&
      status.solutionId === this.solutionId &&
      status.robotId === this.robotId &&
      Number.isSafeInteger(status.revision) &&
      status.revision >= baseline
    );
  }

  private accept = (status: NavigationStatus, source: "http" | "stream" = "http") => {
    if (!this.validStatus(status, this.state.status?.revision ?? 0)) return;
    const { snapshot } = this.state;
    this.update({ status });
    if (source === "http") reportStopStatus(status);
    if (snapshot && !matches(status, snapshot)) this.invalidateMap();
  };

  private acceptSnapshot(status: NavigationStatus, baseline: number) {
    // A newer SSE event can legitimately overtake this response, but a cached
    // pre-reconnect status or a response for another robot cannot unlock motion.
    if (!this.validStatus(status, baseline)) {
      throw new Error("Navigation status mismatch. Refresh to verify.");
    }
    this.accept(status);
  }

  private invalidateMap(error = mapError) {
    this.request++;
    this.update({
      snapshot: null,
      checkedIds: [],
      focusedId: null,
      loading: false,
      stale: false,
      error,
    });
  }

  private synchronize = async () => {
    const sync = ++this.sync;
    const generation = getBackendGeneration();
    const baseline = this.state.status?.revision ?? 0;
    this.update({ ready: false });
    try {
      const status = await this.api.status();
      if (sync !== this.sync || generation !== getBackendGeneration()) return;
      this.acceptSnapshot(status, baseline);
      this.update({ ready: this.online });
    } catch (error) {
      if (sync !== this.sync || generation !== getBackendGeneration()) return;
      this.update({ error: message(error) });
    }
  };

  private observePose = () => {
    window.clearTimeout(this.poseExpiry);
    if (!this.state.enabled) return;
    const id = currentSketch();
    if (id) {
      const expires = latestDataStore.get("slam_pose")!.receivedAt + poseLifetime + 1;
      this.poseExpiry = window.setTimeout(this.observePose, expires - Date.now());
    }
    if (id === this.sketchId) return;
    this.sketchId = id;
    // A snapshot without a sketch is bound exclusively to the status map.
    if (this.state.snapshot && this.state.snapshot.sketchId === undefined) return;
    this.invalidateMap();
    if (id) void this.refresh();
  };

  attach = () => {
    const unsubscribePose = latestDataStore.subscribe((topic) => {
      if (topic === "slam_pose") this.observePose();
    });
    const unsubscribe = subscribeNavigation(
      (type, data) => {
        if (type === "navigation.status") this.accept(data as unknown as NavigationStatus, "stream");
      },
      () => {
        this.online = true;
        void this.synchronize();
      },
      () => {
        this.online = false;
        this.sync++;
        this.update({ ready: false });
      },
      () => {
        const live = this.state.status?.live || this.state.snapshot?.sketchId !== undefined;
        this.page = undefined;
        this.request++;
        this.update({ status: null, ready: false, loading: false, submitting: false, stopping: false, error: "" });
        if (live) this.invalidateMap("Reopen robot visualization to enable navigation.");
      },
    );
    if (!this.online) void this.synchronize();
    const disconnect = connectionManager.onStatus((status) => {
      if (status.state !== "connected") this.detach();
    });
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void this.synchronize();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      window.clearTimeout(this.poseExpiry);
      this.request++;
      this.sync++;
      this.online = false;
      this.page = undefined;
      unsubscribePose();
      disconnect();
      unsubscribe();
      window.removeEventListener("pageshow", restore);
    };
  };

  setContext(attempt: string, visible: boolean) {
    if (attempt !== this.attempt) {
      this.detach();
      this.attempt = attempt;
      if (attempt && this.state.libraryOpen) void this.checkDevice();
    }
    this.visible = visible;
  }

  toggle = () => {
    if (this.state.enabled) return this.off();
    if (!this.attempt || connectionManager.getStatus().state !== "connected") return;
    this.sketchId = currentSketch();
    this.update({ enabled: true });
    this.observePose();
    void this.refresh();
  };

  off = () => {
    if (!this.state.enabled) return;
    void this.stop();
    this.detach();
  };

  private detach() {
    if (!this.state.enabled) return;
    window.clearTimeout(this.poseExpiry);
    this.request++;
    const { status, libraryOpen, objects, submitting, stopping, ready } = this.state;
    this.update({ ...empty, status, libraryOpen, objects, submitting, stopping, ready });
  }

  refresh = () => this.refreshPoints(true);
  private async refreshPoints(reloadObjects: boolean) {
    if (!this.state.enabled) return;
    const request = ++this.request;
    const sync = this.sync;
    const baseline = this.state.status?.revision ?? 0;
    this.update({ loading: true, error: "" });
    try {
      const sketchId = currentSketch();
      const [snapshot, status] = await Promise.all([this.api.points(sketchId, this.attempt), this.api.status()]);
      if (request !== this.request) return;
      // A reconnect owns status verification even if an earlier points refresh finishes later.
      if (sync === this.sync) this.acceptSnapshot(status, baseline);
      if (request !== this.request) return;
      if (
        !matches(this.state.status, snapshot) ||
        !snapshot.pointsVersion ||
        (snapshot.sketchId !== undefined && snapshot.sketchId !== sketchId)
      )
        return this.invalidateMap();
      if (reloadObjects && snapshot.bindingsVersion) void this.loadObjects();
      const old = new Map(this.state.snapshot?.points.map((p) => [p.id, p]));
      const retained = new Set(
        snapshot.points
          .filter((p) => {
            const before = old.get(p.id);
            return before && before.name === p.name && before.x === p.x && before.y === p.y;
          })
          .map((p) => p.id),
      );
      const { focusedId, checkedIds } = this.state;
      this.update({
        snapshot,
        ready: sync === this.sync ? this.online : this.state.ready,
        loading: false,
        stale: false,
        focusedId: focusedId && retained.has(focusedId) ? focusedId : null,
        checkedIds: checkedIds.filter((id) => retained.has(id)),
      });
    } catch (error) {
      if (request !== this.request) return;
      if (error instanceof ApiError && (error.status === 404 || error.code?.startsWith("MAP_")))
        return this.invalidateMap();
      this.update({ loading: false, stale: !!this.state.snapshot, error: message(error) });
    }
  }

  disabledReason(visible: boolean) {
    const { status, snapshot, enabled, ready, submitting, stopping, stale, loading } = this.state;
    if (!enabled || !snapshot) return "Navigation points unavailable.";
    if (loading) return "Loading map points...";
    if (stale) return "Stale points. Refresh before starting.";
    if (!ready || !this.online) return "Waiting for navigation status.";
    if (!visible) return "Restore Global Map to navigate.";
    if (!matches(status, snapshot)) return mapError;
    if (stopping || status?.state === "Stopping") return "Stopping navigation.";
    if (status?.state === "Unconfirmed") return "Stop unconfirmed.";
    if (submitting) return "Starting navigation...";
    if (this.active && status?.observer) return "Read only. Open the original solution and robot to control this task.";
    if (!snapshot.canControl || (!status?.canControl && !status?.live))
      return "Read only. Reconnect to a registered robot to enable control.";
    if (status.carrierBusy || status.state === "ApplyingCarrier") return "Waiting for the carrier write.";
    if (status.carrierWrite?.state === "unknown") return "Verify the carrier in Carriers & facilities.";
    return "";
  }

  start = async () => {
    const draft = this.state;
    if (
      !draft.snapshot ||
      this.disabledReason(this.visible && mapVisible()) ||
      connectionManager.getStatus().state !== "connected" ||
      validate(draft)
    )
      return;
    const mode = draft.mode;
    const selection = new Set(mode === "single" ? [draft.focusedId] : draft.checkedIds);
    const pointIds = draft.snapshot.points.filter((p) => selection.has(p.id)).map((p) => p.id);
    if (!pointIds.length || pointIds.length !== selection.size) return;
    this.page = { id: createPageInstanceId(), requestId: createPageInstanceId() };
    const page = this.page;
    this.update({ submitting: true, error: "" });
    try {
      const status = await this.api.create({
        pageInstanceId: page.id,
        visualizationPageInstanceId: this.attempt,
        requestId: page.requestId,
        expectedTaskId: this.active ? draft.status!.taskId : null,
        retryCount: Number(draft.retries),
        bindingsVersion: draft.snapshot.bindingsVersion,
        pointsVersion: draft.snapshot.pointsVersion,
        pointIds,
        mode,
        ...(mode === "loop" ? { rounds: Number(draft.rounds) } : {}),
      });
      if (page !== this.page) return;
      this.accept(status);
    } catch (error) {
      if (page !== this.page) return;
      this.update({
        error: message(error),
        stale: error instanceof ApiError && (error.code === "POINTS_STALE" || error.code === "BINDINGS_CHANGED"),
      });
      void this.synchronize();
    } finally {
      if (page === this.page) this.update({ submitting: false });
    }
  };

  get canStop() {
    const { status, stopping, submitting } = this.state;
    if (stopping || (status?.state === "Stopping" && !status.pendingTaskId && !submitting)) return false;
    return submitting || (!!status?.taskId && !status.observer && status.state !== "Unconfirmed" && this.active);
  }

  verify = async () => {
    const { status, stopping } = this.state;
    if (stopping || status?.state !== "Unconfirmed" || status.observer || !status.taskId) return;
    const generation = getBackendGeneration();
    this.update({ stopping: true });
    try {
      const result = await this.api.verify(status.taskId);
      if (generation === getBackendGeneration()) this.accept(result);
    } catch {
      if (generation === getBackendGeneration()) await this.synchronize();
    } finally {
      if (generation === getBackendGeneration()) this.update({ stopping: false });
    }
  };

  stop = async () => {
    if (!this.canStop) return;
    const { status, submitting } = this.state;
    const page = this.page;
    const generation = getBackendGeneration();
    if (submitting) this.page = undefined;
    this.update({ stopping: true, submitting: false });
    try {
      // A replacement can still be in transit while the previous task runs.
      if (submitting && page) {
        const result = await this.api.revoke(page.id);
        if (generation !== getBackendGeneration()) return;
        this.accept(result);
      }
      const current = this.state.status;
      if (
        current?.taskId &&
        !current.observer &&
        this.active &&
        current.state !== "Unconfirmed" &&
        (current.state !== "Stopping" || current.pendingTaskId) &&
        current.taskId === status?.taskId
      ) {
        const result = await this.api.stop(createPageInstanceId(), current.taskId, createPageInstanceId());
        if (generation !== getBackendGeneration()) return;
        this.accept(result);
      }
      const result = this.state.status;
      if (!this.online && result?.state === "Stopping") reportStopStatus(result, true);
    } catch (error) {
      if (generation !== getBackendGeneration()) return;
      const current = this.state.status;
      if (current && this.active) reportStopStatus(current, true);
      else if (current && submitting && page && current.revision === status?.revision) {
        // The last snapshot may belong to a completed task that predates the submission.
        reportStopStatus({ ...current, taskId: null, taskRequestId: page.requestId }, true);
      }
      this.update({ error: message(error) });
      void this.synchronize();
    } finally {
      if (generation === getBackendGeneration()) this.update({ stopping: false });
    }
  };
}

export function useNavigationControl(solutionId: string, robotId: string, attempt: string, visible: boolean) {
  const [control] = useState(() => new NavigationControl(solutionId, robotId));
  const [showMapPoints, setShowMapPoints] = useState(true);
  const state = useSyncExternalStore(control.subscribe, control.read);
  const hasMap = useSyncExternalStore(watchMap, mapVisible);
  useLayoutEffect(control.attach, [control]);
  useLayoutEffect(() => control.setContext(attempt, visible), [control, attempt, visible]);
  const show = visible && hasMap && !!attempt;
  const disabledReason = control.disabledReason(show);
  const points = state.snapshot?.points ?? noPoints;
  const map: NavigationMapProps = {
    points: show && showMapPoints ? points : noPoints,
    version: state.snapshot?.pointsVersion ?? "",
    checkedIds: state.checkedIds,
    focusedId: state.focusedId,
    active: control.active,
    targetId: control.active ? (state.status?.target?.id ?? null) : null,
    onFocus: control.selectOnMap,
    disabledReason: state.stale ? "Refresh map points." : "Loading map points...",
    disabled: state.loading || state.stale,
  };
  return {
    ...state,
    map,
    points,
    control,
    showMapPoints,
    setShowMapPoints,
    connected: !!attempt,
    startReason: disabledReason || validate(state),
  };
}

export type NavigationPanelModel = ReturnType<typeof useNavigationControl>;
