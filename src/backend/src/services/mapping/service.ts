import { randomUUID, createHash, randomInt } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createLogger } from "../../logger/index.js";
import { receive } from "./artifacts.js";
import {
  actions,
  type Action,
  type Device,
  type Files,
  type Job,
  type Kind,
  type Probe,
  type Target,
  BeforeDispatch,
  JobRunning,
  empty,
  endpoint,
  fresh,
  idPattern,
  matches,
  maxBytes,
  MappingError,
  problem,
  same,
  scopeKey,
} from "./model.js";

type Scope = Pick<Target, "solutionId" | "robotId">;
type Address = Pick<Target, "address" | "port">;
type Phase = "Idle" | "Ready" | "Mapping" | "Results" | "Review";
type Operation = {
  id: string;
  requestId: string;
  signature: string;
  action: Action;
  started: number;
  finished?: number;
  step: string;
  bytes?: number;
  total?: number;
  error?: string;
  job?: Job;
};
type Entry = {
  target: Target;
  revision: number;
  phase: Phase;
  probe?: Probe;
  observedAt?: number;
  error?: string;
  modeId?: string;
  baseline?: Probe;
  runId?: string;
  started?: number;
  stopped?: number;
  since?: number;
  until?: number;
  bound?: Files;
  waiting?: boolean;
  restoring?: boolean;
  before: Files;
  verified: Files;
  cache?: Record<string, { date: number; png?: string; zip?: string }>;
  issue: Partial<Record<Kind, string>>;
  pending?: Job;
  round: number;
  operations: Operation[];
  recovered?: boolean;
  stoppedVrs?: boolean;
};
type Options = {
  device: Device;
  directory: string;
  mock: boolean;
  knownRobots?: () => Iterable<{ address: string; port: number; thingsId: string }>;
  notify?: (event: { solutionId: string; robotId: string; revision: number }) => void;
  stableMs?: number;
};
const log = createLogger("MappingService");
const kinds = ["png", "zip"] as const;
const fileAction = (action: Action) =>
  action === "preview" ? "png" : action === "download" ? "zip" : undefined;
const last = (e: Entry) => e.operations.at(-1);
const running = (e: Entry) => !!last(e) && !last(e)?.finished;
const active = (e: Entry) => !!e.modeId || running(e);
const openState = (state: number) => [0, 2, 3].includes(state);
const fingerprint = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const expired = 24 * 3600_000;
const externalMapping = "Mapping is in progress. This session is read-only.";
const picassoException =
  "Picasso exception. Confirm the robot is idle, then select Prepare mapping to recover Picasso.";
const changedTarget = "Mapping target changed. Check the robot and refresh its status.";
export class MappingService {
  private entries = new Map<string, Entry>();
  private lookups = new Set<Scope>();
  private unverified = new WeakSet<Entry>();
  private inspecting = new Map<Entry, Promise<void>>();
  private retry = new Map<Entry, { after: number; count: number }>();
  private timer?: ReturnType<typeof setInterval>;
  constructor(private options: Options) {
    mkdirSync(options.directory, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(options.directory)) {
      const file = join(options.directory, name);
      if (/^[a-f0-9]{64}\.json$/.test(name)) {
        // Discard obsolete fields when opening journals written by older versions.
        const e: Entry = JSON.parse(readFileSync(file, "utf8"), (key, value) =>
          ["boot", "owner", "lastJobId", "previousId", "mode"].includes(key) ? undefined : value,
        );
        if (running(e)) {
          const op = last(e)!;
          const kind = fileAction(op.action);
          if (kind && e.runId && idPattern.test(e.runId))
            rmSync(this.path(e.runId, kind) + ".part", { force: true });
          op.finished = Date.now();
          op.error = "Workstation restarted. Check status.";
          if (e.pending) e.phase = "Review";
          else if (op.action === "prepare" && !e.stoppedVrs) {
            e.modeId = undefined;
            e.baseline = undefined;
          }
        }
        e.error = "Check device status after restart.";
        this.entries.set(scopeKey(e.target), e);
      }
    }
    this.cleanup();
  }
  private cleanup() {
    for (const name of readdirSync(this.options.directory)) {
      if (!/^[0-9a-f-]{36}\.(png|zip)(\.part)?$/.test(name)) continue;
      const path = join(this.options.directory, name);
      if (statSync(path).mtimeMs < Date.now() - expired) rmSync(path, { force: true });
    }
  }
  // Registration and journal writes can be separated by an application crash.
  async reconcileTargets(lookup: (scope: Scope) => Promise<Address | undefined>) {
    for (const e of [...this.entries.values()]) {
      const { solutionId, robotId } = e.target;
      let registered: Address | undefined;
      try {
        registered = await lookup({ solutionId, robotId });
      } catch {
        // Do not contact an unverified address or lose recovery data on a transient read error.
        this.unverified.add(e);
        log.warn({ solutionId, robotId }, "Mapping registration lookup deferred");
        continue;
      }
      if (!this.current(e)) continue;
      if (!registered || endpoint(e.target) !== endpoint(registered)) {
        this.detach(
          solutionId,
          robotId,
          registered && { address: registered.address, port: registered.port },
        );
      }
    }
  }
  // Invalidate a lookup even when the robot has no mapping entry yet.
  async resolveTarget(scope: Scope, read: () => Promise<Target>) {
    const ticket = { ...scope };
    this.lookups.add(ticket);
    try {
      const target = await read();
      if (!this.lookups.has(ticket)) throw new MappingError(changedTarget);
      return target;
    } finally {
      this.lookups.delete(ticket);
    }
  }
  monitor() {
    this.timer = setInterval(() => {
      for (const e of this.entries.values()) {
        if (
          (e.probe?.state === 1 || e.phase === "Mapping" || e.pending) &&
          !this.unverified.has(e) &&
          !running(e) &&
          Date.now() >= (this.retry.get(e)?.after ?? 0)
        ) {
          void this.inspect(e.target, true).catch(() => {});
        }
      }
    }, 3000);
    this.timer.unref();
  }
  close() {
    clearInterval(this.timer);
  }
  private endpoints(t: Target) {
    const keys = new Set([endpoint(t)]);
    if (t.identity && this.options.knownRobots) {
      for (const robot of this.options.knownRobots()) {
        if (robot.thingsId === t.identity) keys.add(endpoint(robot));
      }
    }
    return keys;
  }
  // Called only after a committed endpoint change or deletion. Never send a command to either robot.
  detach(solutionId: string, robotId?: string, replacement?: Address) {
    for (const lookup of this.lookups) {
      if (lookup.solutionId === solutionId && (!robotId || lookup.robotId === robotId))
        this.lookups.delete(lookup);
    }
    for (const [key, e] of [...this.entries]) {
      if (e.target.solutionId !== solutionId || (robotId && e.target.robotId !== robotId)) continue;
      this.entries.delete(key);
      this.retry.delete(e);
      try {
        if (robotId && replacement) {
          const fresh = this.get({ solutionId, robotId, ...replacement });
          fresh.revision = e.revision;
          this.save(fresh);
        } else {
          rmSync(this.journal(e), { force: true });
        }
      } catch {
        log.warn({ solutionId, robotId: e.target.robotId }, "Mapping journal cleanup failed");
      }
    }
  }
  private current(e: Entry) {
    return this.entries.get(scopeKey(e.target)) === e;
  }
  private assertCurrent(e: Entry) {
    if (!this.current(e)) throw new MappingError(changedTarget);
  }
  private journal(e: Entry) {
    return join(this.options.directory, fingerprint(scopeKey(e.target)) + ".json");
  }
  private get(t: Target) {
    const key = scopeKey(t);
    let e = this.entries.get(key);
    // A deleted registration may be imported again with the same IDs.
    const revision = e?.revision ?? randomInt(2 ** 47);
    if (e && this.unverified.delete(e) && endpoint(e.target) !== endpoint(t)) {
      this.detach(t.solutionId, t.robotId, { address: t.address, port: t.port });
      e = this.entries.get(key);
    }
    if (e && endpoint(e.target) !== endpoint(t)) throw new MappingError(changedTarget);
    if (e && e.target.identity && t.identity && e.target.identity !== t.identity) {
      if (active(e)) throw new MappingError("Robot identity changed. Verify the original robot.");
      e = undefined;
    }
    if (e && !e.target.identity && t.identity) e.target.identity = t.identity;
    if (!e) {
      e = {
        target: t,
        revision,
        phase: "Idle",
        operations: [],
        before: empty(),
        verified: empty(),
        issue: {},
        round: 0,
      };
      this.entries.set(key, e);
    }
    return e;
  }
  private save(e: Entry) {
    if (!this.current(e)) return;
    e.revision++;
    const path = this.journal(e);
    writeFileSync(path + ".tmp", JSON.stringify(e), { mode: 0o600 });
    renameSync(path + ".tmp", path);
    const { solutionId, robotId } = e.target;
    this.options.notify?.({ solutionId, robotId, revision: e.revision });
  }
  private otherMappingActive(e: Entry) {
    const keys = this.endpoints(e.target);
    return [...this.entries.values()].some(
      (v) =>
        v !== e &&
        !this.unverified.has(v) &&
        active(v) &&
        (matches(v.target, e.target) ||
          keys.has(endpoint(v.target)) ||
          this.endpoints(v.target).has(endpoint(e.target))),
    );
  }
  snapshot(t: Target) {
    const e = this.get(t);
    const p = e.probe;
    const exception = p?.state === 4 && e.error === picassoException;
    const blocked = this.otherMappingActive(e)
      ? "Another mapping session is active for this robot."
      : running(e)
        ? "Operation in progress."
        : e.pending
          ? "Check the previous device operation."
          : exception
            ? undefined
            : e.error || (!p ? "Check status." : "");
    const safe = !!p && openState(p.state) && ["active", "inactive"].includes(p.vrs);
    const available: Action[] = [];
    if (!blocked && p) {
      const canPrepare = safe || (exception && p.pid > 0 && ["active", "inactive"].includes(p.vrs));
      if (!e.restoring && canPrepare && ["Idle", "Review"].includes(e.phase)) available.push("prepare");
      if (
        !e.restoring &&
        safe &&
        ["Ready", "Results"].includes(e.phase) &&
        e.modeId &&
        p.vrs === "inactive" &&
        p.pid > 0
      )
        available.push("start");
      if (e.phase === "Mapping" && p.state === 1 && p.vrs === "inactive" && p.pid > 0 && e.runId)
        available.push("stop");
      if (
        safe &&
        e.modeId &&
        e.baseline &&
        e.phase !== "Mapping" &&
        p.pid > 0 &&
        (p.vrs === e.baseline.vrs || (p.vrs === "inactive" && e.stoppedVrs))
      )
        available.push("restore");
      if (
        e.stopped &&
        p.state === 2 &&
        (e.phase === "Results" || e.phase === "Idle" || e.phase === "Review")
      ) {
        if (e.verified.png) available.push("preview");
        if (e.verified.zip) available.push("download");
      }
    }
    const { solutionId, robotId } = t;
    const op = last(e);
    const history = Boolean(p && (p.files.png || p.files.zip));
    const transfer = op && fileAction(op.action);
    return {
      solutionId,
      robotId,
      revision: e.revision,
      endpoint: { address: e.target.address, port: e.target.port },
      phase: e.phase,
      modeId: e.modeId,
      runId: e.runId,
      round: e.round,
      started: e.started,
      stopped: e.stopped,
      observedState: p?.state ?? null,
      observedAt: e.observedAt,
      services: { vrs: p?.vrs, original: e.baseline?.vrs, perceptionPid: p?.pid },
      error: blocked && (!running(e) || e.error) ? e.error || blocked : e.error,
      history,
      recovered: e.recovered,
      waitingForReceipt: Boolean(e.pending && e.waiting),
      restoring: Boolean(e.restoring),
      mock: this.options.mock,
      allowedActions: available,
      ssh: !!p && (!e.error || e.error === externalMapping || exception),
      observingExternal: p?.state === 1 && !e.modeId && e.error === externalMapping,
      operation: op && {
        ...this.publicOp(op),
        // Older clients also present operation errors as current alerts.
        error:
          op.error === e.error || (transfer && e.issue[transfer] === "TRANSFER_FAILED")
            ? op.error
            : undefined,
      },
      artifacts: Object.fromEntries(
        kinds.map((k) => [
          k,
          {
            state: e.verified[k] ? "READY" : (e.issue[k] ?? "ABSENT"),
            bytes: e.verified[k]?.bytes,
            modified: e.verified[k]?.modified,
          },
        ]),
      ),
    };
  }
  private publicOp({ job, signature, requestId, ...op }: Operation) {
    return op;
  }
  operation(t: Target, id: string) {
    const op = this.get(t).operations.find((o) => o.id === id);
    if (!op) throw new MappingError("Operation not found.", 404);
    return this.publicOp(op);
  }
  async inspect(t: Target, monitor = false) {
    const e = this.get(t);
    if (running(e)) return;
    const old = this.inspecting.get(e);
    if (old) return old;
    const work = this.refresh(e, monitor)
      .then(() => this.assertCurrent(e))
      .finally(() => this.inspecting.delete(e));
    this.inspecting.set(e, work);
    return work;
  }
  private async refresh(e: Entry, monitor: boolean) {
    const state = () =>
      fingerprint([
        e.phase,
        e.modeId,
        e.runId,
        e.probe?.state,
        e.probe?.pid,
        e.probe?.vrs,
        e.probe?.files,
        e.error,
        e.pending,
        e.waiting,
        e.verified,
        e.issue,
      ]);
    const old = state();
    try {
      const lightweight = monitor && !e.pending;
      const previous = e.probe;
      let p = await this.options.device.inspect(e.target, e.pending, lightweight);
      this.assertCurrent(e);
      if (lightweight && openState(p.state)) p = await this.options.device.inspect(e.target);
      else if (lightweight && previous) p.files = previous.files;
      this.assertCurrent(e);
      this.observe(e, p);
      e.error = undefined;
      if (e.modeId && openState(p.state) && p.pid <= 0)
        throw new MappingError("Perception is unavailable. Check the service on site.");
      // A final service observation can resolve a lost exit reply. Never replay the change.
      if (e.pending?.action === "restore" && openState(p.state) && p.vrs === e.baseline?.vrs) {
        this.completeExit(e, true);
      } else if (e.modeId && p.vrs === "active" && openState(p.state)) {
        this.leaveMode(e);
        e.recovered = false;
      } else if (e.pending && openState(p.state) && p.vrs === "inactive") {
        const job = e.pending;
        if (job.action === "restore" && e.baseline?.vrs === "active") {
          // The worker no longer holds the lock. Only an explicit new exit may retry.
          e.pending = undefined;
          e.phase = e.stopped && p.state === 2 ? "Results" : "Review";
        } else if (p.receipt === "interrupted" && (job.action === "prepare" || p.state !== 2)) {
          if (job.action === "prepare" && job.vrs === "active" && e.baseline?.vrs === "active")
            e.stoppedVrs = true;
          e.pending = undefined;
          e.phase = "Review";
        }
      }
      if (p.state === 1 && e.modeId && p.vrs !== "inactive")
        throw new MappingError("VRS is running during collection. Check device status.");
      if (e.pending) {
        await this.reconcile(e, e.pending, p, true);
      } else if (p.state === 1 && e.phase !== "Mapping") {
        throw new MappingError(externalMapping);
      } else if (e.phase === "Mapping" && p.state !== 1) {
        e.phase = "Review";
        throw new MappingError("Device state changed outside this session. Verify on site.");
      } else if (openState(p.state) && (p.state !== 2 || !e.stopped) && e.runId) {
        this.clearRun(e);
        e.phase = e.modeId ? "Review" : "Idle";
      } else if (e.phase === "Ready" && p.state !== previous?.state) {
        e.phase = "Review";
      } else if (e.runId && e.stopped && p.state === 2) {
        await this.verify(e, p);
      } else if (!e.modeId) e.phase = "Idle";
      if (e.modeId && e.baseline?.vrs === "inactive" && p.vrs !== "inactive")
        throw new MappingError("VRS changed outside this session. Verify on site.");
      this.retry.delete(e);
    } catch (err) {
      e.waiting = err instanceof JobRunning;
      e.error = problem(err);
      if (monitor && this.current(e)) {
        const count = this.retry.get(e)?.count ?? 0;
        this.retry.set(e, { count: count + 1, after: Date.now() + [2000, 5000, 10000][Math.min(count, 2)] });
      }
    }
    if (old !== state()) this.save(e);
  }
  private observe(e: Entry, p: Probe) {
    if (p.receipt === "running") throw new JobRunning();
    this.checkState(p);
    const previous = e.probe;
    e.probe = p;
    e.observedAt = Date.now();
    e.waiting = false;
    if (p.state === 4 || p.receipt === "exception") {
      // A running remote worker cannot reach here. Preserve the original VRS
      // baseline even if a failed preparation stopped it before losing SSH.
      if (
        e.pending?.action === "prepare" &&
        e.pending.vrs === "active" &&
        e.baseline?.vrs === "active" &&
        p.vrs === "inactive" &&
        p.receipt !== "rejected"
      )
        e.stoppedVrs = true;
      e.pending = undefined;
      e.restoring = false;
      this.clearRun(e);
      if (p.vrs === "active") this.leaveMode(e);
      e.phase = e.modeId ? "Review" : "Idle";
      throw new MappingError(picassoException);
    }
    // Preparation itself can restart perception. Outside preparation a changed process
    // cannot confirm an earlier start, stop or readiness, even with the same state.
    const command = e.pending?.action === "start" || e.pending?.action === "stop";
    if (
      e.modeId &&
      (command || (!e.pending && e.phase !== "Review")) &&
      (p.pid !== (e.pending?.pid ?? previous?.pid) || ((command || p.state === 1) && p.vrs !== "inactive"))
    ) {
      e.phase = "Review";
      if (command) e.pending = undefined;
      if (!e.stopped) this.clearRun(e);
    }
  }
  private clearRun(e: Entry) {
    e.runId = undefined;
    e.started = e.stopped = e.until = e.since = undefined;
    e.round = 0;
    e.before = empty();
    e.verified = empty();
    e.bound = undefined;
    e.issue = {};
    e.recovered = false;
  }
  private leaveMode(e: Entry) {
    e.phase = "Idle";
    e.modeId = undefined;
    e.baseline = undefined;
    e.restoring = false;
    e.stoppedVrs = false;
    e.pending = undefined;
  }
  private checkState(p: Probe) {
    if (![0, 1, 2, 3, 4].includes(p.state)) throw new MappingError("Unknown device state.");
  }
  private async verify(e: Entry, p: Probe) {
    await wait(this.options.stableMs ?? (this.options.mock ? 20 : 2000));
    this.assertCurrent(e);
    const second = await this.options.device.inspect(e.target);
    this.assertCurrent(e);
    this.observe(e, second);
    if (second.pid !== p.pid || second.vrs !== p.vrs)
      throw new MappingError("Services changed during verification. Check status.");
    if (second.state !== 2) throw new MappingError("Save state changed. Check status.");
    const verified = empty();
    const issue: Entry["issue"] = {};
    for (const k of kinds) {
      this.assertCurrent(e);
      const file = second.files[k];
      if (!file) issue[k] = "ABSENT";
      else if (!file.bytes || file.bytes > maxBytes[k] || !file.hash) issue[k] = "INVALID";
      else if (!same(p.files[k], file)) issue[k] = "CHECKING";
      else if (
        Number(file.modified) > Math.min(second.now, e.until ?? Infinity) ||
        !fresh(e.before[k], file, e.since ?? Infinity) ||
        ((e.bound?.[k] ?? e.verified[k]) && !same(e.bound?.[k] ?? e.verified[k], file))
      )
        issue[k] = "STALE";
      else if (
        this.options.device.validate &&
        !(await this.options.device.validate(e.target, k, file).catch(() => false))
      )
        issue[k] = "INVALID";
      else verified[k] = file;
    }
    e.bound ??= { ...e.verified };
    for (const k of kinds) e.bound[k] ??= verified[k];
    e.verified = verified;
    e.issue = issue;
  }
  private async reconcile(e: Entry, j: Job, p: Probe, recovery: boolean) {
    if (p.receipt === "running") throw new JobRunning();
    // An interrupted worker can leave a completed map. Require the same service,
    // a recorded stop, state 2 and fresh files before accepting it on inspection.
    const interruptedSave =
      recovery &&
      j.action === "stop" &&
      p.receipt === "interrupted" &&
      p.state === 2 &&
      p.pid === j.pid &&
      p.vrs === "inactive";
    if (!p.receipt || (p.receipt === "interrupted" && !interruptedSave))
      throw new MappingError("Device operation interrupted. Check status before continuing.");
    if (
      !interruptedSave &&
      !["rejected", "failed", "accepted", "unknown", "declined", "ok"].includes(p.receipt)
    )
      throw new MappingError("No final device receipt. Check status.");
    if (p.receipt === "rejected" && openState(p.state)) {
      e.pending = undefined;
      if (j.action === "prepare" && !e.stoppedVrs) {
        e.baseline = undefined;
        e.modeId = undefined;
        e.phase = "Idle";
      } else e.phase = e.stopped && p.state === 2 ? "Results" : "Review";
      throw new MappingError("Device preconditions changed. No command applied. Check status.");
    }
    const ok = p.receipt === "ok";
    const accepted = ok || p.receipt === "accepted";
    const refused = p.receipt === "rejected" || p.receipt === "declined";
    if (j.action === "prepare") {
      if (e.baseline?.vrs === "active" && j.vrs === "active" && p.vrs === "inactive") e.stoppedVrs = true;
      // Releasing localization leaves the last finished or cancelled state intact.
      const expected = j.state === 4 ? 0 : j.state;
      e.phase =
        ok && openState(expected) && p.state === expected && p.vrs === "inactive" && p.pid > 0
          ? "Ready"
          : "Review";
      if (e.phase === "Ready") this.clearRun(e);
    } else if (j.action === "start") {
      if (accepted && p.state === 1 && p.vrs === "inactive") {
        if (j.start) {
          Object.assign(e, j.start);
          e.until = undefined;
          e.stopped = undefined;
          e.verified = empty();
          e.bound = empty();
          e.issue = {};
        }
        e.phase = "Mapping";
        e.started = recovery ? undefined : Date.now();
        e.round++;
      } else if (
        ((refused || p.receipt === "failed") && openState(p.state)) ||
        (recovery && [0, 3].includes(p.state) && p.state !== j.state)
      ) {
        if (p.state === 2 && e.stopped && !accepted) {
          e.phase = "Results";
          e.pending = undefined;
          throw new MappingError("Start failed. Check status before using the previous result.");
        }
        e.phase = "Review";
      } else throw new MappingError("Start not confirmed. Verify the device.");
    } else if (j.action === "stop") {
      // A timeout or a delayed state update is not a negative D-Bus reply.
      if (refused && p.state === 1 && recovery) {
        e.phase = "Mapping";
        e.pending = undefined;
        throw new MappingError("Stop was refused. Check status before confirming another stop.");
      } else if (recovery && (p.state === 0 || p.state === 3)) {
        e.phase = "Review";
        e.pending = undefined;
        throw new MappingError("Collection interrupted. No new result was accepted.");
      } else {
        if (p.state !== 2 || !e.round || !e.runId || (!ok && !recovery))
          throw new MappingError("Save not confirmed. Verify the device.");
        if (refused) throw new MappingError("This operation did not save the map.");
        e.until ??= ok ? (p.finishedAt ?? p.now) : p.now;
        await this.verify(e, p);
        if ((!ok || recovery) && !e.verified.png && !e.verified.zip)
          throw new MappingError("No new file confirms this save.");
        e.phase = "Results";
        e.stopped = last(e)?.started;
      }
    } else {
      if (!ok || !openState(p.state) || p.pid <= 0 || p.vrs !== e.baseline?.vrs) {
        if (p.receipt === "failed") {
          e.pending = undefined;
          e.phase = e.stopped && p.state === 2 ? "Results" : "Review";
        }
        throw new MappingError("Restore not confirmed. Check VRS and retry inspection.");
      }
      this.completeExit(e, recovery);
      return;
    }
    e.pending = undefined;
    e.recovered = recovery;
    if (e.phase === "Review")
      throw new MappingError("Device preparation or start failed. Check services and inspect again.");
    if (recovery) this.finishRecovered(e, j);
  }
  private completeExit(e: Entry, recovery: boolean) {
    if (recovery && e.pending) this.finishRecovered(e, e.pending);
    this.leaveMode(e);
    e.recovered = recovery;
  }
  private finishRecovered(e: Entry, j: Job) {
    const op = last(e);
    if (op?.id === j.id) {
      op.error = undefined;
      op.step = "Complete";
      op.finished = Date.now();
    }
  }
  async ready(t: Target) {
    const e = this.get(t);
    await this.inspecting.get(e);
    this.assertCurrent(e);
  }
  submit(t: Target, body: Record<string, unknown>) {
    const e = this.get(t);
    const { requestId, expectedRevision, action, modeId, runId, confirmed, overwrite } = body;
    if (
      typeof requestId !== "string" ||
      !idPattern.test(requestId) ||
      !Number.isInteger(expectedRevision) ||
      typeof action !== "string" ||
      !actions.includes(action as Action) ||
      confirmed !== true ||
      Object.keys(body).some(
        (k) =>
          !["requestId", "expectedRevision", "action", "modeId", "runId", "confirmed", "overwrite"].includes(
            k,
          ),
      )
    )
      throw new MappingError("Invalid mapping request.", 422);
    const signature = fingerprint([action, expectedRevision, modeId, runId, overwrite]);
    const previous = e.operations.find((op) => op.requestId === requestId);
    if (previous) {
      if (previous.signature !== signature) throw new MappingError("Request already used.");
      return previous.id;
    }
    if (e.revision !== expectedRevision || modeId !== e.modeId || runId !== e.runId || this.inspecting.has(e))
      throw new MappingError("State changed. Check status.");
    const view = this.snapshot(t);
    if (!view.allowedActions.includes(action as Action))
      throw new MappingError(view.error || "Action unavailable.", !view.ssh ? 503 : 409);
    if (action === "start" && (view.history || e.phase === "Results") && overwrite !== true)
      throw new MappingError("Confirm preservation or replacement of the previous map.");
    const op: Operation = {
      id: randomUUID(),
      action: action as Action,
      started: Date.now(),
      signature,
      requestId,
      step: "Checking device",
    };
    if (action === "prepare" && !e.modeId) {
      e.modeId = randomUUID();
      e.baseline = e.probe;
      e.stoppedVrs = false;
    }
    if (action === "restore") e.restoring = true;
    if (action === "prepare") e.error = undefined;
    e.recovered = false;
    e.operations.push(op);
    e.operations = e.operations.slice(-100);
    this.save(e);
    void this.execute(e, op).catch(() => log.error({ operationId: op.id }, "Mapping journal update failed"));
    return op.id;
  }
  private async execute(e: Entry, op: Operation) {
    const t = e.target;
    const progress = (step: string, bytes?: number, total?: number) => {
      Object.assign(op, { step, bytes, total });
    };
    const kind = fileAction(op.action);
    try {
      const p = await this.options.device.inspect(t, undefined, op.action === "stop");
      this.assertCurrent(e);
      if (p.state === 4 && op.action !== "prepare") this.observe(e, p);
      this.checkState(p);
      if (
        p.state !== e.probe?.state ||
        p.vrs !== e.probe?.vrs ||
        ((op.action === "start" || op.action === "stop") && (p.pid <= 0 || p.pid !== e.probe.pid)) ||
        (op.action === "start" && !same(p.files, e.probe.files)) ||
        this.otherMappingActive(e)
      )
        throw new MappingError("Device changed. Check status before continuing.");
      if (kind) {
        const stamp = e.verified[kind]!;
        if (!same(p.files[kind], stamp)) throw new MappingError("File changed. Check status.");
        await receive(kind, stamp, this.path(e.runId!, kind), async (part) => {
          await this.options.device.read(t, kind, stamp, part, progress);
          this.assertCurrent(e);
        });
        this.assertCurrent(e);
        e.cache ??= {};
        e.cache[e.runId!] ??= { date: e.started ?? e.stopped ?? Date.now() };
        e.cache[e.runId!][kind] = stamp.hash;
        this.cleanup();
      } else if (op.action !== "preview" && op.action !== "download") {
        if (
          op.action === "restore" &&
          (p.pid <= 0 || (e.baseline?.vrs === "inactive" && p.vrs !== "inactive"))
        )
          throw new MappingError("Service state changed. Verify on site.");
        if (op.action === "restore" && e.baseline?.vrs === "active" && p.vrs === "inactive" && !e.stoppedVrs)
          throw new MappingError("Cannot confirm that this session stopped VRS.");
        const job: Job = {
          id: op.id,
          action: op.action,
          state: p.state,
          pid: p.pid,
          restore: Boolean(e.stoppedVrs && p.vrs === "inactive"),
          vrs: p.vrs,
        };
        if (op.action === "start") job.start = { runId: randomUUID(), before: p.files, since: p.now };
        await this.options.device.run(t, job, progress, () => {
          if (!this.current(e) || this.otherMappingActive(e)) throw new BeforeDispatch(changedTarget);
          if (op.action === "stop") e.since = Math.max(e.since ?? 0, p.now);
          e.pending = job;
          op.job = job;
          this.save(e);
        });
        if (!this.current(e)) return;
        progress("Verifying device and files");
        const result = await this.options.device.inspect(t, job);
        this.assertCurrent(e);
        this.observe(e, result);
        if (!e.pending) throw new MappingError("Services changed during mapping. Check status.");
        await this.reconcile(e, job, result, false);
      }
      op.step = "Complete";
    } catch (err) {
      if (!this.current(e)) return;
      op.error = problem(err);
      if (kind) {
        e.verified[kind] = null;
        if (op.error === picassoException) e.error = op.error;
        else e.issue[kind] = "TRANSFER_FAILED";
      } else {
        if (err instanceof BeforeDispatch || !e.pending) {
          e.pending = undefined;
          if (op.action === "prepare" && !e.stoppedVrs) {
            e.modeId = undefined;
            e.baseline = undefined;
            e.phase = "Idle";
          }
        } else if (e.pending) {
          e.phase = "Review";
          try {
            const p = await this.options.device.inspect(t, e.pending);
            this.observe(e, p);
            if (p.receipt === "running") throw new JobRunning();
            if (op.action === "prepare" && p.receipt === "failed") {
              if (e.baseline?.vrs === "active" && e.pending.vrs === "active" && p.vrs === "inactive")
                e.stoppedVrs = true;
              e.pending = undefined;
            }
          } catch (probeError) {
            if (probeError instanceof JobRunning) {
              e.waiting = true;
              op.error = probeError.message;
            } else if (probeError instanceof MappingError) {
              op.error = probeError.message;
            }
          }
        }
        e.error = op.error;
      }
      log.warn({ operationId: op.id, action: op.action }, "Mapping operation requires review");
    } finally {
      op.finished = Date.now();
      this.save(e);
    }
  }
  private path(run: string, k: Kind) {
    return join(this.options.directory, run + "." + k);
  }
  file(t: Target, run: string, kind: string) {
    if (!this.entries.has(scopeKey(t))) throw new MappingError(changedTarget, 410);
    const e = this.get(t);
    if (!idPattern.test(run) || !(kind === "png" || kind === "zip"))
      throw new MappingError("Invalid file.", 422);
    const saved = e.cache?.[run];
    if (!saved && run !== e.runId) throw new MappingError("Unknown run.", 404);
    if (!saved?.[kind]) throw new MappingError("Fetch and verify the file first.", 410);
    const path = this.path(run, kind);
    if (!existsSync(path) || statSync(path).mtimeMs < Date.now() - expired)
      throw new MappingError("File unavailable. Fetch again.", 410);
    const date = new Date(saved.date).toISOString().replace(/[:.]/g, "-");
    return {
      path,
      name: t.robotId.replace(/[^a-zA-Z0-9_-]/g, "_") + "-" + date + "-" + run.slice(0, 8) + "-sketch.zip",
      hash: saved[kind],
    };
  }
}
