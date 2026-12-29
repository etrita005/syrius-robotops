import { createServer } from 'node:net';
import { deviceLockPort } from '../../navigation/liveView.js';
import { actionFailure, diagnose, safeReason, type Failure } from './diagnostics.js';
import { approach, chargerRadiusMeters, checkStaging, near } from './approach.js';
import {
  SiteObjects,
  chargerInfo,
  carrierAction,
  type SiteObject,
  type CarrierAction,
  type CarrierWrite,
} from './siteObjects.js';
import { randomUUID } from 'node:crypto';
import { createLogger } from '../../logger/index.js';
import { digest, NavigationError, readPoints, safeTarget, sameMap, type Snapshot } from './points.js';
import type { Action, Binding, DeviceEvent, LiveView, NavigationAdapter, Point, ReceivedPose } from './types.js';
import type { PendingStore, Scope } from './pending.js';

const log = createLogger('NavigationController');
type Mode = 'single' | 'loop' | 'random';
type State =
  | 'Idle'
  | 'Retrying'
  | 'ApplyingCarrier'
  | 'Starting'
  | 'Running'
  | 'Stopping'
  | 'Unconfirmed'
  | 'Stopped'
  | 'Completed'
  | 'Failed';
type Plan = {
  chargers: Point[];
  retryCount: number;
  links: Map<string, SiteObject>;
  id: string;
  points: Point[];
  mode: Mode;
  rounds: number;
  round: number;
  cursor: number;
};
export type Approval = { view: LiveView; snapshot: Snapshot };
export type Body = Record<string, unknown>;
export type Clock = { now(): number; monotonic(): number; schedule(ms: number, fn: () => void): () => void };
const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  schedule(ms, fn) {
    const timer = setTimeout(fn, ms);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

function requireInput(ok: unknown): asserts ok {
  if (!ok) throw new NavigationError(422, 'INVALID_INPUT');
}
function identifier(value: unknown): string {
  requireInput(typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value));
  return value;
}
function scopeKey(scope: Scope, page: string) {
  return JSON.stringify([scope.solutionId, scope.robotId, page]);
}
function phaseName(action?: Action) {
  if (!action) return 'Navigate';
  switch (action.kind) {
    case 'lift':
      return action.direction === 'TOP' ? 'Lift' : 'Unlift';
    case 'dock_to_cage':
      return 'Dock';
    case 'undock_from_cage':
      return 'Undock';
    case 'dock_to_charger':
      return 'Dock to charge';
    case 'undock_from_charging_station':
      return 'Undock from charge';
  }
}
function planMatches(snapshot: Snapshot, ...plans: (Plan | undefined)[]) {
  const byId = new Map(snapshot.points.map((point) => [point.id, point]));
  return plans.every(
    (plan) =>
      !plan ||
      [...plan.points, ...plan.chargers].every((point) => {
        const current = byId.get(point.id);
        return current?.x === point.x && current.y === point.y;
      }),
  );
}

function freezePlan(body: Body, snapshot: Snapshot, random: () => number): Plan {
  const { mode, pointIds } = body;
  requireInput(mode === 'single' || mode === 'loop' || mode === 'random');
  requireInput(Array.isArray(pointIds) && (mode === 'single' ? pointIds.length === 1 : pointIds.length >= 2));
  const ids = new Set(pointIds);
  requireInput(ids.size === pointIds.length);
  const points = snapshot.points.filter((point) => ids.has(point.id));
  requireInput(points.length === ids.size && points.every((p) => safeTarget(p.name)));
  const rounds = body.rounds === undefined ? 1 : body.rounds;
  requireInput(
    (mode === 'loop' || body.rounds === undefined) &&
      typeof rounds === 'number' &&
      Number.isSafeInteger(rounds) &&
      rounds >= 0,
  );
  if (mode === 'random') {
    for (let i = points.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [points[i], points[j]] = [points[j], points[i]];
    }
  }
  const retryCount = body.retryCount === undefined ? 3 : body.retryCount;
  requireInput(typeof retryCount === 'number' && Number.isInteger(retryCount) && retryCount >= 0 && retryCount <= 10);
  return { retryCount, chargers: [], links: new Map(), id: randomUUID(), points, mode, rounds, round: 1, cursor: 0 };
}

// Commands mutate synchronously. Every asynchronous completion is fenced by the
// current segment or stop attempt, so cancellation never waits behind planning.
export class NavigationController {
  private state: State = 'Idle';
  private plan?: Plan;
  private candidate?: Plan;
  private taskOwner?: Scope;
  private submission?: string;
  private segment?: string;
  private behavior?: string;
  private action?: Action;
  private dock?: Action;
  private departure?: Point;
  private unloading?: string;
  private phase = 'Navigate';
  private get retries() {
    if (this.phase === 'Set carrier' || this.phase === 'Clear carrier' || this.action?.kind === 'lift') return 0;
    return this.action ? 3 : (this.plan?.retryCount ?? 3);
  }
  private settled = false;
  private distance: number | null = null;
  private reason: string | null = null;
  private error: string | null = null;
  private snapshot?: Snapshot;
  private refresh = 0;
  private stale = true;
  private stopped = false;
  private onStopped?: () => void;
  private attempt = 0;
  private attemptNumber = 1;
  private failures: Failure[] = [];
  private retryAt?: number;
  private retryTimer?: () => void;
  private write?: CarrierWrite;
  private writing = false;
  private manualRequests = new Map<string, { signature: string; response: Promise<CarrierWrite> }>();
  private writingItem?: string;
  private stopTimer?: () => void;
  private stopDeadline?: number;
  private guardTimer?: () => void;
  private readonly revoked = new Set<string>();
  private readonly requests = new Map<string, { signature: string; response: object }>();
  private readonly unsubscribe: () => void;
  private recovered?: Scope;
  private revision = Date.now() * 1000;

  constructor(
    readonly key: string,
    readonly device: NavigationAdapter,
    private binding: Binding | null,
    private readonly motion: boolean,
    private readonly store: PendingStore,
    private readonly publish: () => void,
    private readonly random = Math.random,
    private readonly time = clock,
    priorRevision = 0,
    private readonly catalog = new SiteObjects(),
  ) {
    const last = catalog.lastWrite(key);
    this.write = last?.state === 'sending' ? { ...last, state: 'unknown' } : last;
    this.revision = Math.max(this.revision, priorRevision + 1);
    this.unsubscribe = device.subscribe((event) => this.event(event));
    const pending = store.records.get(key);
    if (pending) {
      this.recovered = { solutionId: pending.solutionId, robotId: pending.robotId };
      this.plan = {
        retryCount: 0,
        chargers: [],
        links: new Map(),
        id: pending.taskId,
        mode: 'single',
        points: [pending.target],
        round: 1,
        rounds: 1,
        cursor: 0,
      };
      this.behavior = pending.behaviorId;
      this.phase = pending.phase ?? 'Navigate';
      this.state = 'Unconfirmed';
      this.reason = this.error = 'RECOVERY_REQUIRED';
      void this.check(pending.behaviorId, this.attempt);
    }
  }

  private get active() {
    return ['Running', 'Starting', 'Retrying', 'ApplyingCarrier'].includes(this.state);
  }
  private get allowed() {
    return this.motion && !this.stopped && !!this.binding && this.device.allowed();
  }
  private get target() {
    return this.plan?.points[this.plan.cursor] ?? null;
  }
  get owner(): Scope | undefined {
    return this.taskOwner ?? this.recovered;
  }

  status(scope: Scope) {
    const plan = this.plan;
    const owner = this.owner;
    return {
      solutionId: scope.solutionId,
      robotId: scope.robotId,
      revision: this.revision,
      state: this.state,
      observer: !!owner && (owner.solutionId !== scope.solutionId || owner.robotId !== scope.robotId),
      taskId: plan?.id ?? null,
      pendingTaskId: this.candidate?.id ?? null,
      mode: plan?.mode ?? null,
      target: this.target,
      phase: this.phase,
      retryCount: this.retries,
      attemptNumber: this.attemptNumber,
      failures: [...this.failures],
      retryAt: this.retryAt ?? null,
      arrivalObject: this.target && plan?.links.get(this.target.id)?.name,
      carrierWrite: this.write,
      carrierBusy: this.writing,
      usedObjectIds: [...this.usedObjectIds()],
      pendingTarget: this.candidate?.points[0] ?? null,
      index: plan ? plan.cursor + 1 : 0,
      count: plan?.points.length ?? 0,
      round: plan?.round ?? 0,
      rounds: plan?.rounds ?? null,
      distanceRemaining: this.distance,
      reason: this.reason,
      errorCode: this.error,
      canControl: this.allowed,
      ...(this.device.begin && { live: true }),
      vectorId: this.binding?.vectorId ?? null,
      mapRevision: this.binding?.mapRevision ?? null,
    };
  }

  private update(state: State, reason: string | null = null, error: string | null = null) {
    if (this.stopped) return;
    if (state !== this.state)
      log.info(
        { state, previous: this.state, taskId: this.plan?.id, segmentId: this.segment, reason },
        'Navigation transition',
      );
    const changed = state !== this.state;
    this.state = state;
    this.reason = reason;
    this.error = error;
    if (state !== 'Running') this.guardTimer?.();
    if (changed && (state === 'Failed' || state === 'Stopped' || state === 'Completed')) this.device.end?.();
    this.revision++;
    this.publish();
    if (state !== 'Stopping' && !this.active) this.onStopped?.();
  }

  changeMap(binding: Binding | null) {
    if (sameMap(binding, this.binding)) return;
    this.refresh++;
    this.invalidateMap(binding);
  }

  private invalidateMap(binding: Binding | null) {
    this.snapshot = undefined;
    this.stale = true;
    this.binding = binding;
    if (this.active || this.candidate) this.halt('MAP_CHANGED');
    else if (this.state === 'Stopping' || this.state === 'Unconfirmed' || this.state === 'Failed')
      this.update(this.state, this.reason, this.error);
    else if (!binding) this.update(this.state, 'MAP_UNVERIFIED', 'MAP_UNVERIFIED');
    else this.update(this.state);
  }

  async points() {
    const request = ++this.refresh;
    this.stale = true;
    try {
      const next = await readPoints(this.device, this.key, (binding) => {
        if (request !== this.refresh) throw new NavigationError(409, 'SUPERSEDED');
        // A changed map invalidates motion even if fetching its first page fails.
        if (!sameMap(binding, this.binding)) this.invalidateMap(binding);
      });
      if (request !== this.refresh) throw new NavigationError(409, 'SUPERSEDED');
      this.snapshot = next;
      this.stale = false;
      if ((this.active || this.candidate) && !planMatches(next, this.plan, this.candidate)) this.halt('POINTS_CHANGED');
      const { vectorId, mapRevision, frame, unit } = next.binding;
      return {
        vectorId,
        mapRevision,
        frame,
        unit,
        points: next.points,
        warnings: next.warnings,
        pointsVersion: next.pointsVersion,
        canControl: this.allowed,
        reason: this.allowed ? null : 'MOTION_DISABLED',
      };
    } catch (error) {
      if (request === this.refresh && error instanceof NavigationError && error.code === 'MAP_UNVERIFIED')
        this.changeMap(null);
      if (error instanceof NavigationError) throw error;
      throw new NavigationError(503, 'POINTS_REFRESH_FAILED');
    }
  }

  get currentSnapshot() {
    return this.stale ? undefined : this.snapshot;
  }
  private usedObjectIds() {
    const ids = new Set<string>();
    if (this.writing && this.writingItem) ids.add(this.writingItem);
    const current = this.active || this.state === 'Stopping' || this.state === 'Unconfirmed' ? this.plan : undefined;
    for (const plan of [current, this.candidate]) {
      if (plan) for (const item of plan.links.values()) ids.add(item.id);
    }
    return ids;
  }
  uses(id: string) {
    return this.usedObjectIds().has(id);
  }

  ownsScope(scope: Scope) {
    return this.owner?.solutionId === scope.solutionId && this.owner.robotId === scope.robotId;
  }

  private monitor(segment: string) {
    this.guardTimer = this.time.schedule(2000, () => {
      if (this.stopped || this.segment !== segment || this.state !== 'Running') return;
      if (!this.allowed) return this.halt('MOTION_DISABLED');
      if (this.validPlan()) this.monitor(segment);
    });
  }

  // Only explicit cancellation of an in-flight submission fences its late arrival.
  revoke(scope: Scope, page: unknown) {
    const key = scopeKey(scope, identifier(page));
    this.revoked.add(key);
    if (key === this.submission) this.halt('STOP_REQUESTED');
    return this.status(scope);
  }

  command(scope: Scope, action: 'tasks' | 'stop', body: Body, approval?: Approval) {
    const page = identifier(body.pageInstanceId);
    const request = JSON.stringify([scopeKey(scope, page), identifier(body.requestId)]);
    const signature = digest([action, Object.entries(body).sort(([a], [b]) => a.localeCompare(b))]);
    const previous = this.requests.get(request);
    if (previous) {
      if (previous.signature !== signature) throw new NavigationError(409, 'REQUEST_CONFLICT');
      return previous.response;
    }
    let response: object;
    if (action === 'stop') {
      if (!this.ownsScope(scope)) throw new NavigationError(403, 'NOT_OWNER');
      if (!body.taskId || (body.taskId !== this.plan?.id && body.taskId !== this.candidate?.id))
        throw new NavigationError(409, 'TASK_CONFLICT');
      if (this.state === 'Unconfirmed') this.verify(body.taskId);
      else this.halt('STOP_REQUESTED');
      response = this.status(scope);
    } else {
      const visual =
        body.visualizationPageInstanceId === undefined
          ? undefined
          : identifier(body.visualizationPageInstanceId).toLowerCase();
      if (this.device.begin ? !approval || !this.motion || this.stopped || !visual : !this.allowed)
        throw new NavigationError(403, 'MOTION_DISABLED');
      if (this.revoked.has(scopeKey(scope, page))) throw new NavigationError(409, 'PAGE_CLOSED');
      if (this.writing || this.state === 'ApplyingCarrier' || this.write?.state === 'unknown')
        throw new NavigationError(409, 'CARRIER_WRITE_UNRESOLVED');
      if (this.state === 'Stopping' || this.state === 'Unconfirmed') throw new NavigationError(409, 'BUSY');
      if (body.expectedTaskId !== (this.active ? this.plan?.id : null)) throw new NavigationError(409, 'TASK_CONFLICT');
      if (this.active) {
        if (!this.ownsScope(scope)) throw new NavigationError(403, 'NOT_OWNER');
        if (approval && !sameMap(approval.snapshot.binding, this.binding))
          throw new NavigationError(409, 'MAP_CHANGED');
      }
      const snapshot = approval?.snapshot ?? this.snapshot;
      if ((!approval && this.stale) || !snapshot || body.pointsVersion !== snapshot.pointsVersion)
        throw new NavigationError(409, 'POINTS_STALE');
      const plan = freezePlan(body, snapshot, this.random);
      plan.links = this.catalog.freeze(scope, snapshot, plan.points, body.bindingsVersion);
      plan.chargers = snapshot.points.filter((p) => plan.links.get(p.id)?.kind === 'charger');
      if (this.device.matchesPlan?.([...plan.points, ...plan.chargers]) === false) {
        this.stale = true;
        throw new NavigationError(409, 'POINTS_STALE');
      }
      if (approval) {
        if (!this.active) this.device.begin!(approval.view, (reason) => this.halt(reason));
        this.binding = snapshot.binding;
        this.snapshot = snapshot;
        this.stale = false;
      }
      this.taskOwner = { ...scope };
      this.submission = scopeKey(scope, page);
      if (this.active) this.halt('REPLACED', plan);
      else this.start(plan);
      response = { ...this.status(scope), acceptedTaskId: plan.id };
    }
    this.requests.set(request, { signature, response });
    return response;
  }

  private start(plan: Plan, retry = false, action?: Action, staging?: [number, number]) {
    if (!retry) {
      this.failures = [];
      this.attemptNumber = 1;
      this.action = action;
      this.phase = phaseName(action);
      if (!action) {
        this.dock = undefined;
        this.unloading = undefined;
        this.departure = undefined;
      }
    }
    this.retryAt = undefined;
    this.plan = plan;
    this.distance = null;
    this.segment = randomUUID();
    this.update('Starting');
    void this.prepare(this.segment, plan.points[plan.cursor], staging);
  }
  private freshPose(pose: ReceivedPose) {
    const age = this.time.monotonic() - pose.receivedAt;
    return Number.isFinite(pose.receivedAt) && age >= 0 && age <= 2000;
  }
  private checkPose(pose: ReceivedPose) {
    if (
      ![pose.x, pose.y, pose.timestamp, pose.yaw ?? 0].every(Number.isFinite) ||
      pose.timestamp <= 0 ||
      !this.freshPose(pose)
    )
      throw new NavigationError(503, 'POSE_INVALID');
  }
  inspectPoints(snapshot: Snapshot) {
    if (!this.active && !this.candidate) return;
    if (!sameMap(snapshot.binding, this.binding)) this.halt('MAP_CHANGED');
    else if (!planMatches(snapshot, this.plan, this.candidate)) this.halt('POINTS_CHANGED');
  }
  private validPlan() {
    if (
      this.device.matchesPlan?.([...this.plan!.points, ...this.plan!.chargers]) !== false &&
      (!this.candidate || this.device.matchesPlan?.([...this.candidate.points, ...this.candidate.chargers]) !== false)
    )
      return true;
    this.stale = true;
    this.halt('POINTS_CHANGED');
    return false;
  }
  private async prepare(segment: string, target: Point, staging?: [number, number]) {
    let stage = 'precheck';
    try {
      const map = await this.device.map();
      if (this.segment !== segment || !this.validPlan()) return;
      if (!sameMap(map, this.binding)) return this.changeMap(null);
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      if ((await this.device.active()) !== null) throw new NavigationError(409, 'EXTERNAL_BEHAVIOR');
      if (this.segment !== segment) return;
      stage = 'pose';
      const pose = await this.device.pose();
      if (this.segment !== segment) return;
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      this.checkPose(pose);
      if (staging) checkStaging(pose, staging);
      const plan = this.plan!;
      let route = '';
      if (this.action?.kind === 'undock_from_charging_station') {
        const nearby = plan.chargers.filter((p) => near(pose, p));
        if (nearby.length !== 1 || nearby[0].id !== this.departure?.id)
          return this.fail('departure', 'CHARGER_POSITION_CHANGED');
      }
      if (!this.action) {
        const docks = plan.chargers.filter((point) => near(pose, point));
        if (docks.length > 1) throw new NavigationError(409, 'MULTIPLE_CHARGERS_NEARBY');
        if (docks.length) {
          this.departure = docks[0];
          return this.start(plan, false, {
            kind: 'undock_from_charging_station',
            info: chargerInfo(plan.links.get(docks[0].id)!),
          });
        }
        stage = 'planning';
        route = await this.device.plan(map!.vectorId, pose, target);
        if (this.segment !== segment) return;
        if (!route?.trim()) throw new NavigationError(503, 'EMPTY_ROUTE');
        const item = plan.links.get(target.id);
        if (item?.kind === 'charger' || (item?.kind === 'carrier' && item.perceptionWkt.trim())) {
          const trimmed = approach(route, pose, target);
          this.dock = {
            kind: item.kind === 'charger' ? 'dock_to_charger' : 'dock_to_cage',
            info: item.kind === 'charger' ? chargerInfo(item) : carrierAction(item).payload,
            referenceRoute: trimmed.dockRoute,
            x: target.x,
            y: target.y,
            yaw: trimmed.yaw,
          };
          if (!trimmed.route) {
            this.checkPose(pose);
            return this.start(plan, false, this.dock, trimmed.staging);
          }
          route = trimmed.route;
        }
      }
      stage = 'precheck';
      // Adapters without a synchronous point index must re-read the full
      // binding and plan before each leg, including a promoted replacement.
      if (!this.device.matchesPlan) {
        const snapshot = await readPoints(this.device, this.key);
        if (this.segment !== segment) return;
        if (!sameMap(snapshot.binding, this.binding)) return this.changeMap(null);
        if (!planMatches(snapshot, this.plan)) {
          this.stale = true;
          return this.halt('POINTS_CHANGED');
        }
      }
      const [latest, active] = await Promise.all([this.device.map(), this.device.active()]);
      if (this.segment !== segment || !this.validPlan()) return;
      if (!sameMap(map, latest)) return this.changeMap(null);
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      if (active !== null) throw new NavigationError(409, 'EXTERNAL_BEHAVIOR');
      this.checkPose(pose);
      const behaviorId = randomUUID();
      const { robotId, solutionId } = this.taskOwner!;
      this.store.save({
        robotId,
        solutionId,
        behaviorId,
        taskId: plan.id,
        target,
        deviceKey: this.key,
        phase: this.phase,
      });
      // A slow durable write must not make an old pose fresh.
      if (!this.allowed || !this.freshPose(pose)) {
        this.store.clear(this.key);
        return this.halt('PRECONDITION_EXPIRED');
      }
      this.behavior = behaviorId;
      this.settled = false;
      try {
        await this.device.send(behaviorId, route, target, this.action);
      } catch (error) {
        if (this.stopped || this.behavior !== behaviorId) return;
        if (error instanceof NavigationError && error.code === 'VRS_NOT_READY') {
          this.candidate = undefined;
          if (this.clearBehavior()) this.fail('dispatch', error.code);
          return;
        }
        if (this.active) this.halt('SEND_UNKNOWN');
        if (this.state === 'Stopping') this.uncertain(this.attempt, 'SEND_UNKNOWN');
        return;
      }
      if (this.stopped || this.behavior !== behaviorId) return;
      this.settled = true;
      // While stopping, only the cancellation path may initiate verification.
      if (this.segment === segment && (this.state === 'Starting' || this.state === 'Running')) {
        this.update('Running');
        this.monitor(segment);
      }
    } catch (error) {
      if (this.segment !== segment) return;
      if (this.behavior) return this.halt('SEND_UNKNOWN');
      this.segment = undefined;
      const code = error instanceof NavigationError ? error.code : 'DEVICE_UNAVAILABLE';
      this.fail(stage, code);
    }
  }

  private event(event: DeviceEvent) {
    if (!this.behavior || event.behaviorId !== this.behavior || this.stopped) return;
    if ((this.active || this.candidate) && !this.allowed) this.halt('MOTION_DISABLED');
    if (event.type === 'disconnect') {
      this.halt('DISCONNECTED');
      this.uncertain(this.attempt, 'DISCONNECTED');
    } else if (event.type === 'feedback') {
      // A request that was queued at cancellation can become active later.
      if (this.device.begin && !this.settled && this.state === 'Unconfirmed') {
        this.settled = true;
        return this.verify(this.plan!.id);
      }
      if (!this.active || !this.validPlan()) return;
      const d = event.distanceRemaining;
      this.distance = d !== null && Number.isFinite(d) && d >= 0 ? d : null;
      this.update('Running');
    } else if (event.type === 'result') {
      if (!Number.isInteger(event.errorCode)) return this.halt('INVALID_RESULT');
      if (!this.active) return this.confirm();
      if (!this.clearBehavior()) return;
      const plan = this.plan!;
      if (event.errorCode === 9004) return this.update('Stopped', 'NAVIGATION_CANCELED');
      if (!(event.success ?? event.errorCode === 0))
        return this.fail(
          this.action ? this.phase : 'navigation',
          String(event.errorCode),
          event.message,
          !!this.action && this.action.kind !== 'lift',
        );
      if (!this.validPlan()) return;
      try {
        const action = this.action;
        const object = plan.links.get(this.target!.id);
        if (action?.kind === 'undock_from_charging_station') return void this.verifyDeparture(plan);
        if (action?.kind === 'dock_to_charger' || action?.kind === 'undock_from_cage') return this.advance(plan);
        if (action?.kind === 'dock_to_cage') return this.start(plan, false, { kind: 'lift', direction: 'TOP' });
        if (!action && this.dock) return this.start(plan, false, this.dock);
        if (object?.kind !== 'carrier') return this.advance(plan);
        if (!action && object.id === 'builtin:empty') {
          this.unloading = this.catalog.loaded(this.key);
          if (this.unloading) return this.start(plan, false, { kind: 'lift', direction: 'BOTTOM' });
        }
        void this.arrive(plan, carrierAction(object));
      } catch (error) {
        this.fail('arrival', error instanceof NavigationError ? error.code : 'CARRIER_STATE_UNAVAILABLE');
      }
    }
  }

  private async verifyDeparture(plan: Plan) {
    const segment = (this.segment = randomUUID());
    const finished = this.time.monotonic();
    this.phase = 'Verify departure';
    this.update('Starting');
    try {
      // Open a new subscription only after the departure result.
      const pose = await this.device.pose();
      if (this.segment !== segment) return;
      this.checkPose(pose);
      if (pose.receivedAt < finished) throw new NavigationError(503, 'POSE_INVALID');
      if (!this.allowed) return this.halt('MOTION_DISABLED');
      if (near(pose, this.departure!)) {
        this.phase = 'Undock from charge';
        return this.fail(
          this.phase,
          'STILL_AT_CHARGER',
          `Robot remains within ${chargerRadiusMeters.toFixed(1)} m of the charger`,
          true,
        );
      }
      if (plan.chargers.some((p) => near(pose, p))) return this.fail('departure', 'MULTIPLE_CHARGERS_NEARBY');
      this.start(plan);
    } catch {
      if (this.segment === segment) this.fail('departure', 'CHARGER_DEPARTURE_UNVERIFIED');
    }
  }

  private fail(stage: string, code: string, detail?: string, actionRetry = false) {
    const plan = this.plan!,
      target = this.target!;
    const diagnosis = diagnose(code, detail);
    const message =
      this.action && stage === this.phase && !safeReason(detail) ? actionFailure(this.action, code) : diagnosis.message;
    const retryable =
      actionRetry || (!this.action && diagnosis.retryable && ['planning', 'navigation'].includes(stage));
    const source =
      code === 'STILL_AT_CHARGER'
        ? 'Studio'
        : stage === 'planning'
          ? 'Marie'
          : stage === this.phase || ['arrival', 'navigation', 'dispatch'].includes(stage)
            ? 'VRS'
            : 'Studio';
    this.failures.push({
      stage,
      code,
      source,
      message,
      retryable,
      at: this.time.now(),
      pointId: target.id,
      pointName: target.name,
      round: plan.round,
      cursor: plan.cursor,
      attemptNumber: this.attemptNumber,
    });
    this.distance = null;
    if (!retryable || this.attemptNumber > this.retries || !this.allowed)
      return this.update('Failed', stage === 'navigation' ? 'NAVIGATION_FAILED' : code, code);
    const delay = Math.min(4000, 1000 * 2 ** (this.attemptNumber - 1));
    this.retryAt = this.time.now() + delay;
    const segment = (this.segment = randomUUID());
    this.retryTimer = this.time.schedule(delay, () => {
      if (
        this.stopped ||
        this.segment !== segment ||
        this.state !== 'Retrying' ||
        this.plan !== plan ||
        !this.validPlan()
      )
        return;
      if (!this.allowed) return this.halt('MOTION_DISABLED');
      this.attemptNumber++;
      this.start(plan, true);
    });
    this.update('Retrying', message === code ? code : 'RETRY_PENDING', code);
  }
  private advance(plan: Plan) {
    if (plan.cursor + 1 < plan.points.length) plan.cursor++;
    else if (!plan.rounds || plan.round < plan.rounds) {
      plan.round++;
      plan.cursor = 0;
    } else return this.update('Completed');
    this.start(plan);
  }

  private async writeCarrier(action: CarrierAction, operationId: string) {
    if (!this.device.setCarrier) throw new NavigationError(503, 'CARRIER_UNAVAILABLE');
    const { objectId, name, type, payload } = action;
    const write: CarrierWrite = { operationId, objectId, name, type, state: 'sending', at: this.time.now() };
    this.catalog.record(this.key, write);
    this.write = write;
    this.update(this.state, this.reason, this.error);
    let result: CarrierWrite;
    try {
      const response = await this.device.setCarrier(payload);
      result = { ...write, state: response.successful ? 'accepted' : 'rejected', reason: safeReason(response.reason) };
    } catch {
      result = {
        ...write,
        state: 'unknown',
        reason: 'VRS write unconfirmed. Verify the robot before setting or clearing again.',
      };
    }
    try {
      this.catalog.record(this.key, result, payload);
    } catch {
      result = { ...write, state: 'unknown', reason: 'Cannot persist the carrier result.' };
    }
    this.write = result;
    return result;
  }

  private async arrive(plan: Plan, action: CarrierAction) {
    this.distance = null;
    this.phase = action.type === 'empty' ? 'Clear carrier' : 'Set carrier';
    this.action = undefined;
    this.attemptNumber = 1;
    this.failures = [];
    this.update('ApplyingCarrier');
    const segment = (this.segment = randomUUID());
    try {
      if (!this.device.matchesPlan) {
        const snapshot = await readPoints(this.device, this.key);
        if (this.segment !== segment) return;
        if (!sameMap(snapshot.binding, this.binding) || !planMatches(snapshot, plan))
          return this.halt('POINTS_CHANGED');
      }
      const busy = await this.device.active();
      if (this.segment !== segment || !this.validPlan()) return;
      if (!this.allowed || busy !== null) return this.fail('arrival', 'CARRIER_PRECHECK_FAILED');
      this.writing = true;
      this.writingItem = action.objectId;
      const write = await this.writeCarrier(action, plan.id + ':' + plan.round + ':' + plan.cursor);
      this.writing = false;
      if (this.stopped) return;
      if (this.segment !== segment) return this.confirm();
      if (write.state !== 'accepted')
        return this.fail(
          'arrival',
          write.state === 'unknown' ? 'CARRIER_UNCONFIRMED' : 'CARRIER_REJECTED',
          write.reason,
        );
      if (!this.allowed) return this.halt('MOTION_DISABLED');
      if (this.unloading) return this.start(plan, false, { kind: 'undock_from_cage', info: this.unloading });
      this.advance(plan);
    } catch {
      if (this.segment === segment) {
        this.writing = false;
        this.fail('arrival', 'CARRIER_WRITE_FAILED');
      }
    } finally {
      if (this.writingItem === action.objectId) this.writingItem = undefined;
    }
  }

  manualCarrier(scope: Scope, body: Body, identity: string | undefined, valid: () => boolean) {
    const request = JSON.stringify([scope, identifier(body.requestId)]);
    const signature = digest(body);
    const previous = this.manualRequests.get(request);
    if (previous) {
      if (signature !== previous.signature) throw new NavigationError(409, 'REQUEST_CONFLICT');
      return previous.response;
    }
    if (
      this.stopped ||
      this.writing ||
      this.active ||
      this.state === 'Stopping' ||
      this.state === 'Unconfirmed' ||
      !this.motion ||
      (!identity && !this.allowed)
    )
      throw new NavigationError(409, 'DEVICE_BUSY');
    if (this.write?.state === 'unknown' && body.resolveOperationId !== this.write.operationId)
      throw new NavigationError(409, 'VERIFY_CARRIER_ON_SITE');
    const action = this.catalog.manual(body);
    const response = this.manualWrite(action, request, identity, valid);
    this.manualRequests.set(request, { signature, response });
    return response;
  }
  private async manualWrite(
    action: CarrierAction,
    request: string,
    identity: string | undefined,
    valid: () => boolean,
  ) {
    this.writing = true;
    this.writingItem = action.objectId;
    this.update(this.state, this.reason, this.error);
    const lock = identity ? createServer((socket) => socket.destroy()) : undefined;
    try {
      if (lock && identity)
        await new Promise<void>((resolve, reject) => {
          lock.once('error', () => reject(new NavigationError(409, 'DEVICE_BUSY')));
          lock.listen({ host: '127.0.0.1', port: deviceLockPort(identity), exclusive: true }, resolve);
        });
      if ((await this.device.active()) !== null || this.stopped || !valid())
        throw new NavigationError(409, 'DEVICE_BUSY');
      return await this.writeCarrier(action, digest(request));
    } finally {
      lock?.close();
      this.device.end?.();
      this.writing = false;
      this.writingItem = undefined;
      this.update(this.state, this.reason, this.error);
    }
  }

  halt(reason: string, replacement?: Plan) {
    if (!this.active && this.state !== 'Stopping') return;
    this.retryTimer?.();
    this.retryAt = undefined;
    this.candidate = replacement;
    this.segment = undefined;
    const alreadyStopping = this.state === 'Stopping';
    this.update('Stopping', reason);
    if (this.writing) return;
    if (!this.behavior) return this.confirm();
    if (!alreadyStopping) this.cancel(this.behavior);
  }
  private cancel(id: string) {
    const attempt = ++this.attempt;
    this.stopDeadline = this.time.now() + 5000;
    this.stopTimer = this.time.schedule(5000, () => this.uncertain(attempt, 'STOP_TIMEOUT'));
    void this.device
      .cancel(id)
      .then((response) => {
        if (this.stopped || this.behavior !== id || this.attempt !== attempt) return;
        if (response !== 'ACCEPTED') this.uncertain(attempt, `CANCEL_${response}`);
        else void this.check(id, attempt);
      })
      .catch(() => this.uncertain(attempt, 'CANCEL_UNKNOWN'));
  }
  private async check(id: string, attempt: number) {
    try {
      const settledAtQuery = this.settled;
      const status = await this.device.query(id);
      if (id !== this.behavior || attempt !== this.attempt || this.stopped) return;
      if (status === 'ENDED' || (status === 'VERIFIED_IDLE' && settledAtQuery)) this.confirm();
      else if (status !== 'ACTIVE' && status !== 'EMPTY') this.uncertain(attempt, 'STOP_UNKNOWN');
    } catch {
      this.uncertain(attempt, 'STOP_UNKNOWN');
    }
  }
  verify(taskId: unknown) {
    if (this.state !== 'Unconfirmed' || this.plan?.id !== taskId || !this.behavior)
      throw new NavigationError(409, 'TASK_CONFLICT');
    this.update('Stopping', 'VERIFYING');
    this.cancel(this.behavior);
    void this.check(this.behavior, this.attempt);
  }
  private uncertain(attempt: number, code: string) {
    if (this.stopped || attempt !== this.attempt || !this.behavior) return;
    this.stopTimer?.();
    this.segment = this.candidate = undefined;
    this.update('Unconfirmed', code, code);
  }
  private clearBehavior() {
    try {
      this.store.clear(this.key);
    } catch {
      this.uncertain(this.attempt, 'PERSISTENCE_ERROR');
      return false;
    }
    this.attempt++;
    this.stopTimer?.();
    this.stopDeadline = undefined;
    this.segment = this.behavior = undefined;
    return true;
  }
  private confirm() {
    // A terminal event can run before an overdue timer in the same event loop turn.
    if (this.state === 'Stopping' && this.stopDeadline !== undefined && this.time.now() >= this.stopDeadline)
      this.uncertain(this.attempt, 'STOP_TIMEOUT');
    if (!this.clearBehavior()) return;
    const next = this.candidate;
    this.candidate = undefined;
    if (next && this.allowed) {
      this.start(next);
    } else this.update('Stopped', this.reason);
  }
  async shutdown() {
    this.halt('SHUTDOWN');
    // Stopping already owns a bounded timer. Keep the independent device link
    // alive until it reports a terminal result or the stop becomes unconfirmed.
    if (this.state === 'Stopping')
      await new Promise<void>((resolve) => {
        this.onStopped = resolve;
      });
    this.dispose();
  }
  dispose() {
    this.retryTimer?.();
    this.stopped = true;
    this.refresh++;
    this.attempt++;
    this.segment = undefined;
    this.stopTimer?.();
    this.guardTimer?.();
    this.unsubscribe();
    this.device.close();
    this.onStopped?.();
    this.onStopped = undefined;
  }
}
