import { randomUUID } from 'node:crypto';
import { createLogger } from '../../logger/index.js';
import { digest, NavigationError, readPoints, safeTarget, sameMap, type Snapshot } from './points.js';
import type { Binding, DeviceEvent, LiveView, NavigationAdapter, Point, Pose } from './types.js';
import type { PendingStore, Scope } from './pending.js';

const log = createLogger('NavigationController');
type Mode = 'single' | 'loop' | 'random';
type State = 'Idle' | 'Starting' | 'Running' | 'Stopping' | 'Unconfirmed' | 'Stopped' | 'Completed' | 'Failed';
type Plan = { id: string; points: Point[]; mode: Mode; rounds: number; round: number; cursor: number };
type Lease = Scope & { page: string; visual?: string; token: string; epoch: number; expires: number };
export type Approval = { view: LiveView; snapshot: Snapshot };
export type Body = Record<string, unknown>;
export type Clock = { now(): number; schedule(ms: number, fn: () => void): () => void };
const clock: Clock = {
  now: () => Date.now(),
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
function planMatches(snapshot: Snapshot, ...plans: (Plan | undefined)[]) {
  const byId = new Map(snapshot.points.map((point) => [point.id, point]));
  return plans.every(
    (plan) =>
      !plan ||
      plan.points.every((point) => {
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
  return { id: randomUUID(), points, mode, rounds, round: 1, cursor: 0 };
}

// Commands mutate synchronously. Every asynchronous completion is fenced by the
// current segment or stop attempt, so cancellation never waits behind planning.
export class NavigationController {
  private state: State = 'Idle';
  private plan?: Plan;
  private candidate?: Plan;
  private lease?: Lease;
  private epoch = 0;
  private segment?: string;
  private behavior?: string;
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
  private stopTimer?: () => void;
  private stopDeadline?: number;
  private leaseTimer?: () => void;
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
  ) {
    this.revision = Math.max(this.revision, priorRevision + 1);
    this.unsubscribe = device.subscribe((event) => this.event(event));
    const pending = store.records.get(key);
    if (pending) {
      this.recovered = { solutionId: pending.solutionId, robotId: pending.robotId };
      this.plan = { id: pending.taskId, mode: 'single', points: [pending.target], round: 1, rounds: 1, cursor: 0 };
      this.behavior = pending.behaviorId;
      this.state = 'Unconfirmed';
      this.reason = this.error = 'RECOVERY_REQUIRED';
      void this.check(pending.behaviorId, this.attempt);
    }
  }

  private get active() {
    return this.state === 'Running' || this.state === 'Starting';
  }
  private get allowed() {
    return this.motion && !this.stopped && !!this.binding && this.device.allowed();
  }
  private get target() {
    return this.plan?.points[this.plan.cursor] ?? null;
  }
  get owner(): Scope | undefined {
    return this.lease ?? this.recovered;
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
    this.state = state;
    this.reason = reason;
    this.error = error;
    if (!this.active && !this.candidate) this.leaseTimer?.();
    if (state === 'Failed' || state === 'Stopped' || state === 'Completed') this.device.end?.();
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

  private prove(scope: Scope, body: Body) {
    const l = this.lease;
    if (
      !l ||
      scope.solutionId !== l.solutionId ||
      scope.robotId !== l.robotId ||
      l.page !== body.pageInstanceId ||
      body.controlEpoch !== l.epoch ||
      body.leaseToken !== l.token
    )
      throw new NavigationError(403, 'NOT_OWNER');
    return l;
  }
  private renew(lease: Lease) {
    this.leaseTimer?.();
    lease.expires = this.time.now() + 8000;
    this.leaseTimer = this.time.schedule(8000, () => this.expire());
  }
  private expire() {
    if ((this.active || this.candidate) && this.lease && this.lease.expires <= this.time.now()) {
      this.revoked.add(scopeKey(this.lease, this.lease.page));
      this.halt('LEASE_EXPIRED');
    }
  }
  heartbeat(scope: Scope, body: Body) {
    this.expire();
    const lease = this.prove(scope, body);
    if (!this.active && !this.candidate) throw new NavigationError(409, 'LEASE_EXPIRED');
    if (!this.allowed && !(this.device.begin && this.state === 'Starting' && !this.behavior)) {
      this.halt('MOTION_DISABLED');
      throw new NavigationError(403, 'MOTION_DISABLED');
    }
    if (!this.validPlan()) throw new NavigationError(409, 'POINTS_STALE');
    this.renew(lease);
    return this.status(scope);
  }
  revoke(scope: Scope, page: unknown) {
    const key = scopeKey(scope, identifier(page));
    this.revoked.add(key);
    const l = this.lease;
    if (l && (key === scopeKey(l, l.page) || (l.visual && key === scopeKey(l, l.visual)))) this.halt('PAGE_CLOSED');
    return this.status(scope);
  }

  command(scope: Scope, action: 'tasks' | 'stop', body: Body, approval?: Approval) {
    this.expire();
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
      this.prove(scope, body);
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
      if (this.revoked.has(scopeKey(scope, page)) || (visual && this.revoked.has(scopeKey(scope, visual))))
        throw new NavigationError(409, 'PAGE_CLOSED');
      if (this.state === 'Stopping' || this.state === 'Unconfirmed') throw new NavigationError(409, 'BUSY');
      if (body.expectedTaskId !== (this.active ? this.plan?.id : null)) throw new NavigationError(409, 'TASK_CONFLICT');
      if (this.active) {
        const owner = this.prove(scope, body);
        if (approval && (visual !== owner.visual || !sameMap(approval.snapshot.binding, this.binding)))
          throw new NavigationError(409, 'MAP_CHANGED');
      }
      const snapshot = approval?.snapshot ?? this.snapshot;
      if ((!approval && this.stale) || !snapshot || body.pointsVersion !== snapshot.pointsVersion)
        throw new NavigationError(409, 'POINTS_STALE');
      const plan = freezePlan(body, snapshot, this.random);
      if (this.device.matchesPlan?.(plan.points) === false) {
        this.stale = true;
        throw new NavigationError(409, 'POINTS_STALE');
      }
      if (approval) {
        if (!this.active) this.device.begin!(approval.view, (reason) => this.halt(reason));
        this.binding = snapshot.binding;
        this.snapshot = snapshot;
        this.stale = false;
      }
      if (!this.active) this.lease = { ...scope, page, visual, token: randomUUID(), epoch: ++this.epoch, expires: 0 };
      const lease = this.lease!;
      this.renew(lease);
      if (this.active) this.halt('REPLACED', plan);
      else this.start(plan);
      response = { ...this.status(scope), acceptedTaskId: plan.id, controlEpoch: lease.epoch, leaseToken: lease.token };
    }
    this.requests.set(request, { signature, response });
    return response;
  }

  private start(plan: Plan) {
    this.plan = plan;
    this.distance = null;
    this.segment = randomUUID();
    this.update('Starting');
    void this.prepare(this.segment, plan.points[plan.cursor]);
  }
  private checkPose(pose: Pose) {
    const age = this.time.now() - pose.timestamp;
    if (![pose.x, pose.y, pose.timestamp].every(Number.isFinite) || age < 0 || age > 2000)
      throw new NavigationError(503, 'POSE_INVALID');
  }
  ownsView(scope: Scope, visual: string) {
    return (
      this.lease?.solutionId === scope.solutionId &&
      this.lease.robotId === scope.robotId &&
      this.lease.visual === visual.toLowerCase()
    );
  }
  inspectPoints(snapshot: Snapshot) {
    if (!this.active && !this.candidate) return;
    if (!sameMap(snapshot.binding, this.binding)) this.halt('MAP_CHANGED');
    else if (!planMatches(snapshot, this.plan, this.candidate)) this.halt('POINTS_CHANGED');
  }
  private validPlan() {
    if (
      this.device.matchesPlan?.(this.plan!.points) !== false &&
      (!this.candidate || this.device.matchesPlan?.(this.candidate.points) !== false)
    )
      return true;
    this.stale = true;
    this.halt('POINTS_CHANGED');
    return false;
  }
  private async prepare(segment: string, target: Point) {
    try {
      const map = await this.device.map();
      if (this.segment !== segment || !this.validPlan()) return;
      if (!sameMap(map, this.binding)) return this.changeMap(null);
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      if ((await this.device.active()) !== null) throw new NavigationError(409, 'EXTERNAL_BEHAVIOR');
      if (this.segment !== segment) return;
      const pose = await this.device.pose();
      this.expire();
      if (this.segment !== segment) return;
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      this.checkPose(pose);
      const route = await this.device.plan(map!.vectorId, pose, target);
      if (this.segment !== segment) return;
      if (!route?.trim()) throw new NavigationError(503, 'EMPTY_ROUTE');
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
      this.expire();
      if (this.segment !== segment || !this.validPlan()) return;
      if (!sameMap(map, latest)) return this.changeMap(null);
      if (!this.allowed) throw new NavigationError(403, 'MOTION_DISABLED');
      if (active !== null) throw new NavigationError(409, 'EXTERNAL_BEHAVIOR');
      this.checkPose(pose);
      const behaviorId = randomUUID();
      const { robotId, solutionId } = this.lease!;
      this.store.save({ robotId, solutionId, behaviorId, taskId: this.plan!.id, target, deviceKey: this.key });
      // A slow durable write must not extend a lease or make an old pose fresh.
      if (this.lease!.expires <= this.time.now() || !this.allowed || this.time.now() - pose.timestamp > 2000) {
        this.store.clear(this.key);
        return this.halt('PRECONDITION_EXPIRED');
      }
      this.behavior = behaviorId;
      this.settled = false;
      try {
        await this.device.send(behaviorId, route, target);
      } catch (error) {
        if (this.stopped || this.behavior !== behaviorId) return;
        if (error instanceof NavigationError && error.code === 'VRS_NOT_READY') {
          this.candidate = undefined;
          if (this.clearBehavior()) this.update('Failed', error.code, error.code);
          return;
        }
        if (this.active) this.halt('SEND_UNKNOWN');
        if (this.state === 'Stopping') this.uncertain(this.attempt, 'SEND_UNKNOWN');
        return;
      }
      if (this.stopped || this.behavior !== behaviorId) return;
      this.settled = true;
      // While stopping, only the cancellation path may initiate verification.
      if (this.segment === segment && this.state === 'Starting') this.update('Running');
    } catch (error) {
      if (this.segment !== segment) return;
      if (this.behavior) return this.halt('SEND_UNKNOWN');
      this.segment = undefined;
      const code = error instanceof NavigationError ? error.code : 'DEVICE_UNAVAILABLE';
      this.update('Failed', code, code);
    }
  }

  private event(event: DeviceEvent) {
    if (!this.behavior || event.behaviorId !== this.behavior || this.stopped) return;
    this.expire();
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
      if (event.errorCode !== 0) return this.update('Failed', 'NAVIGATION_FAILED', String(event.errorCode));
      if (plan.cursor + 1 < plan.points.length) plan.cursor++;
      else if (!plan.rounds || plan.round < plan.rounds) {
        plan.round++;
        plan.cursor = 0;
      } else return this.update('Completed');
      this.start(plan);
    }
  }

  halt(reason: string, replacement?: Plan) {
    if (!this.active && this.state !== 'Stopping') return;
    this.candidate = replacement;
    this.segment = undefined;
    const alreadyStopping = this.state === 'Stopping';
    this.update('Stopping', reason);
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
    if (next && this.allowed && this.lease && this.lease.expires > this.time.now()) {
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
    this.stopped = true;
    this.refresh++;
    this.attempt++;
    this.segment = undefined;
    this.stopTimer?.();
    this.leaseTimer?.();
    this.unsubscribe();
    this.device.close();
    this.onStopped?.();
    this.onStopped = undefined;
  }
}
