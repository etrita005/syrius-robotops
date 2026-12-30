import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NavigationChannels } from './navigation/channels.js';
import { createNavigationRoutes } from './routes/navigationRoutes.js';
import { NavigationController, type Body, type Clock } from './services/navigation/controller.js';
import { digest, NavigationError, readPoints } from './services/navigation/points.js';
import { NavigationService } from './services/navigation/service.js';
import { SiteObjects, builtins, carrierAction, chargerInfo } from './services/navigation/siteObjects.js';
import { parseGeometry } from './services/navigation/geometry.js';
import { approach } from './services/navigation/approach.js';
import { Simulator } from './services/navigation/simulator.js';

const scope = { solutionId: 'S1', robotId: 'R1' };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const base = '/api/solutions/S1/robots/R1/navigation';
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, x: i, y: -1 }));
const pageInstanceId = 'page-1';
const loop = { mode: 'loop', pointIds: ['M2:C', 'M2:A'] };
type Status = ReturnType<NavigationController['status']>;

class ManualClock implements Clock {
  value = Date.now();
  elapsed = 0;
  monotonic() {
    return this.elapsed;
  }
  timers = new Map<() => void, number>();
  now() {
    return this.value;
  }
  schedule(ms: number, fn: () => void) {
    this.timers.set(fn, this.value + ms);
    return () => this.timers.delete(fn);
  }
  advance(ms: number) {
    this.value += ms;
    this.elapsed += ms;
    for (const [fn, at] of this.timers)
      if (at <= this.value) {
        this.timers.delete(fn);
        fn();
      }
  }
}

async function fixture(scenario = 'hold', catalog = new SiteObjects()) {
  const device = new Simulator('device', scenario);
  const time = new ManualClock();
  device.pose = async () => ({ ...device.position, timestamp: time.now(), receivedAt: time.monotonic() });
  const events: Status[] = [];
  const controller = new NavigationController(
    'device',
    device,
    device.binding,
    true,
    () => events.push(controller.status(scope)),
    () => 0.25,
    time,
    0,
    catalog,
  );
  const snapshot = await controller.points();
  const task = {
    pageInstanceId,
    requestId: 'one',
    expectedTaskId: null,
    mode: 'single',
    pointIds: ['M2:A'],
    pointsVersion: snapshot.pointsVersion,
  };
  const create = (extra: Body = {}) => controller.command(scope, 'tasks', { ...task, ...extra }) as Status;
  const replace = (a: Status) =>
    create({ pageInstanceId, requestId: 'two', expectedTaskId: a.taskId, pointIds: ['M2:B'] });
  const stop = (a: Status) =>
    controller.command(scope, 'stop', { pageInstanceId, taskId: a.taskId, requestId: 'stop' });
  const status = () => controller.status(scope);
  const targets = () => device.calls.filter((call) => call.type === 'send').map((call) => call.target!.name);
  return { controller, device, snapshot, events, status, create, replace, stop, targets, task, time };
}

test('NAV-INT-01 pagination, repeated pages and isolation of invalid or conflicting names', async () => {
  for (const n of [0, 1000, 2001]) {
    const d = new Simulator('device');
    d.rows = rows(n);
    assert.equal((await readPoints(d, 'device')).points.length, n);
    assert.deepEqual(
      d.calls.map((c) => c.offset),
      [0, 1000, 2000].slice(0, Math.floor(n / 1000) + 1),
    );
  }
  const d = new Simulator('device');
  d.rows = [...rows(1000), ...rows(1000)];
  await assert.rejects(readPoints(d, 'device'), { code: 'REPEATED_PAGE' });
  d.rows = [{}, { name: 'bad', x: Infinity, y: 0 }, ...rows(2), ...rows(2), { name: 'P1', x: 2, y: 1 }];
  const snapshot = await readPoints(d, 'device');
  assert.deepEqual(
    snapshot.points.map((p) => p.name),
    ['P0'],
  );
  assert.deepEqual(snapshot.warnings, ['Invalid records: 2', 'Conflicting names: 1']);
});

test('NAV-INT-02 out-of-order requests publish only latest; partial refresh blocks stale create', async () => {
  const f = await fixture();
  let finish!: () => void;
  const page = f.device.page.bind(f.device);
  f.device.page = () =>
    new Promise((resolve) => {
      finish = () => resolve(rows(2));
    });
  const late = f.controller.points();
  await turn();
  f.device.page = page;
  await f.controller.points();
  finish();
  await assert.rejects(late, { code: 'SUPERSEDED' });
  f.create();
  f.controller.dispose();
  const g = await fixture('partial-refresh');
  assert.equal(g.snapshot.points.length, 1001);
  await assert.rejects(g.controller.points(), { code: 'POINTS_REFRESH_FAILED' });
  assert.throws(() => g.create({ pointIds: ['M2:P1'] }), { code: 'POINTS_STALE' });
  assert.equal((await g.controller.points()).points.length, 1001);
});

test('NAV-INT-03 validate rounds and IDs, loop in server order through round three', async () => {
  const f = await fixture();
  for (const rounds of ['', null, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => f.create({ ...loop, rounds }), { status: 422 });
  for (const pointIds of [[], ['M2:A'], ['M2:A', 'M2:A']])
    assert.throws(() => f.create({ ...loop, pointIds }), { status: 422 });
  const a = f.create({ ...loop, rounds: 0 });
  await turn();
  for (let i = 0; i < 4; i++) {
    f.device.result(0);
    await turn();
  }
  assert.deepEqual(f.targets(), ['A', 'C', 'A', 'C', 'A']);
  assert.equal(f.status().round, 3);
  f.stop(a);
  await turn();
  assert.equal(f.status().state, 'Stopped');
});

test('NAV-INT-04 a valid robot clock offset cannot expire a new pose or extend its local lifetime', async () => {
  for (const offset of [16, 23, 3600000, -3600000]) {
    for (const elapsed of [2000, 2001]) {
      const f = await fixture();
      f.device.pose = async () => ({
        ...f.device.position,
        timestamp: f.time.now() + offset,
        receivedAt: f.time.monotonic(),
      });
      const plan = f.device.plan.bind(f.device);
      f.device.plan = async (...args) => {
        f.time.value -= 60000;
        f.time.advance(elapsed);
        return plan(...args);
      };
      f.create();
      await turn();
      assert.equal(f.device.calls.filter((c) => c.type === 'plan').length, 1);
      assert.deepEqual(f.targets(), elapsed === 2000 ? ['A'] : []);
      if (elapsed > 2000) assert.equal(f.status().errorCode, 'POSE_INVALID');
      f.controller.dispose();
    }
  }
});

test('NAV-INT-04 each segment uses latest pose; stale localization, empty route and explicit failure stop the plan', async () => {
  for (const code of ['POSE_INVALID', 'EMPTY_ROUTE', '17']) {
    const f = await fixture();
    f.create({ ...loop, rounds: 2, retryCount: 0 });
    await turn();
    if (code === 'POSE_INVALID')
      f.device.pose = async () => ({ x: 0, y: 0, timestamp: f.time.now(), receivedAt: f.time.monotonic() - 2001 });
    if (code === 'EMPTY_ROUTE') f.device.plan = async () => '';
    f.device.position = { x: 2, y: 4 };
    f.device.result(0);
    await turn();
    if (code === '17') {
      assert.equal(f.device.calls.filter((c) => c.type === 'plan')[1].pose!.x, 1.25);
      f.device.result(17);
    }
    assert.equal(f.status().state, 'Failed');
    assert.equal(f.status().target!.name, 'C');
    assert.equal(f.status().errorCode, code);
    assert.equal(f.targets().length, code === '17' ? 2 : 1);
  }
});

test('NAV-INT-05 pre-send cancellation fences delayed plan; unsettled send cannot use idle query', async () => {
  const f = await fixture();
  let finish!: () => void;
  f.device.plan = () =>
    new Promise((resolve) => {
      finish = () => resolve('route');
    });
  const a = f.create();
  await turn();
  f.stop(a);
  finish();
  await turn();
  assert.deepEqual(f.targets(), []);
  const g = await fixture();
  g.device.send = () => new Promise(() => {});
  g.device.query = async () => 'VERIFIED_IDLE';
  const b = g.create();
  await turn();
  g.stop(b);
  await turn();
  assert.equal(g.status().state, 'Unconfirmed');
});

test('NAV-INT-05 an idle observation initiated before send acknowledgement cannot release a replacement', async () => {
  const f = await fixture('delayed-stop');
  let acknowledge!: () => void;
  let answer!: () => void;
  f.device.send = () =>
    new Promise((resolve) => {
      acknowledge = resolve;
    });
  let queries = 0;
  f.device.query = async () => {
    if (++queries > 1) return 'ACTIVE';
    return new Promise((resolve) => {
      answer = () => resolve('VERIFIED_IDLE');
    });
  };
  const a = f.create();
  await turn();
  f.replace(a);
  await turn();
  acknowledge();
  await turn();
  answer();
  await turn();
  assert.equal(f.status().state, 'Unconfirmed');
  assert.equal(f.status().pendingTaskId, null);
  assert.equal(f.device.calls.filter((c) => c.type === 'plan').length, 1);
});

test('NAV-INT-05 late send acknowledgement cannot bypass an outstanding cancellation', async () => {
  const f = await fixture();
  let acknowledge!: () => void;
  let rejectCancel!: () => void;
  f.device.send = () =>
    new Promise((resolve) => {
      acknowledge = resolve;
    });
  f.device.cancel = () =>
    new Promise((resolve) => {
      rejectCancel = () => resolve('REJECTED');
    });
  f.device.query = async () => 'VERIFIED_IDLE';
  const a = f.create();
  await turn();
  f.replace(a);
  acknowledge();
  await turn();
  assert.equal(f.status().state, 'Stopping');
  rejectCancel();
  await turn();
  assert.equal(f.status().state, 'Unconfirmed');
  assert.equal(f.status().pendingTaskId, null);
  assert.equal(f.device.calls.filter((c) => c.type === 'plan').length, 1);
});

test('NAV-INT-06 replacement waits for matching result; explicit stop destroys candidate', async () => {
  for (const abort of [true, false]) {
    const f = await fixture('delayed-stop');
    const a = f.create();
    await turn();
    const id = f.device.current;
    const b = f.replace(a);
    await turn();
    assert.equal(b.pendingTarget?.name, 'B');
    assert.equal(f.status().state, 'Stopping');
    assert.throws(() => f.create({ requestId: 'third' }), { status: 409 });
    if (abort) f.stop(a);
    f.device.result(0, id);
    f.device.result(0, id);
    await turn();
    assert.deepEqual(f.targets(), abort ? ['A'] : ['A', 'B']);
    assert.equal(
      f.events.some((e) => e.state === 'Stopped'),
      abort,
    );
    f.controller.dispose();
  }
});

test('NAV-INT-07 replay, conflicting payloads, ownership and external behavior', async () => {
  const f = await fixture();
  const a = f.create();
  assert.deepEqual(f.create(), a);
  assert.throws(() => f.create({ pointIds: ['M2:B'] }), { code: 'REQUEST_CONFLICT' });
  assert.throws(() => f.create({ pageInstanceId: 'second', expectedTaskId: null }), { code: 'TASK_CONFLICT' });
  assert.throws(
    () => f.controller.command({ ...scope, solutionId: 'S2' }, 'tasks', { ...f.task, expectedTaskId: a.taskId }),
    { code: 'NOT_OWNER' },
  );
  await turn();
  assert.deepEqual(f.targets(), ['A']);
  const g = await fixture();
  g.device.current = 'external';
  g.create();
  await turn();
  assert.equal(g.status().errorCode, 'EXTERNAL_BEHAVIOR');
  assert.ok(!g.device.calls.some((c) => ['send', 'cancel'].includes(c.type)));
});

test('NAV-INT-08 rejection, unknown, timeout, disconnect and wrong ID keep lock until matching terminal', async () => {
  for (const event of ['REJECTED', 'UNKNOWN', 'TIMEOUT', 'DISCONNECT', 'WRONG']) {
    const f = await fixture('delayed-stop');
    const a = f.create();
    await turn();
    if (event === 'REJECTED' || event === 'UNKNOWN') f.device.cancel = async () => event;
    f.replace(a);
    await turn();
    if (event === 'DISCONNECT') f.device.emit({ type: 'disconnect', behaviorId: f.device.current! });
    if (event === 'WRONG') f.device.result(0, 'someone-else');
    f.time.advance(5000);
    assert.equal(f.status().state, 'Unconfirmed');
    assert.equal(f.status().pendingTaskId, null);
    assert.throws(() => f.create({ requestId: 'third' }), { code: 'BUSY' });
    f.device.result(0);
    await turn();
    assert.equal(f.status().state, 'Stopped');
    assert.deepEqual(f.targets(), ['A']);
  }
});

test('NAV-INT-08 late terminal cannot promote a candidate before the overdue timer runs', async () => {
  const f = await fixture('delayed-stop');
  const a = f.create();
  await turn();
  f.replace(a);
  await turn();
  f.time.value += 5001;
  f.device.result(0);
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.deepEqual(f.targets(), ['A']);
  assert.ok(f.events.some((e) => e.errorCode === 'STOP_TIMEOUT'));
});

test('NAV-INT-05 send rejection during replacement destroys the candidate, even before cancel settles', async () => {
  const f = await fixture('lost-stop');
  let fail!: () => void;
  f.device.send = (id) =>
    new Promise((_, reject) => {
      f.device.current = id;
      fail = () => reject(new Error('send unknown'));
    });
  const a = f.create();
  await turn();
  f.replace(a);
  fail();
  await turn();
  assert.equal(f.status().state, 'Unconfirmed');
  f.device.result(0);
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.equal(f.device.calls.filter((c) => c.type === 'plan').length, 1);
});

test('NAV-INT-10 changed map stops before failed pagination and preserves unresolved stop evidence', async () => {
  const f = await fixture('lost-stop');
  f.create();
  await turn();
  f.device.binding = { ...f.device.binding!, mapRevision: 'v8' };
  f.device.page = async () => {
    throw new Error('unavailable');
  };
  await assert.rejects(f.controller.points(), { code: 'POINTS_REFRESH_FAILED' });
  assert.equal(f.status().state, 'Stopping');
  assert.equal(f.status().mapRevision, 'v8');
  f.time.advance(5000);
  f.controller.changeMap(null);
  assert.equal(f.status().errorCode, 'STOP_TIMEOUT');
  assert.equal(f.status().canControl, false);
});

test('NAV-INT-07 a reopened page can replace and stop by current task ID only', async () => {
  const f = await fixture();
  const a = f.create();
  await turn();
  f.create({ pageInstanceId: 'second', expectedTaskId: a.taskId, pointIds: ['M2:B'] });
  await turn();
  const next = f.status();
  assert.notEqual(next.taskId, a.taskId);
  assert.throws(() => f.stop(a), { code: 'TASK_CONFLICT' });
  f.controller.revoke(scope, pageInstanceId);
  assert.equal(f.status().state, 'Running');
  f.controller.command(scope, 'stop', { pageInstanceId: 'third', taskId: next.taskId, requestId: 'stop' });
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.deepEqual(f.targets(), ['A', 'B']);
});

test('NAV-INT-09 all modes continue without a browser', async () => {
  for (const mode of ['single', 'loop', 'random']) {
    const f = await fixture();
    const a = f.create(mode === 'single' ? {} : { ...loop, mode });
    await turn();
    f.time.advance(60000);
    await turn();
    assert.equal(f.status().state, 'Running');
    assert.equal(f.status().taskId, a.taskId);
    assert.equal(f.device.calls.filter((c) => c.type === 'cancel').length, 0);
    f.device.result(0);
    await turn();
    assert.equal(f.status().state, mode === 'single' ? 'Completed' : 'Running');
    if (mode !== 'single') f.stop(a);
    await turn();
    f.controller.dispose();
  }
});

test('NAV-INT-10 reorder preserves plan; stale version rejected; moving or deleting selected point stops', async () => {
  for (const deletion of [true, false]) {
    const f = await fixture();
    const a = f.create(loop);
    await turn();
    f.device.rows.reverse();
    await f.controller.points();
    assert.throws(() => f.replace(a), { code: 'POINTS_STALE' });
    f.device.result(0);
    await turn();
    assert.deepEqual(f.targets(), ['A', 'C']);
    if (deletion) f.device.rows.shift();
    else f.device.rows[0].x = 14.00001;
    await f.controller.points();
    await turn();
    assert.equal(f.status().state, 'Stopped');
  }
});

test('NAV-INT-11 zero distance is not terminal; result deduplicated; revisions advance without secrets', async () => {
  const f = await fixture();
  const a = f.create(loop);
  await turn();
  const behaviorId = f.device.current!;
  f.device.emit({ type: 'feedback', behaviorId, distanceRemaining: 0 });
  assert.deepEqual(f.targets(), ['A']);
  f.device.result(0, behaviorId);
  f.device.result(0, behaviorId);
  await turn();
  assert.deepEqual(f.targets(), ['A', 'C']);
  assert.ok(f.events.every((e, i) => !i || e.revision > f.events[i - 1].revision));
  assert.equal('leaseToken' in a, false);
  assert.doesNotMatch(JSON.stringify(f.events), /leaseToken|controlEpoch/);
});

test('NAV-INT-10 no extra page requests between legs; changed point blocks next send without refresh', async () => {
  const f = await fixture();
  f.create(loop);
  await turn();
  f.device.rows[2].y = -2;
  f.device.result(0);
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.equal(f.status().reason, 'POINTS_CHANGED');
  assert.deepEqual(f.targets(), ['A']);
  assert.equal(f.device.calls.filter((c) => c.type === 'fetchPoints').length, 1);
});

test('NAV-INT-12 reject unsafe target, foreign scope, unknown map and disabled motion', async () => {
  const f = await fixture();
  f.device.rows = [{ name: 'A OR 1=1', x: 1, y: 2 }];
  const snap = await f.controller.points();
  assert.throws(() => f.create({ pointsVersion: snap.pointsVersion, pointIds: [snap.points[0].id] }), { status: 422 });
  f.device.binding = null;
  await assert.rejects(f.controller.points(), { code: 'MAP_UNVERIFIED' });
  assert.throws(() => f.create(), { status: 403 });
  assert.ok(!f.device.calls.some((c) => ['plan', 'send'].includes(c.type)));
  const g = await fixture();
  const a = g.create();
  assert.throws(
    () =>
      g.controller.command({ ...scope, robotId: 'other' }, 'stop', {
        pageInstanceId,
        taskId: a.taskId,
        requestId: 'stop',
      }),
    { status: 403 },
  );
});

test('NAV-INT-13 revoke before request and after send fences late create or stops pending behavior', async () => {
  const f = await fixture();
  f.controller.revoke(scope, pageInstanceId);
  assert.throws(() => f.create(), { code: 'PAGE_CLOSED' });
  assert.deepEqual(f.targets(), []);
  const g = await fixture('delayed-stop');
  g.create({ visualizationPageInstanceId: 'visual' });
  await turn();
  g.controller.revoke(scope, pageInstanceId);
  assert.equal(g.status().state, 'Stopping');
  assert.equal(g.device.calls.filter((c) => c.type === 'cancel').length, 1);
});

test('NAV-INT-41 statuses correlate a lost revoke with the active creation request', async () => {
  const f = await fixture('delayed-stop');
  assert.equal(f.status().taskRequestId, null);
  const active = f.create();
  assert.equal(active.taskRequestId, 'one');
  await turn();
  const replacement = f.replace(active);
  assert.ok(replacement.pendingTaskId);
  assert.equal(replacement.taskRequestId, 'one');
  assert.equal(f.events.at(-1)?.taskRequestId, 'one');
  f.device.result(9004);
  await turn();
  assert.equal(f.status().taskId, replacement.pendingTaskId);
  assert.equal(f.status().taskRequestId, 'two');
  assert.equal(f.events.at(-1)?.taskRequestId, 'two');
});

test('NAV-INT-08 global alert survives owner exit; verify targets only unresolved behavior and never resumes', async () => {
  const service = new NavigationService({
    mock: true,
    broadcast: () => {},
    robots: {
      async get() {
        return { address: '127.0.0.1', port: 10053 };
      },
    },
  });
  const app = createNavigationRoutes(service);
  const post = (path: string, body: Body) => app.request(base + path, { method: 'POST', body: JSON.stringify(body) });
  const alerts = async () => (await app.request('/api/navigation/alerts')).json();
  await post('/simulator/reset', { scenario: 'lost-stop' });
  const { pointsVersion } = await (await app.request(base + '/points')).json();
  const task = {
    ...loop,
    requestId: '1',
    expectedTaskId: null,
    pointsVersion,
    pageInstanceId,
    visualizationPageInstanceId: 'visual',
  };
  const { taskId } = await (await post('/tasks', task)).json();
  await turn();
  const d = (await service.resolve(scope)).device as Simulator;
  const behaviorId = d.current!;
  service.closePage(scope, 'visual');
  service.detachSolution(scope.solutionId);
  assert.equal((await (await app.request(base + '/status')).json()).state, 'Running');
  assert.equal((await post('/heartbeat', {})).status, 404);
  assert.ok(!d.calls.some((c) => c.type === 'cancel'));
  d.emit({ type: 'disconnect', behaviorId });
  assert.equal((await alerts())[0].taskId, taskId);
  assert.equal((await post('/verify', { taskId: 'another' })).status, 409);
  assert.equal((await post('/verify', { taskId })).status, 200);
  assert.deepEqual(
    d.calls.filter((c) => c.type === 'cancel').map((c) => c.behaviorId),
    [behaviorId, behaviorId],
  );
  await post('/simulator/confirm-stop', {});
  assert.deepEqual(await alerts(), []);
  assert.equal((await post('/tasks', { ...task, requestId: 'new' })).status, 409);
  assert.equal(d.calls.filter((c) => c.type === 'send').length, 1);
});

test('NAV-INT-14 backend switch cycles leave no active plan and preserve distinct overlapping names', async () => {
  const f = await fixture('overlap');
  for (let i = 0; i < 20; i++) {
    const snapshot = await f.controller.points();
    assert.equal(snapshot.points.length, 4);
    f.controller.revoke(scope, `page${i}`);
  }
  assert.deepEqual(f.targets(), []);
  assert.equal(f.status().state, 'Idle');
  f.controller.dispose();
});

test('REST: live sketch lookups are isolated, read-only and rechecked after pagination', async (t) => {
  const events: Status[] = [];
  const service = new NavigationService({
    mock: false,
    broadcast: (event) => events.push(event),
    robots: {
      async get() {
        return { address: '127.0.0.1', port: 22 };
      },
    },
  });
  const app = createNavigationRoutes(service);
  const status = async () => (await app.request(base + '/status')).json();
  const before = await status();
  assert.equal(before.vectorId, null);
  assert.equal(before.mapRevision, null);
  const sketch = '0007-Ab:C';
  const get = (id: string, query = '') =>
    app.request(base + '/points' + query, {
      headers: { 'X-Navigation-Sketch-Id': id },
    });
  const vectors = [
    { id: 'M1', sketch_ids: ['other'] },
    { id: 'M2', sketch_ids: ['old', sketch] },
  ];
  let listing = vectors;
  let switchMap = false;
  const calls: string[] = [];
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init?.method ?? 'GET', 'GET');
    assert.equal(url.origin, 'http://127.0.0.1:10039');
    calls.push(url.pathname + (url.searchParams.get('offset') ?? ''));
    if (url.pathname === '/vectors') return new Response(JSON.stringify({ vectors: listing }));
    assert.match(url.pathname, /^\/vectors\/M[12]\/collections\/cell\/items$/);
    const offset = Number(url.searchParams.get('offset'));
    if (switchMap && offset) listing = [{ id: 'M1', sketch_ids: [sketch] }];
    const items = Array.from({ length: offset ? 1 : 1000 }, (_, i) => ({
      properties: {
        LocationYamlExporterGenID: `P${offset + i}`,
        node: { coordinates: [i, -2.5] },
      },
    }));
    return new Response(JSON.stringify({ items }));
  };
  const unverified = async (response: Response) => {
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'MAP_UNVERIFIED');
  };
  await unverified(await app.request(base + '/points'));
  assert.equal((await get(sketch, '?vectorId=M2')).status, 422);
  assert.deepEqual(calls, []);
  const result = await (await get(sketch)).json();
  assert.deepEqual(calls, [
    '/vectors',
    '/vectors/M2/collections/cell/items0',
    '/vectors/M2/collections/cell/items1000',
    '/vectors',
  ]);
  assert.equal(result.vectorId, 'M2');
  assert.equal(result.sketchId, sketch);
  assert.equal(result.canControl, false);
  assert.ok(result.mapRevision && result.pointsVersion);
  assert.equal(result.points.length, 1001);
  assert.equal(result.points[1000].id, 'M2:P1000');
  const [a, b] = await Promise.all([get('other'), get(sketch)]);
  assert.equal((await a.json()).vectorId, 'M1');
  assert.deepEqual(await b.json(), result);
  await unverified(await get('M2'));
  await unverified(await get(sketch.toLowerCase()));
  listing = [...vectors, { id: 'M3', sketch_ids: [sketch] }];
  await unverified(await get(sketch));
  listing = vectors;
  switchMap = true;
  await unverified(await get(sketch));
  assert.deepEqual(await status(), before);
  assert.deepEqual(events, []);
  assert.equal(
    (
      await app.request(base + '/tasks', {
        method: 'POST',
        body: JSON.stringify({
          requestId: '1',
          pageInstanceId,
          pointsVersion: result.pointsVersion,
        }),
      })
    ).status,
    403,
  );
});

test('REST: simulator isolation, local origin, registered scope, physical aliases, no points until requested', async () => {
  for (const mock of [true, false]) {
    const events: Status[] = [];
    const service = new NavigationService({
      mock,
      broadcast: (event) => events.push(event),
      robots: {
        async get(solutionId) {
          if (solutionId === 'fake') throw new NavigationError(404, 'UNKNOWN_SOLUTION');
          return { address: '127.0.0.1', port: 22 };
        },
      },
    });
    const app = createNavigationRoutes(service);
    const post = (path: string, body: Body) => app.request(base + path, { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await app.request(base + '/points', { headers: { Origin: 'https://invalid.example' } })).status, 403);
    assert.equal((await app.request(base.replace('S1', 'fake') + '/status')).status, 404);
    const status = await app.request(base + '/status');
    assert.equal((await status.json()).canControl, mock);
    assert.equal((await post('/tasks', { address: 'other' })).status, 422);
    const reset = await post('/simulator/reset', { scenario: 'hold', random: 0.25 });
    if (!mock) {
      assert.equal(reset.status, 404);
      assert.equal((await app.request(base + '/points')).status, 503);
      assert.equal((await post('/tasks', { requestId: '1', pageInstanceId })).status, 403);
      continue;
    }
    assert.equal(reset.status, 200);
    assert.deepEqual(await (await app.request(base + '/simulator/calls')).json(), []);
    const snapshot = await (
      await app.request(base + '/points', {
        headers: { 'X-Navigation-Sketch-Id': 'ignored' },
      })
    ).json();
    assert.equal(snapshot.vectorId, 'M2');
    assert.equal(snapshot.canControl, true);
    assert.equal(snapshot.sketchId, undefined);
    const { pointsVersion } = snapshot;
    const body = {
      pageInstanceId,
      requestId: '1',
      expectedTaskId: null,
      pointsVersion,
      mode: 'random',
      pointIds: ['M2:C', 'M2:A', 'M2:B'],
    };
    const accepted = await post('/tasks', body);
    assert.equal(accepted.status, 202);
    const { taskId } = await accepted.json();
    await turn();
    const clone = base.replace('S1', 'S2');
    assert.equal((await (await app.request(clone + '/status')).json()).taskId, taskId);
    const takeover = await app.request(clone + '/tasks', {
      method: 'POST',
      body: JSON.stringify({ ...body, expectedTaskId: taskId }),
    });
    assert.equal(takeover.status, 403);
    for (let i = 0; i < 3; i++) {
      await post('/simulator/result', { errorCode: 0 });
      await turn();
    }
    assert.equal(events.at(-1)?.state, 'Completed');
    assert.doesNotMatch(JSON.stringify(events), /leaseToken|controlEpoch/);
    const device = (await service.resolve(scope)).device as Simulator;
    assert.deepEqual(
      device.calls
        .filter((c) => c.type === 'send')
        .map((c) => c.target!.name)
        .sort(),
      ['A', 'B', 'C'],
    );
    assert.equal(device.calls.filter((c) => c.type === 'fetchPoints').length, 1);
    const previous = events.at(-1)!.revision;
    const next = await post('/simulator/reset', { scenario: 'hold' });
    assert.ok((await next.json()).revision > previous);
    const rebound = await (await app.request(base + '/points')).json();
    await post('/tasks', { ...body, pointsVersion: rebound.pointsVersion });
    await turn();
    service.closeSolution('S1', 'another');
    assert.equal((await service.resolve(scope)).status(scope).state, 'Running');
    service.closeSolution('S1', 'R1');
    await turn();
    assert.equal((await service.resolve(scope)).status(scope).state, 'Stopped');
  }
});

test('NAV-INT-10 reject a stale replacement before stopping the current leg', async () => {
  const f = await fixture();
  const a = f.create();
  await turn();
  f.device.rows[1].x = 6.0001;
  assert.throws(() => f.replace(a), { code: 'POINTS_STALE' });
  assert.equal(f.status().state, 'Running');
  assert.equal(
    f.device.calls.some((call) => call.type === 'cancel'),
    false,
  );
  f.device.rows[0].y = 1;
  f.time.advance(2000);
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.deepEqual(f.targets(), ['A']);
});

test('NAV-INT-12 a lost motion interlock blocks a delayed plan and stops a running task without any browser', async () => {
  for (const running of [false, true]) {
    const f = await fixture();
    let finish!: () => void;
    if (!running)
      f.device.plan = () =>
        new Promise((resolve) => {
          finish = () => resolve('route');
        });
    f.create(loop);
    await turn();
    f.device.allowed = () => false;
    if (running) f.time.advance(2000);
    else finish();
    await turn();
    assert.equal(f.status().state, running ? 'Stopped' : 'Failed');
    assert.equal(f.status().reason, 'MOTION_DISABLED');
    assert.deepEqual(f.targets(), running ? ['A'] : []);
    assert.equal(f.device.calls.filter((call) => call.type === 'cancel').length, Number(running));
  }
});

test('NAV-INT-08 verification stays with the original device after reassignment, even across solutions', async () => {
  const events: (Status & { alertOnly?: boolean })[] = [];
  let port = 22;
  const service = new NavigationService({
    mock: true,
    broadcast: (status) => events.push(status),
    robots: {
      async get() {
        return { address: '127.0.0.1', port };
      },
    },
  });
  service.simulate(await service.resolve(scope), scope, 'reset', { scenario: 'lost-stop' });
  const original = await service.resolve(scope);
  const clone = { ...scope, solutionId: 'S2' };
  assert.equal(await service.resolve(clone), original);
  const { pointsVersion } = await original.points();
  service.create(original, scope, { ...loop, requestId: '1', pageInstanceId, pointsVersion, expectedTaskId: null });
  await turn();
  const device = original.device as Simulator;
  const taskId = original.status(scope).taskId;
  const id = device.current!;
  port = 10053;
  const reassigned = await service.resolve(scope);
  device.emit({ type: 'disconnect', behaviorId: id });
  assert.equal(reassigned.status(scope).state, 'Idle');
  assert.equal(original.status(clone).observer, true);
  assert.equal(service.alerts()[0].taskId, taskId);
  assert.ok(
    events.some((event) => event.state === 'Unconfirmed' && event.alertOnly && event.robotId === scope.robotId),
  );
  assert.throws(() => service.verify(clone, taskId), { code: 'TASK_CONFLICT' });
  assert.equal(service.verify(scope, taskId).state, 'Stopping');
  device.result(9004, id);
  await turn();
  assert.equal(service.alerts().length, 0);
  assert.ok(events.some((event) => event.state === 'Stopped' && event.alertOnly && event.taskId === taskId));
  assert.deepEqual(
    device.calls.filter((c) => c.type === 'cancel').map((c) => c.behaviorId),
    [id, id],
  );
  assert.deepEqual((reassigned.device as Simulator).calls, []);
  await service.shutdown();
});

test('NAV-INT-09 restart drops tasks and alerts and leaves legacy records unused', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'nav-restart-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const options = {
    mock: true,
    directory,
    broadcast: () => {},
    robots: {
      async get() {
        return { address: '127.0.0.1', port: 22 };
      },
    },
  };
  const first = new NavigationService(options);
  first.simulate(await first.resolve(scope), scope, 'reset', { scenario: 'lost-stop' });
  const controller = await first.resolve(scope);
  const { pointsVersion } = await controller.points();
  first.create(controller, scope, {
    ...loop,
    rounds: 0,
    requestId: '1',
    pageInstanceId,
    pointsVersion,
    expectedTaskId: null,
  });
  await turn();
  const device = controller.device as Simulator;
  const behaviorId = device.current!;
  device.emit({ type: 'disconnect', behaviorId });
  const [alert] = first.alerts();
  assert.equal(alert.state, 'Unconfirmed');
  controller.dispose();

  const open = t.mock.method(NavigationChannels.prototype, 'open', async () => {
    throw new Error('Unexpected navigation connection');
  });
  for (const mock of [true, false]) {
    const legacyDirectory = join(directory, mock ? 'navigation-mock' : 'navigation-live');
    mkdirSync(legacyDirectory, { recursive: true });
    const deviceKey = controller.key;
    const legacyFile = join(legacyDirectory, `${digest(deviceKey)}.json`);
    const legacy = JSON.stringify({ ...scope, behaviorId, deviceKey, taskId: alert.taskId, target: alert.target });
    writeFileSync(legacyFile, legacy);

    const restarted = new NavigationService({ ...options, mock });
    const app = createNavigationRoutes(restarted);
    assert.deepEqual(await (await app.request('/api/navigation/alerts')).json(), []);
    const status = await (await app.request(`${base}/status`)).json();
    assert.equal(status.state, 'Idle');
    assert.equal(status.taskId, null);
    assert.equal(status.pendingTaskId, null);
    assert.equal(status.target, null);
    assert.equal(status.reason, null);
    const verify = await app.request(`${base}/verify`, {
      method: 'POST',
      body: JSON.stringify({ taskId: alert.taskId }),
    });
    assert.equal(verify.status, 409);
    const fresh = (await restarted.resolve(scope)).device;
    if (fresh instanceof Simulator) assert.deepEqual(fresh.calls, []);
    assert.equal(open.mock.callCount(), 0);
    assert.equal(readFileSync(legacyFile, 'utf8'), legacy);
    await restarted.shutdown();
  }
});

test('NAV-INT-09 shutdown waits for confirmation or timeout and never starts a replacement', async () => {
  for (const timeout of [true, false]) {
    const f = await fixture('delayed-stop');
    const task = f.create();
    await turn();
    f.replace(task);
    let complete = false;
    const shutdown = f.controller.shutdown().then(() => {
      complete = true;
    });
    await turn();
    assert.equal(complete, false);
    if (timeout) f.time.advance(5000);
    else f.device.result(9004);
    await shutdown;
    assert.deepEqual(f.targets(), ['A']);
    assert.equal(f.status().state, timeout ? 'Unconfirmed' : 'Stopped');
  }
});

test('NAV-INT-19 retry count validation, fresh pose, new IDs and bounded backoff', async () => {
  const f = await fixture();
  for (const retryCount of [null, '1', -1, 1.2, 11]) assert.throws(() => f.create({ retryCount }), { status: 422 });
  f.create();
  for (let i = 0; i < 4; i++) {
    await turn();
    assert.equal(f.status().attemptNumber, i + 1);
    f.device.position.x = i + 7;
    f.device.result(9000, undefined, 'cannot found path, route index: ' + i);
    if (i < 3) {
      f.time.advance(2 ** i * 1000 - 1);
      assert.equal(f.status().state, 'Retrying');
      f.time.advance(1);
    }
  }
  assert.equal(f.status().state, 'Failed');
  assert.equal(f.status().failures.length, 4);
  assert.equal(f.status().failures[3].message, 'cannot found path, route index: 3');
  assert.equal(new Set(f.device.calls.filter((c) => c.type === 'send').map((c) => c.behaviorId)).size, 4);
  assert.deepEqual(
    f.device.calls.filter((c) => c.type === 'plan').map((c) => c.pose!.x),
    [1.25, 7, 8, 9],
  );
});

test('NAV-INT-21 known route failures retry but prechecks, cancellation and unknown outcomes never do', async () => {
  for (const message of [
    'ASSISTED_TELEOPS_ACTIVE',
    'MANUAL_BRAKE_RELEASE_BUTTON_PRESSED',
    'PRECHECK_STATE_UNAVAILABLE',
    'NavigateToPoseBehaviorResult failed',
    'secret=abc',
    '',
  ]) {
    const f = await fixture();
    f.create();
    await turn();
    f.device.result(9000, undefined, message);
    f.time.advance(7000);
    assert.equal(f.status().state, 'Failed');
    assert.equal(f.status().failures[0].retryable, false);
    assert.ok(!JSON.stringify(f.status()).includes('secret=abc'));
    assert.equal(f.targets().length, 1);
  }
  const f = await fixture();
  const plan = f.device.plan.bind(f.device);
  f.device.plan = async () => {
    throw new NavigationError(503, 'ROUTE_TIMEOUT');
  };
  f.create();
  await turn();
  assert.equal(f.status().state, 'Retrying');
  f.device.plan = plan;
  f.time.advance(1000);
  await turn();
  assert.equal(f.targets().length, 1);
  f.device.result(9004);
  assert.equal(f.status().state, 'Stopped');
});

test('NAV-INT-22 stop, revoke, replacement, disposal and late terminal fence the retry timer', async () => {
  for (const action of ['stop', 'revoke', 'replace', 'dispose']) {
    const f = await fixture();
    const a = f.create();
    await turn();
    const id = f.device.current;
    f.device.result(9003);
    f.device.result(0, id);
    assert.equal(f.status().state, 'Retrying');
    if (action === 'stop') f.stop(a);
    if (action === 'revoke') f.controller.revoke(scope, pageInstanceId);
    if (action === 'replace') f.replace(a);
    if (action === 'dispose') f.controller.dispose();
    f.time.advance(2000);
    await turn();
    assert.deepEqual(f.targets(), action === 'replace' ? ['A', 'B'] : ['A']);
    assert.equal(f.device.calls.filter((c) => c.type === 'cancel').length, 0);
    f.controller.dispose();
  }
});

test('NAV-INT-23 shared object persistence, normalized uniqueness and protected references', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'robotops-library-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const catalog = new SiteObjects(dir),
    other = new SiteObjects(dir);
  const gate = catalog.add({ name: '  Access gate ', kind: 'gate' });
  assert.throws(() => other.add({ name: 'ＡＣＣＥＳＳ GATE', kind: 'other' }), { status: 409 });
  assert.throws(() => other.add({ name: ' EMPTY ', kind: 'other' }), { status: 409 });
  assert.throws(() => other.remove('builtin:empty', '1', false), { status: 403 });
  const f = await fixture();
  const snap = f.controller.currentSnapshot!;
  catalog.bind(scope, snap, 'M2:A', {
    ...catalog.bound(scope, snap),
    pointsVersion: snap.pointsVersion,
    objectId: gate.id,
  });
  assert.throws(() => other.remove(gate.id, '1', false), { status: 409 });
  assert.equal(other.list().at(-1)?.references, 1);
  catalog.cleanup(scope.solutionId);
  assert.equal(other.list().at(-1)?.name, 'Access gate');
  other.remove(gate.id, '1', false);
  assert.equal(catalog.list().length, 9);
});

test('NAV-INT-24 formal PDF catalog, geometry constraints, optional fields and strict device projections', () => {
  assert.deepEqual(
    builtins.map((o) => o.name),
    ['Empty', 'bbc', 'cart', 'cart1', 'cart2', 'lazada', 'rainbow', 'charger', 'trailer'],
  );
  for (const o of builtins) {
    if (o.kind === 'charger') {
      assert.equal(parseGeometry(o.perceptionWkt).paths[0].length, 3);
      assert.equal(JSON.parse(chargerInfo(o)).properties.perception.object, 'v_shape');
      assert.throws(() => chargerInfo({ ...o, perceptionWkt: 'LINESTRING(0 0,1 1,2 2)' }), {
        code: 'CHARGER_V_SHAPE_REQUIRED',
      });
      assert.throws(() => carrierAction(o), { code: 'NOT_A_CARRIER' });
      continue;
    }
    const payload = JSON.parse(carrierAction(o).payload);
    assert.equal(payload.name, o.name.toLowerCase());
    if (payload.type === 'cart') assert.equal(parseGeometry(payload.properties.perception.description).paths.length, 4);
    if (payload.type === 'trailer') assert.equal(payload.properties.kinematics.rear_wheel_center, 'POINT(-1.254 0.0)');
  }
  for (const wkt of [
    'POLYGON((0 0,1 0,1 1))',
    'POINT(NaN 1)',
    'POINT(1e300 0)',
    'LINESTRING(1 1,1 1)',
    'POLYGON((0 0,1 1,1 0,0 1,0 0))',
    'MULTIPOINT(' + Array(4097).fill('0 0').join(',') + ')',
  ])
    assert.throws(() => parseGeometry(wkt));
  const library = new SiteObjects();
  const basic = {
    kind: 'carrier',
    name: 'Draft',
    carrierType: 'cart',
    installPointWkt: 'POINT(0 0)',
    footprintWkt: builtins[2].footprintWkt,
  };
  const item = library.add(basic);
  assert.deepEqual(JSON.parse(carrierAction(item).payload).properties, {
    install_point: basic.installPointWkt,
    footprint: basic.footprintWkt,
  });
  assert.throws(() => carrierAction({ ...item, carrierType: 'unknown' }), { status: 422 });
  assert.throws(() => carrierAction({ ...item, perceptionWkt: 'POINT(0 0)' }), { status: 422 });
  const custom = carrierAction({ ...item, carrierType: 'cubic', kinematicsText: '{"param":"forbidden"}' });
  assert.ok(!custom.payload.includes('forbidden'));
});

const trailerFields = {
  name: 'Bay trailer',
  kind: 'carrier',
  carrierType: 'trailer',
  installPointWkt: 'POINT(0.1 -0.2)',
  footprintWkt: builtins[6].footprintWkt,
};
const trailerKinematics = {
  model: '1dof_uncontraint_trailer',
  pivotal_point: 'POINT(-0.315 0.0)',
  rear_wheel_center: 'POINT(-1.254 0.0)',
};

test('NAV-INT-35 independent carrier fields, optional trailer JSON, protected device projection and legacy records', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'robotops-split-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const library = new SiteObjects(dir);
  for (const fields of [
    { carrierType: '' },
    { carrierType: 'empty' },
    { installPointWkt: '' },
    { installPointWkt: 'POINT(0 NaN)' },
    { installPointWkt: 'LINESTRING(0 0,1 1)' },
    { footprintWkt: '' },
    { footprintWkt: 'POINT(0 0)' },
    { footprintWkt: 'POLYGON((0 0,1 0,0 0))' },
    ...[
      'bad',
      'null',
      '[]',
      'true',
      '{"name":"bad"}',
      '{"install_point":"POINT(0 0)"}',
      JSON.stringify({ kinematics: trailerKinematics }),
      JSON.stringify({ type: 'cart' }),
      JSON.stringify({ ...trailerKinematics, pivotal_point: 'POINT(-2 0)' }),
      JSON.stringify({ ...trailerKinematics, model: 'other' }),
      JSON.stringify({ ...trailerKinematics, rear_wheel_center: 'POINT(inf 1)' }),
    ].map((kinematicsText) => ({ kinematicsText })),
  ])
    assert.throws(() => library.add({ ...trailerFields, ...fields }), { status: 422 });
  const draft = library.add(trailerFields);
  assert.throws(() => carrierAction(draft), { code: 'TRAILER_KINEMATICS_REQUIRED' });
  const updated = library.update(
    draft.id,
    { ...trailerFields, revision: '1', kinematicsText: JSON.stringify(trailerKinematics) },
    false,
  );
  const expected = {
    type: 'trailer',
    name: 'studio-' + draft.id + '-v2',
    properties: {
      install_point: trailerFields.installPointWkt,
      footprint: trailerFields.footprintWkt,
      kinematics: trailerKinematics,
    },
  };
  assert.deepEqual(JSON.parse(carrierAction(updated).payload), expected);
  const f = await fixture();
  const snap = f.controller.currentSnapshot!;
  const bound = library.bind(scope, snap, 'M2:A', {
    pointsVersion: snap.pointsVersion,
    bindingsVersion: library.bound(scope, snap).bindingsVersion,
    objectId: draft.id,
  });
  const file = join(dir, '.site-objects', 'v1.json');
  const db = JSON.parse(readFileSync(file, 'utf8'));
  const old = db.objects[0];
  delete old.installPointWkt;
  delete old.carrierType;
  old.kinematicsText = JSON.stringify({
    type: 'trailer',
    install_point: trailerFields.installPointWkt,
    kinematics: trailerKinematics,
  });
  db.objects.push({ ...old, id: 'broken', name: 'Repair', kinematicsText: 'not valid json' });
  db.objects.push({
    ...old,
    id: 'cart',
    name: 'Old cart',
    kinematicsText: '{"type":"cart","install_point":"POINT(0 0)"}',
  });
  writeFileSync(file, JSON.stringify(db));
  const reopened = new SiteObjects(dir);
  const record = reopened.list().find((o) => o.id === draft.id)!;
  assert.equal(record.references, 1);
  assert.equal(record.carrierType, 'trailer');
  assert.equal(record.installPointWkt, trailerFields.installPointWkt);
  assert.deepEqual(JSON.parse(record.kinematicsText), trailerKinematics);
  assert.deepEqual(
    JSON.parse(reopened.manual({ action: 'set', objectId: record.id, revision: '2' }).payload),
    expected,
  );
  const frozen = reopened.freeze(scope, snap, snap.points, bound.bindingsVersion).get('M2:A')!;
  assert.deepEqual(JSON.parse(carrierAction(frozen).payload), expected);
  assert.equal(reopened.list().find((o) => o.id === 'broken')!.kinematicsText, 'not valid json');
  assert.throws(() => reopened.manual({ action: 'set', objectId: 'broken', revision: '2' }), { status: 422 });
  assert.equal(reopened.list().find((o) => o.id === 'cart')!.kinematicsText, '');
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify(db));
  const repaired = reopened.update(
    'broken',
    { ...trailerFields, name: 'Repair', revision: '2', kinematicsText: JSON.stringify(trailerKinematics) },
    false,
  );
  assert.equal(repaired.revision, '3');
  const final = new SiteObjects(dir);
  assert.equal(final.list().find((o) => o.id === repaired.id)?.issue, undefined);
  assert.equal(final.list().find((o) => o.id === record.id)?.references, 1);

  // Editing a library entry must never change the geometry used for unloading an accepted cart.
  const g = await linked(dir);
  const cart = g.catalog.add({ ...builtins[2], name: 'Onboard cart' });
  g.link('B', cart.id);
  await g.controller.manualCarrier(
    scope,
    { action: 'set', objectId: cart.id, revision: cart.revision, requestId: 'manual' },
    undefined,
    () => true,
  );
  const accepted = g.catalog.loaded(g.controller.key);
  assert.equal(accepted, carrierAction(cart).payload);
  const edited = g.catalog.update(cart.id, { ...cart, perceptionWkt: '', name: 'Revised cart' }, false);
  assert.equal(g.catalog.loaded(g.controller.key), accepted);
  assert.equal(g.catalog.list().find((o) => o.id === cart.id)?.references, 1);
  assert.notEqual(carrierAction(edited).payload, accepted);
  g.link('A', 'builtin:empty');
  g.create();
  await turn();
  g.device.result(0);
  await turn();
  assert.equal(g.status().phase, 'Unlift');
  g.device.result(0);
  await turn();
  const detach = g.device.calls.at(-1)!.action!;
  assert.equal(detach.kind, 'undock_from_cage');
  assert.ok('info' in detach && detach.info === accepted);
  g.device.result(0);
  await turn();
  assert.equal(g.status().state, 'Completed');
});

test('NAV-INT-36 API guards revisions and running references while retaining links', async (t) => {
  const service = new NavigationService({
    mock: true,
    broadcast: () => {},
    robots: {
      async get() {
        return { address: '127.0.0.1', port: 22 };
      },
    },
  });
  const app = createNavigationRoutes(service);
  const request = (path: string, body: Body, method = 'POST') =>
    app.request(path, { method, body: JSON.stringify(body) });
  const root = '/api/site-objects';
  const fields = { ...trailerFields, kinematicsText: JSON.stringify(trailerKinematics) };
  for (const key of ['name', 'kind', 'carrierType', 'footprintWkt', 'installPointWkt']) {
    assert.equal((await request(root, { ...fields, [key]: '' })).status, 422);
  }
  assert.equal((await request(root, { ...fields, source: 'builtin' })).status, 422);
  const created = await request(root, fields);
  assert.equal(created.status, 201);
  const { id, revision } = await created.json();
  const put = (body: Body) => request(root + '/' + id, { ...fields, revision, ...body }, 'PUT');
  assert.equal((await request(root + '/builtin:cart', { ...fields, revision }, 'PUT')).status, 403);
  assert.equal((await put({ name: '  CaRt ' })).status, 409);
  assert.equal((await put({ installPointWkt: '' })).status, 422);
  assert.equal((await put({ kinematicsText: '{"kinematics":{}}' })).status, 422);
  await request(base + '/simulator/reset', { scenario: 'delayed-stop' });
  const controller = await service.resolve(scope);
  t.after(() => controller.dispose());
  const snap = await (await app.request(base + '/points')).json();
  const bind = (point: string, objectId: string, bindingsVersion: string) =>
    request(
      base + '/points/M2:' + point + '/object',
      { objectId, bindingsVersion, pointsVersion: snap.pointsVersion },
      'PUT',
    );
  const bound = await (await bind('A', id, snap.bindingsVersion)).json();
  const modified = await put({ name: 'Updated' });
  assert.equal(modified.status, 200);
  assert.equal((await modified.json()).revision, '2');
  assert.equal((await put({})).status, 409);
  const task = {
    pageInstanceId,
    requestId: 'new',
    expectedTaskId: null,
    pointsVersion: snap.pointsVersion,
    mode: 'single',
    pointIds: ['M2:A'],
    bindingsVersion: bound.bindingsVersion,
  };
  assert.equal((await request(base + '/tasks', task)).status, 409);
  const current = await (await app.request(base + '/points')).json();
  assert.notEqual(current.bindingsVersion, bound.bindingsVersion);
  assert.equal(current.points.find((p: { name: string }) => p.name === 'A')?.objectId, id);
  const next = service.catalog.add({ ...fields, name: 'Next' });
  const both = await (await bind('B', next.id, current.bindingsVersion)).json();
  const write = controller.manualCarrier(
    scope,
    { action: 'set', objectId: id, revision: '2', requestId: 'manual' },
    undefined,
    () => true,
  );
  assert.throws(() => service.updateObject(id, { ...fields, revision: '2' }), { code: 'OBJECT_IN_USE' });
  await write;
  const first = await request(base + '/tasks', { ...task, requestId: 'start', bindingsVersion: both.bindingsVersion });
  assert.equal(first.status, 202);
  const { taskId } = await first.json();
  await turn();
  assert.equal((await put({ revision: '2' })).status, 409);
  const replacing = await request(base + '/tasks', {
    ...task,
    requestId: 'replace',
    expectedTaskId: taskId,
    pointIds: ['M2:B'],
    bindingsVersion: both.bindingsVersion,
  });
  assert.equal(replacing.status, 202);
  assert.deepEqual(new Set(controller.status(scope).usedObjectIds), new Set([id, next.id]));
  for (const item of [{ id, revision: '2' }, next]) {
    assert.throws(() => service.updateObject(item.id, { ...fields, revision: item.revision }), {
      code: 'OBJECT_IN_USE',
    });
  }
});

async function linked(dir?: string) {
  const catalog = new SiteObjects(dir);
  const f = await fixture('hold', catalog);
  const snap = f.controller.currentSnapshot!;
  const link = (name: string, objectId: string | null) =>
    catalog.bind(scope, snap, 'M2:' + name, {
      objectId,
      pointsVersion: snap.pointsVersion,
      bindingsVersion: catalog.bound(scope, snap).bindingsVersion,
    });
  const bound = link('A', 'builtin:cart');
  const create = (body: Body = {}) =>
    f.create({ bindingsVersion: catalog.bound(scope, snap).bindingsVersion, ...body });
  return { ...f, catalog, snap, link, bound, create };
}
test('NAV-INT-25 stale version and moved point cannot acquire an arrival action', async () => {
  const f = await linked();
  f.link('A', 'builtin:cart1');
  assert.throws(() => f.create({ bindingsVersion: f.bound.bindingsVersion }), { status: 409 });
  const moved = { ...f.snap, points: f.snap.points.map((p) => ({ ...p, x: p.x + 0.0001 })) };
  assert.throws(() => f.catalog.freeze(scope, moved, moved.points, f.catalog.bound(scope, moved).bindingsVersion), {
    code: 'STALE_OBJECT_BINDING',
  });
  assert.equal(f.catalog.freeze({ ...scope, robotId: 'R2' }, f.snap, f.snap.points, undefined).size, 0);
  f.create();
  await turn();
  f.link('A', null);
  assert.equal(f.controller.uses('builtin:cart1'), true);
  for (const phase of ['Navigate', 'Dock', 'Lift']) {
    assert.equal(f.status().phase, phase);
    f.device.result(0);
    await turn();
  }
  assert.equal(f.status().carrierWrite?.name, 'cart1');
});
test('NAV-INT-27 unresolved parameter writes survive restart and require explicit resolution', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'robotops-pending-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = await linked(dir);
  f.link('A', 'builtin:bbc');
  f.device.carrierResult = 'unknown';
  f.create();
  await turn();
  f.device.result(0);
  await turn();
  assert.equal(f.status().state, 'Failed');
  const g = await linked(dir);
  assert.equal(g.status().carrierWrite?.state, 'unknown');
  assert.throws(() => g.create(), { code: 'CARRIER_WRITE_UNRESOLVED' });
  const body = { action: 'clear', requestId: 'clear' };
  assert.throws(() => g.controller.manualCarrier(scope, body, undefined, () => true), {
    code: 'VERIFY_CARRIER_ON_SITE',
  });
  await g.controller.manualCarrier(
    scope,
    { ...body, resolveOperationId: g.status().carrierWrite?.operationId },
    undefined,
    () => true,
  );
  assert.equal(g.status().carrierWrite?.state, 'accepted');
  assert.deepEqual(g.targets(), []);
});
test('NAV-INT-28 arrival is consumed once per visit, never on zero distance or an old result', async () => {
  const f = await linked();
  f.link('B', 'builtin:charger');
  f.link('C', 'builtin:empty');
  f.create({ mode: 'loop', pointIds: ['M2:A', 'M2:B', 'M2:C'], rounds: 2 });
  const sequence = [
    'Navigate',
    'Dock',
    'Lift',
    'Navigate',
    'Dock to charge',
    'Undock from charge',
    'Navigate',
    'Unlift',
    'Undock',
  ];
  for (const phase of [...sequence, ...sequence]) {
    await turn();
    assert.equal(f.status().phase, phase);
    const id = f.device.current!;
    f.device.emit({ type: 'feedback', behaviorId: id, distanceRemaining: 0 });
    assert.equal(f.status().state, 'Running');
    f.device.result(0, id);
    f.device.result(0, id);
  }
  await turn();
  assert.equal(f.status().state, 'Completed');
  assert.deepEqual(
    f.device.calls.filter((c) => c.type === 'setCarrier').map((c) => JSON.parse(c.payload!).type),
    ['cart', 'empty', 'cart', 'empty'],
  );
});
test('NAV-INT-29 pending final write blocks replacements and late acknowledgement cannot resume a stopped loop', async () => {
  const f = await linked();
  let finish!: () => void;
  f.device.setCarrier = () =>
    new Promise((resolve) => {
      finish = () => resolve({ successful: true, reason: 'Success' });
    });
  f.link('A', 'builtin:bbc');
  const a = f.create(loop);
  await turn();
  f.device.result(0);
  await turn();
  assert.equal(f.status().state, 'ApplyingCarrier');
  assert.equal(f.status().retryCount, 0);
  assert.throws(() => f.replace(a), { status: 409 });
  assert.throws(
    () => f.controller.manualCarrier(scope, { requestId: 'test', action: 'clear' }, undefined, () => true),
    { status: 409 },
  );
  f.stop(a);
  finish();
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.equal(f.status().carrierWrite?.state, 'accepted');
  assert.deepEqual(f.targets(), ['A']);
});

test('NAV-INT-31 trim the matching Marie overview and cell list, including a node-less cell', async () => {
  const f = await linked();
  const pose = await f.device.pose(),
    target = f.snap.points[1];
  const route = JSON.parse(await f.device.plan('M2', pose, target));
  route.features.at(-1).properties.interactive_dir = 0.25;
  route.features.splice(3, 0, { properties: { type: 'segment' } });
  const cut = approach(JSON.stringify(route), pose, target);
  assert.equal(cut.yaw, 3.39);
  const features = JSON.parse(cut.route!).features;
  assert.deepEqual(
    features.map((p: { properties: { type: string } }) => p.properties.type),
    ['overview', 'start', 'end'],
  );
  assert.deepEqual(features[0].geometry.coordinates, [
    [pose.x, pose.y],
    [5, 4],
  ]);
  assert.deepEqual(features[2].properties.node.coordinates, [5, 4]);
  const dock = JSON.parse(cut.dockRoute).features;
  assert.deepEqual(dock[0].geometry.coordinates, [
    [5, 4],
    [target.x, target.y],
  ]);
  assert.deepEqual(dock[1].properties, { ...route.features[2].properties, type: 'start' });
  assert.deepEqual(dock.slice(2), route.features.slice(3));
  route.features.splice(2, 2);
  route.features[0].geometry.coordinates.splice(1, 1);
  const raw = JSON.stringify(route);
  assert.equal(approach(raw, { ...pose, x: pose.x + 0.25 }, target).route, null);
  assert.throws(() => approach(raw, { ...pose, x: pose.x + 0.251 }, target), { code: 'DOCK_STAGING_TOO_FAR' });
  assert.throws(() => approach(raw, pose, { ...target, name: 'wrong' }), { code: 'INVALID_DOCK_ROUTE' });
  route.features[0].geometry.coordinates[1][0]++;
  assert.throws(() => approach(JSON.stringify(route), pose, target), { code: 'INVALID_DOCK_ROUTE' });
  f.link('B', 'builtin:cart');
  const drift = await linked();
  drift.link('B', 'builtin:cart');
  drift.device.plan = async () => {
    drift.device.position.x += 0.251;
    return raw;
  };
  drift.create({ pointIds: ['M2:B'] });
  await turn();
  assert.equal(drift.status().errorCode, 'DOCK_STAGING_TOO_FAR');
  assert.ok(!drift.device.calls.some((call) => call.type === 'send' || call.action));
  f.device.plan = async () => raw;
  f.create({ pointIds: ['M2:B'] });
  await turn();
  assert.deepEqual(f.targets(), []);
  assert.equal(f.status().phase, 'Dock');
  const action = f.device.calls.at(-1)?.action;
  assert.ok(action?.kind === 'dock_to_cage');
  assert.equal(action.referenceRoute, raw);
  f.device.result(0);
  await turn();
  assert.equal(f.status().phase, 'Lift');
  f.device.result(4);
  await turn();
  assert.equal(f.status().state, 'Failed');
  assert.equal(f.status().carrierWrite, undefined);
});

test('NAV-INT-32 persist the last sensed cart for Empty, clear before undocking, never replay lifting', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nav-cart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const f = await linked(dir);
  f.create();
  await turn();
  for (let i = 0; i < 3; i++) {
    f.device.result(0);
    await turn();
  }
  assert.equal(f.status().state, 'Completed');
  const g = await linked(dir);
  g.link('A', 'builtin:empty');
  const task = g.create();
  await turn();
  g.device.result(0);
  await turn();
  assert.equal(g.status().phase, 'Unlift');
  g.device.result(0);
  await turn();
  assert.equal(g.status().carrierWrite?.type, 'empty');
  assert.equal(g.status().phase, 'Undock');
  assert.equal(g.catalog.loaded(g.controller.key), undefined);
  const first = g.device.calls.at(-1)!.action!;
  assert.ok('info' in first && JSON.parse(first.info).name === 'cart');
  g.device.result(3);
  await turn();
  g.time.advance(1000);
  await turn();
  assert.deepEqual(g.device.calls.at(-1)?.action, first);
  g.stop(task);
  await turn();
  assert.equal(g.status().state, 'Stopped');
  assert.equal(g.device.calls.filter((c) => c.type === 'setCarrier').length, 1);
  assert.equal(g.device.calls.filter((c) => c.action?.kind === 'lift').length, 1);
  for (const name of [null, 'bbc']) {
    const h = await linked();
    if (name)
      await h.controller.manualCarrier(
        scope,
        { action: 'set', objectId: 'builtin:' + name, revision: '1', requestId: 'manual' },
        undefined,
        () => true,
      );
    h.link('A', 'builtin:empty');
    h.create();
    await turn();
    h.device.result(0);
    await turn();
    assert.equal(h.status().state, 'Completed');
    assert.equal(h.status().carrierWrite?.type, 'empty');
    assert.ok(!h.device.calls.some((c) => c.action));
  }
});

test('NAV-INT-33 include unselected chargers, verify departure and cap retries even on false success', async () => {
  for (const offset of [0.84, 1, 1.001]) {
    const f = await linked();
    f.link('A', 'builtin:charger');
    f.device.position.x += offset;
    f.create({ pointIds: ['M2:B'], retryCount: 0 });
    await turn();
    if (offset > 1) {
      assert.deepEqual(f.targets(), ['B']);
      f.controller.dispose();
      continue;
    }
    const original = f.device.position;
    f.device.pose = async () => ({ ...original, timestamp: f.time.now(), receivedAt: f.time.monotonic() });
    for (let i = 0; i < 4; i++) {
      assert.equal(f.status().phase, 'Undock from charge');
      f.device.result(0);
      f.device.position = original;
      await turn();
      if (i < 3) {
        assert.equal(f.status().state, 'Retrying');
        f.time.advance(1000 * 2 ** i);
        await turn();
      }
    }
    assert.equal(f.status().state, 'Failed');
    assert.equal(f.status().errorCode, 'STILL_AT_CHARGER');
    assert.match(f.status().failures.at(-1)!.message, /within 1\.0 m/);
    assert.equal(f.device.calls.filter((c) => c.action).length, 4);
    assert.ok(!f.device.calls.some((c) => c.type === 'plan'));
  }
  const library = new SiteObjects();
  const f = await fixture('hold', library);
  f.device.rows[1] = { name: 'B', x: 1.35, y: -2.5 };
  await f.controller.points();
  const snap = f.controller.currentSnapshot!;
  for (const point of snap.points.slice(0, 2))
    library.bind(scope, snap, point.id, {
      pointsVersion: snap.pointsVersion,
      bindingsVersion: library.bound(scope, snap).bindingsVersion,
      objectId: 'builtin:charger',
    });
  f.create({
    pointIds: ['M2:C'],
    pointsVersion: snap.pointsVersion,
    bindingsVersion: library.bound(scope, snap).bindingsVersion,
  });
  await turn();
  assert.equal(f.status().errorCode, 'MULTIPLE_CHARGERS_NEARBY');
  assert.ok(!f.device.calls.some((c) => c.type === 'plan' || c.action));
});

test('NAV-INT-33 only a new pose outside the radius releases navigation at the observed charger', async () => {
  const f = await linked();
  f.link('A', 'builtin:charger');
  const station = f.snap.points[0];
  // Replay the observed robot-to-charger displacement in the fixture map.
  let location = { x: station.x + 0.50691, y: station.y - 0.6702 };
  f.device.pose = async () => ({ ...location, timestamp: f.time.now(), receivedAt: f.time.monotonic() });
  f.create({ pointIds: ['M2:B'] });
  await turn();
  for (const distance of [1, 1.001]) {
    assert.equal(f.status().phase, 'Undock from charge');
    assert.deepEqual(f.targets(), []);
    location = { x: station.x + distance, y: station.y };
    f.device.result(0);
    await turn();
    if (distance === 1) {
      assert.equal(f.status().state, 'Retrying');
      assert.ok(!f.device.calls.some((call) => call.type === 'plan'));
      f.time.advance(1000);
      await turn();
    }
  }
  assert.deepEqual(f.targets(), ['B']);
  f.controller.dispose();
});

test('NAV-INT-33 a new pose after departure works even when the robot clock is behind Studio', async () => {
  const f = await linked();
  f.link('A', 'builtin:charger');
  let samples = 0;
  f.device.pose = async () => {
    samples++;
    return { ...f.device.position, timestamp: f.time.now() - 3600000, receivedAt: f.time.monotonic() };
  };
  f.create({ pointIds: ['M2:B'] });
  await turn();
  assert.equal(f.status().phase, 'Undock from charge');
  assert.equal(samples, 2);
  assert.ok(!f.device.calls.some((call) => call.type === 'plan'));
  f.time.advance(100);
  f.device.result(0);
  await turn();
  assert.equal(samples, 4);
  assert.deepEqual(f.targets(), ['B']);
  assert.equal(f.device.calls.find((call) => call.type === 'plan')?.pose?.x, f.device.position.x);
  f.controller.dispose();
});

test('NAV-INT-33 stop during departure verification fences a late pose and unverified poses block dispatch', async () => {
  for (const canceled of [true, false]) {
    const f = await linked();
    f.link('A', 'builtin:charger');
    const task = f.create({ pointIds: ['M2:B'] });
    await turn();
    let publish!: () => void;
    f.device.pose = () =>
      new Promise((resolve) => {
        publish = () =>
          resolve({
            x: 5,
            y: 0,
            timestamp: f.time.now() + 3600000,
            receivedAt: f.time.monotonic() - (canceled ? 0 : 1),
          });
      });
    f.device.result(0);
    assert.equal(f.status().phase, 'Verify departure');
    if (canceled) f.stop(task);
    publish();
    await turn();
    assert.equal(f.status().state, canceled ? 'Stopped' : 'Failed');
    if (!canceled) assert.equal(f.status().errorCode, 'CHARGER_DEPARTURE_UNVERIFIED');
    assert.deepEqual(f.targets(), []);
  }
});

test('NAV-INT-34 unknown action failure with a zero code cannot advance to Lift', async () => {
  const f = await linked();
  f.create();
  await turn();
  f.device.result(0);
  await turn();
  assert.equal(f.status().phase, 'Dock');
  f.device.emit({ type: 'result', behaviorId: f.device.current!, success: false, errorCode: 0 });
  assert.equal(f.status().state, 'Retrying');
  assert.equal(f.status().phase, 'Dock');
  assert.equal(f.status().errorCode, '0');
  assert.match(f.status().failures[0].message, /without a detailed reason/);
  assert.ok(!f.device.calls.some((call) => call.action?.kind === 'lift'));
  f.controller.dispose();
});

test('NAV-INT-33 stop a charging retry before the next attempt and never cancel an unrelated behavior', async () => {
  const f = await linked();
  f.link('A', null);
  f.link('B', 'builtin:charger');
  const task = f.create({ pointIds: ['M2:B'], retryCount: 0 });
  await turn();
  f.device.result(0);
  await turn();
  assert.equal(f.status().phase, 'Dock to charge');
  f.device.result(5);
  assert.equal(f.status().failures.at(-1)?.message, 'Failed to detect dock');
  await turn();
  assert.equal(f.status().state, 'Retrying');
  f.stop(task);
  f.time.advance(8000);
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.equal(f.device.calls.filter((c) => c.action).length, 1);
  assert.equal(f.device.calls.filter((c) => c.type === 'cancel').length, 0);
});
