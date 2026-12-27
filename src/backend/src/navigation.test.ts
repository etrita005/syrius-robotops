import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNavigationRoutes } from './routes/navigationRoutes.js';
import { NavigationController, type Body, type Clock } from './services/navigation/controller.js';
import { NavigationError, readPoints } from './services/navigation/points.js';
import { PendingStore } from './services/navigation/pending.js';
import { NavigationService } from './services/navigation/service.js';
import { Simulator } from './services/navigation/simulator.js';

const scope = { solutionId: 'S1', robotId: 'R1' };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const base = '/api/solutions/S1/robots/R1/navigation';
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, x: i, y: -1 }));
const pageInstanceId = 'page-1';
const loop = { mode: 'loop', pointIds: ['M2:C', 'M2:A'] };
type Status = ReturnType<NavigationController['status']>;
type Accepted = Status & { controlEpoch: number; leaseToken: string };

class ManualClock implements Clock {
  value = Date.now();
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
    for (const [fn, at] of this.timers)
      if (at <= this.value) {
        this.timers.delete(fn);
        fn();
      }
  }
}

async function fixture(scenario = 'hold', store = new PendingStore()) {
  const device = new Simulator('device', scenario);
  const time = new ManualClock();
  device.pose = async () => ({ ...device.position, timestamp: time.now() });
  const events: Status[] = [];
  const controller = new NavigationController(
    'device',
    device,
    device.binding,
    true,
    store,
    () => events.push(controller.status(scope)),
    () => 0.25,
    time,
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
  const create = (extra: Body = {}) => controller.command(scope, 'tasks', { ...task, ...extra }) as Accepted;
  function proof(a: Accepted) {
    return { pageInstanceId, controlEpoch: a.controlEpoch, leaseToken: a.leaseToken };
  }
  const replace = (a: Accepted) =>
    create({ ...proof(a), requestId: 'two', expectedTaskId: a.taskId, pointIds: ['M2:B'] });
  const stop = (a: Accepted) => controller.command(scope, 'stop', { ...proof(a), taskId: a.taskId, requestId: 'stop' });
  const status = () => controller.status(scope);
  const targets = () => device.calls.filter((call) => call.type === 'send').map((call) => call.target!.name);
  return { controller, device, snapshot, events, status, create, replace, stop, targets, task, proof, time };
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

test('NAV-INT-04 each segment uses latest pose; stale localization, empty route and explicit failure stop the plan', async () => {
  for (const code of ['POSE_INVALID', 'EMPTY_ROUTE', '17']) {
    const f = await fixture();
    f.create({ ...loop, rounds: 2 });
    await turn();
    if (code === 'POSE_INVALID') f.device.pose = async () => ({ x: 0, y: 0, timestamp: 0 });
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
  assert.throws(() => f.create({ pageInstanceId: 'second', expectedTaskId: a.taskId }), { code: 'NOT_OWNER' });
  assert.throws(() => f.controller.heartbeat({ ...scope, solutionId: 'S2' }, f.proof(a)), { code: 'NOT_OWNER' });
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

test('NAV-INT-07 other page cannot stop, replace, renew or revoke the owner', async () => {
  const f = await fixture();
  const a = f.create();
  await turn();
  const other = { ...f.proof(a), pageInstanceId: 'page-2' };
  assert.throws(() => f.controller.command(scope, 'stop', { ...other, taskId: a.taskId, requestId: 'stop' }), {
    code: 'NOT_OWNER',
  });
  assert.throws(() => f.create({ ...other, expectedTaskId: a.taskId }), { code: 'NOT_OWNER' });
  f.time.advance(6000);
  assert.throws(() => f.controller.heartbeat(scope, other), { code: 'NOT_OWNER' });
  f.controller.revoke(scope, other.pageInstanceId);
  assert.equal(f.status().state, 'Running');
  f.time.advance(2000);
  await turn();
  assert.equal(f.status().reason, 'LEASE_EXPIRED');
  assert.equal(f.status().state, 'Stopped');
});

test('NAV-INT-09 only owner heartbeat renews, restart queries persisted behavior without resuming', async (t) => {
  const f = await fixture();
  const a = f.create();
  await turn();
  f.time.advance(2000);
  f.controller.heartbeat(scope, f.proof(a));
  f.time.advance(7999);
  assert.equal(f.status().state, 'Running');
  f.time.advance(1);
  await turn();
  assert.equal(f.status().reason, 'LEASE_EXPIRED');
  assert.equal(f.status().state, 'Stopped');
  assert.throws(() => f.controller.heartbeat(scope, f.proof(a)), { status: 409 });
  const dir = mkdtempSync(join(tmpdir(), 'nav-int-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const g = await fixture('hold', new PendingStore(dir));
  g.create(loop);
  await turn();
  const id = g.device.current!;
  g.controller.dispose();
  const h = await fixture('hold', new PendingStore(dir));
  assert.equal(h.status().state, 'Unconfirmed');
  assert.ok(h.device.calls.some((c) => c.type === 'query' && c.behaviorId === id));
  h.device.result(0, id);
  assert.equal(h.status().state, 'Stopped');
  assert.equal(new PendingStore(dir).records.size, 0);
  assert.deepEqual(h.targets(), []);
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
  assert.ok(!JSON.stringify(f.events).includes(a.leaseToken));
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

test('NAV-INT-12 reject unsafe target, forged lease, unknown map and disabled motion', async () => {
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
  assert.throws(() => g.stop({ ...a, leaseToken: 'forged' }), { status: 403 });
});

test('NAV-INT-13 revoke before request and after send fences late create or stops pending behavior', async () => {
  const f = await fixture();
  f.controller.revoke(scope, pageInstanceId);
  assert.throws(() => f.create(), { code: 'PAGE_CLOSED' });
  assert.deepEqual(f.targets(), []);
  const g = await fixture('delayed-stop');
  g.create({ visualizationPageInstanceId: 'visual' });
  await turn();
  g.controller.revoke(scope, 'visual');
  assert.equal(g.status().state, 'Stopping');
  assert.equal(g.device.calls.filter((c) => c.type === 'cancel').length, 1);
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
    const { taskId, controlEpoch, leaseToken } = await accepted.json();
    await turn();
    const clone = base.replace('S1', 'S2');
    assert.equal((await (await app.request(clone + '/status')).json()).taskId, taskId);
    const takeover = await app.request(clone + '/tasks', {
      method: 'POST',
      body: JSON.stringify({ ...body, expectedTaskId: taskId, controlEpoch, leaseToken }),
    });
    assert.equal(takeover.status, 403);
    for (let i = 0; i < 3; i++) {
      await post('/simulator/result', { errorCode: 0 });
      await turn();
    }
    assert.equal(events.at(-1)?.state, 'Completed');
    assert.ok(!JSON.stringify(events).includes(leaseToken));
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
  assert.throws(() => f.controller.heartbeat(scope, f.proof(a)), { code: 'POINTS_STALE' });
  await turn();
  assert.equal(f.status().state, 'Stopped');
  assert.deepEqual(f.targets(), ['A']);
});

test('NAV-INT-12 a lost motion interlock blocks a delayed plan and revokes an active lease', async () => {
  for (const running of [false, true]) {
    const f = await fixture();
    let finish!: () => void;
    if (!running)
      f.device.plan = () =>
        new Promise((resolve) => {
          finish = () => resolve('route');
        });
    const a = f.create(loop);
    await turn();
    f.device.allowed = () => false;
    if (running) assert.throws(() => f.controller.heartbeat(scope, f.proof(a)), { status: 403 });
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

test('NAV-INT-09 restart exposes a pending task and verifies it without recreating the plan', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'nav-recovery-'));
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
  const id = (controller.device as Simulator).current;
  controller.dispose();
  const restarted = new NavigationService(options);
  const recovered = await restarted.resolve(scope);
  const [alert] = restarted.alerts();
  assert.equal(alert.taskId, controller.status(scope).taskId);
  assert.equal(alert.state, 'Unconfirmed');
  restarted.verify(scope, alert.taskId);
  await turn();
  assert.equal(recovered.status(scope).state, 'Stopped');
  assert.deepEqual(restarted.alerts(), []);
  const calls = (recovered.device as Simulator).calls;
  assert.ok(calls.some((c) => c.type === 'query' && c.behaviorId === id));
  assert.ok(calls.some((c) => c.type === 'cancel' && c.behaviorId === id));
  assert.ok(!calls.some((c) => c.type === 'send' || c.type === 'plan'));
  await restarted.shutdown();
});

test('NAV-INT-09 shutdown waits for confirmation or timeout and never starts a replacement', async () => {
  for (const timeout of [true, false]) {
    const store = new PendingStore();
    const f = await fixture('delayed-stop', store);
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
    assert.equal(store.records.size, Number(timeout));
  }
});
