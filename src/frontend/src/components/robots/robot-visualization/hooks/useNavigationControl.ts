import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "../../../../api/client.js";
import {
  navigationApi,
  type Lease,
  type NavigationMode,
  type NavigationPoint,
  type NavigationPoints,
  type NavigationStatus,
} from "../../../../api/navigationApi.js";
import { subscribeNavigation } from "../../../../api/sseClient.js";
import { latestDataStore } from "../state/latestDataStore";
import { TOPICS_BY_WS } from "../config/topics";
import type { Pose2f } from "../types/dds";
import { connectionManager } from "../state/connectionManager";
import { createPageInstanceId } from "./useVisualizationConnection";
import { reportStopRisk } from "../state/navigationAlerts";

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
  confirmed: boolean;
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
  confirmed: false,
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
    const active = ["Starting", "Running", "Stopping", "Unconfirmed"].includes(status.state);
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

function validate({ mode, rounds, checkedIds, focusedId }: PanelState) {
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
  private page = "";
  private lease: Lease | null = null;
  private request = 0;
  private sketchId?: string;
  private poseExpiry?: number;
  private sync = 0;
  private online = false;
  private timer?: number;
  private renewing?: Lease;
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
  edit = (patch: Partial<Pick<PanelState, "focusedId" | "checkedIds" | "mode" | "rounds">>) =>
    this.update({ ...patch, confirmed: false });
  confirmLive = (confirmed: boolean) => this.update({ confirmed });
  selectOnMap = (focusedId: string) => {
    this.update({ confirmed: false, focusedId, mode: "single", focusRequest: this.state.focusRequest + 1 });
  };

  get active() {
    return ["Starting", "Running", "Stopping", "Unconfirmed"].includes(this.state.status?.state ?? "");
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

  private accept = (status: NavigationStatus) => {
    if (!this.validStatus(status, this.state.status?.revision ?? 0)) return;
    const { snapshot } = this.state;
    this.update({ status });
    if (!this.active || status.state === "Unconfirmed") this.releaseLease();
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

  private invalidateMap() {
    this.request++;
    this.update({
      confirmed: false,
      snapshot: null,
      checkedIds: [],
      focusedId: null,
      loading: false,
      stale: false,
      error: mapError,
    });
    if (this.lease || this.state.submitting) this.revoke();
  }

  private synchronize = async () => {
    const sync = ++this.sync;
    const baseline = this.state.status?.revision ?? 0;
    this.update({ ready: false });
    try {
      const status = await this.api.status();
      if (sync !== this.sync) return;
      this.acceptSnapshot(status, baseline);
      this.update({ ready: this.online });
    } catch (error) {
      if (sync !== this.sync) return;
      this.update({ error: message(error) });
      if (this.lease || this.state.submitting) this.revoke();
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
        if (type === "navigation.status") this.accept(data as unknown as NavigationStatus);
      },
      () => {
        this.online = true;
        if (this.state.enabled || this.active) void this.synchronize();
      },
      () => {
        this.online = false;
        this.sync++;
        this.update({ ready: false });
        if (this.lease || this.state.submitting) this.revoke();
      },
    );
    const disconnect = connectionManager.onStatus((status) => {
      if (status.state !== "connected") this.off();
    });
    window.addEventListener("pagehide", this.off, true);
    return () => {
      this.off();
      unsubscribePose();
      disconnect();
      unsubscribe();
      window.removeEventListener("pagehide", this.off, true);
    };
  };

  setContext(attempt: string, visible: boolean) {
    if (attempt !== this.attempt) this.off();
    this.attempt = attempt;
    this.visible = visible;
  }

  toggle = () => {
    if (this.state.enabled) return this.off();
    if (!this.attempt || connectionManager.getStatus().state !== "connected") return;
    this.page = createPageInstanceId();
    this.sketchId = currentSketch();
    this.update({ enabled: true });
    this.observePose();
    void this.refresh();
  };

  off = () => {
    if (!this.state.enabled) return;
    window.clearTimeout(this.poseExpiry);
    this.request++;
    this.sync++;
    this.revoke();
    this.update({ ...empty, status: this.state.status });
  };

  private releaseLease() {
    this.lease = null;
    window.clearInterval(this.timer);
  }

  private revoke() {
    // Invalidate even a create whose response (and lease) has not arrived yet.
    const page = this.page;
    const risk = !!this.lease || this.state.submitting;
    const revision = this.state.status?.revision;
    const nextPage = createPageInstanceId();
    this.page = nextPage;
    this.releaseLease();
    this.update({ confirmed: false, submitting: false, stopping: risk });
    void this.api
      .revoke(page)
      .then((status) => {
        this.accept(status);
        if (risk && (status.state === "Unconfirmed" || (!this.online && status.state === "Stopping"))) {
          reportStopRisk(status);
        }
      })
      .catch(() => {
        // Feedback may have advanced while the revoke was in flight.
        const current = this.state.status;
        if (risk && current && (this.active || current.revision === revision)) reportStopRisk(current);
      })
      .finally(() => {
        if (this.page === nextPage && this.state.stopping && !this.lease) this.update({ stopping: false });
      });
  }

  refresh = async () => {
    if (!this.state.enabled) return;
    const request = ++this.request;
    const sync = this.sync;
    const baseline = this.state.status?.revision ?? 0;
    this.update({ confirmed: false, loading: true, error: "" });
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
  };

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
    if (this.active && !this.lease) return "Read only. Another page controls this robot.";
    if (!snapshot.canControl || (!status?.canControl && !status?.live))
      return "Read only. Reconnect to a registered robot to enable control.";
    if (status.live) {
      const invalid = validate(this.state);
      if (invalid) return invalid;
      if (!this.state.confirmed) return "Confirm the on-site checks before starting.";
    }
    return "";
  }

  private heartbeat = async () => {
    const lease = this.lease;
    if (
      !lease ||
      this.renewing === lease ||
      this.state.stopping ||
      (this.state.status?.state === "Stopping" && !this.state.status.pendingTaskId)
    )
      return;
    this.renewing = lease;
    try {
      const status = await this.api.heartbeat(this.page, lease);
      if (lease === this.lease) this.accept(status);
    } catch (error) {
      if (lease !== this.lease) return;
      this.revoke();
      this.update({ error: message(error) });
    } finally {
      if (this.renewing === lease) this.renewing = undefined;
    }
  };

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
    const page = this.page;
    this.update({ confirmed: false, submitting: true, error: "" });
    try {
      const { controlEpoch, leaseToken, ...status } = await this.api.create({
        pageInstanceId: page,
        visualizationPageInstanceId: this.attempt,
        requestId: createPageInstanceId(),
        expectedTaskId: this.active ? draft.status!.taskId : null,
        ...this.lease,
        ...(draft.status?.live && { confirmLiveMotion: draft.confirmed }),
        pointsVersion: draft.snapshot.pointsVersion,
        pointIds,
        mode,
        ...(mode === "loop" ? { rounds: Number(draft.rounds) } : {}),
      });
      if (page !== this.page) return;
      this.accept(status);
      if (page !== this.page) return;
      this.releaseLease();
      const current = this.state.status;
      if (
        this.active &&
        current?.state !== "Unconfirmed" &&
        (current?.taskId === status.taskId || current?.taskId === status.pendingTaskId)
      ) {
        this.lease = { controlEpoch, leaseToken };
        this.timer = window.setInterval(this.heartbeat, 2000);
      }
    } catch (error) {
      if (page !== this.page) return;
      this.update({ error: message(error), stale: error instanceof ApiError && error.code === "POINTS_STALE" });
      if (!(error instanceof ApiError) || error.status >= 500 || error.status === 408) this.revoke();
      void this.synchronize();
    } finally {
      if (page === this.page) this.update({ submitting: false });
    }
  };

  get canStop() {
    const { status, stopping, submitting } = this.state;
    if (stopping || (status?.state === "Stopping" && !status.pendingTaskId && !submitting)) return false;
    return submitting || (!!this.lease && this.active);
  }

  verify = async () => {
    const { status, stopping } = this.state;
    if (stopping || status?.state !== "Unconfirmed" || status.observer || !status.taskId) return;
    this.update({ stopping: true });
    try {
      this.accept(await this.api.verify(status.taskId));
    } catch {
      await this.synchronize();
    } finally {
      this.update({ stopping: false });
    }
  };

  stop = async () => {
    if (!this.canStop) return;
    const { status, submitting } = this.state;
    if (submitting || !status?.taskId || !this.lease) return this.revoke();
    const page = this.page;
    // A stalled stop must not keep the robot's fallback lease alive.
    window.clearInterval(this.timer);
    this.update({ stopping: true });
    try {
      this.accept(await this.api.stop(page, this.lease, status.taskId, createPageInstanceId()));
    } catch (error) {
      if (page !== this.page) return;
      this.update({ error: message(error) });
      this.revoke();
    } finally {
      if (page === this.page) this.update({ stopping: false });
    }
  };
}

export function useNavigationControl(solutionId: string, robotId: string, attempt: string, visible: boolean) {
  const [control] = useState(() => new NavigationControl(solutionId, robotId));
  const state = useSyncExternalStore(control.subscribe, control.read);
  const hasMap = useSyncExternalStore(watchMap, mapVisible);
  useLayoutEffect(control.attach, [control]);
  useLayoutEffect(() => control.setContext(attempt, visible), [control, attempt, visible]);
  const show = visible && hasMap && !!attempt;
  const disabledReason = control.disabledReason(show);
  const points = state.snapshot?.points ?? noPoints;
  const map: NavigationMapProps = {
    points: show ? points : noPoints,
    version: state.snapshot?.pointsVersion ?? "",
    checkedIds: state.checkedIds,
    focusedId: state.focusedId,
    active: control.active,
    targetId: control.active ? (state.status?.target?.id ?? null) : null,
    onFocus: control.selectOnMap,
    disabledReason: state.stale ? "Refresh map points." : "Loading map points...",
    disabled: state.loading || state.stale,
  };
  return { ...state, map, points, control, connected: !!attempt, startReason: disabledReason || validate(state) };
}

export type NavigationPanelModel = ReturnType<typeof useNavigationControl>;
