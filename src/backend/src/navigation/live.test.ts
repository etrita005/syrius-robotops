import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { createHash, generateKeyPairSync } from 'node:crypto';
import ssh2 from 'ssh2';
import { Server, ServerCredentials, type ServerWritableStream, type handleUnaryCall } from '@grpc/grpc-js';
import protobuf from 'protobufjs';
import WebSocket, { WebSocketServer } from 'ws';
import { getVisualizationSshHostVerifier } from '../config.js';
import { NavigationService } from '../services/navigation/service.js';
import { createNavigationRoutes } from '../routes/navigationRoutes.js';
import { readPoints } from '../services/navigation/points.js';
import type { Binding, DeviceEvent } from '../services/navigation/types.js';
import { NavigationController } from '../services/navigation/controller.js';
import { bindLoopback, createLiveNavigationAdapter } from './live.js';
import { protobufProfile } from './protobuf.js';
import { NavigationChannels } from './channels.js';

const address = '127.0.0.1';
const map: Binding = { deviceKey: 'R', vectorId: 'M2', mapRevision: 'v7', frame: 'map', unit: 'm' };
const binding = async () => map;
const testClock = { now: Date.now, monotonic: () => performance.now(), schedule: () => () => {} };
const target = { id: 'M2:A', name: 'A', x: 1.25, y: -2.5 };
const pose = { x: 2.123456789, y: -5, yaw: 0, timestamp: 1780000000000 };
function routeTo(name: string, x: number) {
  return JSON.stringify({
    type: 'FeatureCollection',
    status: 'successful',
    features: [
      { properties: { type: 'overview' } },
      { properties: { type: 'start' } },
      { properties: { type: 'end', LocationYamlExporterGenID: name, node: { coordinates: [x, -2.5] } } },
    ],
  });
}
const route = routeTo('A', 1.25);
const expectedProperties = [
  { key: 'REFERENCE_ROUTE', value: route },
  { key: 'BehaviorRequestExecutionMode', value: 'BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE' },
];

async function httpFixture(t: TestContext, listenPort = 0) {
  const calls: URL[] = [];
  const plans: object[] = [];
  const item = (name: string, x: number) => ({
    properties: { LocationYamlExporterGenID: name, node: { coordinates: [x, -2.5] } },
  });
  const data = {
    items: [item('A', 1.25), item('A', 1.25), item('B', 1), item('B', 2), item('', 1)],
    failPage: false,
    repeat: false,
    route,
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    calls.push(url);
    if (url.pathname === '/vectors')
      return res.end(
        JSON.stringify({
          vectors: [
            { id: 'M1', sketch_ids: [] },
            { id: 'M2', sketch_ids: ['floor-1'] },
          ],
        }),
      );
    if (url.pathname === '/vectors/M2/collections/cell/items') {
      const offset = Number(url.searchParams.get('offset'));
      if (offset && data.failPage) return res.writeHead(503).end();
      return res.end(JSON.stringify({ features: data.repeat ? data.items : data.items.slice(offset, offset + 1000) }));
    }
    if (url.pathname === '/vectors/M2/routes' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      plans.push(JSON.parse(body));
      return res.end(body.includes("LocationYamlExporterGenID = 'B'") ? routeTo('B', 3) : data.route);
    }
    res.writeHead(404).end();
  });
  server.listen(listenPort, address);
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { calls, plans, data, item, port: (server.address() as AddressInfo).port };
}

// Decode the wire independently of the client. These endpoints only bind to loopback.
const { root } = protobuf.parse(`syntax = "proto3";
  message Timestamp { int64 seconds = 1; int32 nanos = 2; }
  message Envelope { string type_url = 1; bytes value = 2; }
  message Subscribe { string device = 2; string topic = 3; }
  message Sample { string device = 2; Envelope payload = 3; }
  message Flag { bool value = 1; }
  message CurrentPose { double x = 1; double y = 2; double theta = 3; double wall_time = 5; string crs_id = 6; }
  message Pair { string key = 1; string value = 2; }
  message SendBehaviorRequest { Timestamp timestamp = 1; string behavior_id = 2; string behavior_name = 3;
    Timestamp not_after = 4; Envelope payload = 5; repeated Pair properties = 6; }
  message CancelBehaviorRequest { Timestamp timestamp = 1; string behavior_id = 2; }
  message CancelBehaviorReply { string behavior_id = 2; int32 status = 3; }
  message Data { Envelope payload = 1; }
  message Behavior { string behavior_id = 2; string behavior_name = 3; Data feedback = 4; Data result = 5; }
  message XYZ { float x=1;float y=2;float z=3; }
  message DockPose { XYZ position=2; }
  message DockStamped { DockPose pose=2; }
  message DockBehavior { DockStamped dock_pose=3; string dock_info=4; }
  message UndockBehavior { string dock_info=1; }
  message DockReply {bool success=1;int32 code=2;string message=4;}
  message UndockReply {bool success=1;int32 code=2;string message=3;}
  message LiftReply {bool success=1;int32 code=3;string message=4;}
  message Feedback { float distance_remaining = 5; }
  message Value { string string_value = 4; }
  message Param {string name = 1; Value value = 2;}
  message SetDeviceParametersRequest {Timestamp stamp=1; string device=2; repeated Param parameters=3;}
  message ResultEntry {bool successful=1;string reason=2;}
  message ParameterResponse {repeated ResultEntry result=2;}
  message Result { uint32 error_code = 1; string error_msg = 2; }
`);
const paths = {
  subscribe: '/ai.fg.vrs.pubsub.VirtualRobotPubSubService/SubscribeDeviceEvent',
  send: '/ai.fg.vrs.behavior.VirtualRobotBehaviorService/SendBehavior',
  get: '/ai.fg.vrs.behavior.VirtualRobotBehaviorService/GetBehavior',
  cancel: '/ai.fg.vrs.behavior.VirtualRobotBehaviorService/CancelBehavior',
};
const urls = {
  pose: 'type.googleapis.com/ai.fg.vrs.behavior.SlamRobotDeviceCurrentPose',
  navigate: 'type.googleapis.com/ai.fg.vrs.behavior.NavigateToPoseBehavior',
  feedback: 'type.googleapis.com/ai.fg.vrs.behavior.NavigateToPoseBehaviorFeedback',
  result: 'type.googleapis.com/ai.fg.vrs.behavior.NavigateToPoseBehaviorResult',
};
function pack(name: string, value: object) {
  return Buffer.from(root.lookupType(name).encode(value).finish());
}
function unpack(name: string, data: Buffer) {
  const type = root.lookupType(name);
  return type.toObject(type.decode(data), { longs: Number });
}
function observation(behaviorId: string, errorCode?: number, errorMsg?: string) {
  const status =
    errorCode === undefined
      ? { feedback: { payload: { typeUrl: urls.feedback, value: pack('Feedback', { distanceRemaining: 0 }) } } }
      : {
          result: {
            payload: {
              typeUrl: urls.result,
              value: pack('Result', errorCode ? { errorCode, errorMsg } : { errorMsg: 'Succeeded' }),
            },
          },
        };
  return pack('Behavior', { behaviorId, behaviorName: 'navigate_to_pose', ...status });
}

async function grpcFixture(t: TestContext, listenPort = 0) {
  type Stream = ServerWritableStream<Buffer, Buffer>;
  const server = new Server();
  const sent: ReturnType<typeof unpack>[] = [];
  const subscriptions: ReturnType<typeof unpack>[] = [];
  const streams = new Map<string, Stream>();
  const writes: ReturnType<typeof unpack>[] = [];
  const data = {
    reply: [{ successful: true, reason: 'Success' }],
    current: Buffer.alloc(0) as Buffer,
    cancelId: 'b',
    cancelStatus: 1,
    poseUrl: urls.pose,
    crsId: 'test-map',
    wall: () => pose.timestamp * 1000,
    poseDelay: 0,
  };
  const cancellations: string[] = [];
  const monitors = new Map<string, Stream>();
  const identity = (b: Buffer) => b;
  const method = (path: string, responseStream: boolean) => ({
    path,
    requestStream: false,
    responseStream,
    requestSerialize: identity,
    requestDeserialize: identity,
    responseSerialize: identity,
    responseDeserialize: identity,
  });
  const get: handleUnaryCall<Buffer, Buffer> = (_, cb) => cb(null, data.current);
  const cancel: handleUnaryCall<Buffer, Buffer> = (call, cb) => {
    const { behaviorId } = unpack('CancelBehaviorRequest', call.request);
    cancellations.push(behaviorId);
    cb(null, pack('CancelBehaviorReply', { behaviorId: data.cancelId, status: data.cancelStatus }));
  };
  const storage: handleUnaryCall<Buffer, Buffer> = (call, cb) => {
    writes.push(unpack('SetDeviceParametersRequest', call.request));
    cb(null, pack('ParameterResponse', { result: data.reply }));
  };
  server.addService(
    {
      storage: method('/ai.fg.vrs.parameter.VirtualRobotParameterService/SetDeviceParameters', false),
      subscribe: method(paths.subscribe, true),
      send: method(paths.send, true),
      get: method(paths.get, false),
      cancel: method(paths.cancel, false),
    },
    {
      storage,
      async subscribe(call: Stream) {
        const input = unpack('Subscribe', call.request);
        subscriptions.push(input);
        if (input.topic !== '/localization/current_pose') {
          monitors.set(input.topic, call);
          if (input.topic === '/localization/status') {
            const publish = () =>
              call.write(
                pack('Sample', {
                  device: input.device,
                  payload: {
                    typeUrl: 'type.googleapis.com/ai.fg.vrs.behavior.SlamRobotDeviceLocalization',
                    value: pack('Flag', { value: true }),
                  },
                }),
              );
            publish();
            const timer = setInterval(publish, 1000);
            call.once('cancelled', () => clearInterval(timer));
          }
          return;
        }
        if (data.poseDelay) await new Promise((resolve) => setTimeout(resolve, data.poseDelay));
        if (call.cancelled) return;
        call.write(
          pack('Sample', {
            device: 'SlamRobotDevice',
            payload: {
              typeUrl: data.poseUrl,
              value: pack('CurrentPose', { x: pose.x, y: pose.y, wallTime: data.wall(), crsId: data.crsId }),
            },
          }),
        );
        call.end();
      },
      send(call: Stream) {
        const input = unpack('SendBehaviorRequest', call.request);
        sent.push(input);
        streams.set(input.behaviorId, call);
        if (input.behaviorName === 'navigate_to_pose') call.write(observation(input.behaviorId));
        else
          call.write(
            pack('Behavior', {
              behaviorId: input.behaviorId,
              behaviorName: input.behaviorName,
              feedback: { payload: { typeUrl: input.payload.typeUrl + 'Feedback' } },
            }),
          );
      },
      get,
      cancel,
    },
  );
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync(`${address}:${listenPort}`, ServerCredentials.createInsecure(), (err, port) =>
      err ? reject(err) : resolve(port),
    ),
  );
  t.after(() => server.forceShutdown());
  const profile = protobufProfile({ port, crsId: data.crsId, wallTimeToMs: (v) => v / 1000 });
  return { profile, sent, subscriptions, streams, data, cancellations, monitors, writes };
}

test('Unregistered live adapter cannot plan, submit or cancel without a confirmed visualization session', async (t) => {
  assert.throws(() => bindLoopback({ address: 'example.invalid' }, () => true), /LOOPBACK_REQUIRED/);
  const device = createLiveNavigationAdapter({ address });
  t.after(() => device.close());
  assert.equal(await device.map(), null);
  await assert.rejects(readPoints(device, 'R'), { code: 'MAP_UNVERIFIED' });
  assert.equal(device.allowed(), false);
  await assert.rejects(device.plan('M2', pose, target), /MOTION_DISABLED/);
  await assert.rejects(device.send('b', route, target), /MOTION_DISABLED/);
  assert.equal(await device.cancel('b'), 'UNKNOWN');
  assert.equal(await device.query('b'), 'UNKNOWN');
  await assert.rejects(device.pose(), /VRS_UNVERIFIED/);
});

test('Live HTTP + readPoints: bound vector, complete pagination, warnings, no partial or repeated page', async (t) => {
  const http = await httpFixture(t);
  const device = bindLoopback({ address, binding }, () => false, http.port);
  t.after(() => device.close());
  const snapshot = await readPoints(device, 'R');
  assert.deepEqual(snapshot.points, [target]);
  assert.equal(snapshot.warnings.length, 2);
  assert.equal(http.calls[1].searchParams.get('filter'), 'labels IS NOT NULL');
  assert.equal(http.calls[1].searchParams.get('limit'), '1000');
  http.data.items = Array.from({ length: 1000 }, (_, i) => http.item(`P${i}`, i));
  assert.equal((await readPoints(device, 'R')).points.length, 1000);
  assert.equal(http.calls.at(-1)?.searchParams.get('offset'), '1000');
  http.data.failPage = true;
  await assert.rejects(readPoints(device, 'R'), /MARIE_REQUEST_FAILED/);
  http.data.failPage = false;
  http.data.repeat = true;
  await assert.rejects(readPoints(device, 'R'), { code: 'REPEATED_PAGE' });
  await assert.rejects(device.page('M3', 0, 1000), /VECTOR_NOT_FOUND/);
  await assert.rejects(device.page('..', 0, 1000), /INVALID_VECTOR/);
});

test(
  'Live direct pose -> plan -> send; cancellation does not swallow a late matching result',
  { timeout: 10000 },
  async (t) => {
    const http = await httpFixture(t);
    const grpc = await grpcFixture(t);
    let enabled = true;
    const device = bindLoopback({ address, binding, profile: grpc.profile }, () => enabled, http.port);
    t.after(() => device.close());
    const events: DeviceEvent[] = [];
    const finished = new Promise<void>((resolve) =>
      device.subscribe((event) => {
        events.push(event);
        if (event.type === 'result') resolve();
      }),
    );
    const start = performance.now();
    const { receivedAt, ...sample } = await device.pose();
    assert.deepEqual(sample, pose);
    assert.ok(receivedAt >= start && receivedAt <= performance.now());
    assert.deepEqual(grpc.subscriptions, [{ device: 'SlamRobotDevice', topic: '/localization/current_pose' }]);
    await assert.rejects(device.plan('M2', pose, { ...target, name: 'A OR 1=1' }), /UNSAFE_TARGET/);
    const planned = await device.plan('M2', pose, target);
    assert.equal(planned, route);
    assert.equal(http.calls[0].search, '?mode=sync');
    assert.deepEqual(http.plans, [
      {
        name: 'RobotOps navigation',
        preference: 'fastest',
        pois: {
          source_filter: `S_CONTAINS(space, POINT(${pose.x} -5))`,
          target_filter: "LocationYamlExporterGenID = 'A'",
        },
        multi_targets_strategy: 'closest',
      },
    ]);
    await device.send('b', planned, target);
    assert.equal(grpc.sent[0].behaviorId, 'b');
    assert.equal(grpc.sent[0].behaviorName, 'navigate_to_pose');
    assert.equal(grpc.sent[0].payload.typeUrl, urls.navigate);
    assert.ok(grpc.sent[0].timestamp.seconds > 0);
    assert.deepEqual(grpc.sent[0].notAfter, grpc.sent[0].timestamp);
    assert.deepEqual(grpc.sent[0].properties, expectedProperties);
    enabled = false;
    assert.equal(await device.cancel('b'), 'ACCEPTED');
    assert.deepEqual(events, [{ type: 'feedback', behaviorId: 'b', distanceRemaining: 0 }]);
    grpc.streams.get('b')!.write(observation('b', 0));
    await finished;
    assert.deepEqual(events[1], { type: 'result', behaviorId: 'b', errorCode: 0 });
    enabled = true;
    http.data.route = routeTo('other', 1.25);
    await assert.rejects(device.plan('M2', pose, target), { code: 'ROUTE_TARGET_MISMATCH' });
    for (const invalid of ['{"routes":[]}', '{"error":"offline"}', '{"message":"not found"}', '{"path":null}']) {
      http.data.route = invalid;
      await assert.rejects(device.plan('M2', pose, target), { code: 'EMPTY_ROUTE' });
    }
  },
);

test(
  'Live gRPC: unknown, foreign, malformed, canceled and nonzero terminal responses',
  { timeout: 10000 },
  async (t) => {
    const { profile, data, streams } = await grpcFixture(t);
    const device = bindLoopback({ address, binding, profile }, () => true);
    t.after(() => device.close());
    assert.equal(await device.query('b'), 'EMPTY');
    assert.equal(await device.active(), null);
    data.current = observation('external');
    assert.equal(await device.active(), 'external');
    assert.equal(await device.query('b'), 'UNKNOWN');
    data.current = observation('b');
    assert.equal(await device.query('b'), 'ACTIVE');
    data.current = observation('b', 22);
    assert.equal(await device.query('b'), 'ENDED');
    data.current = pack('Behavior', { behaviorId: 'b', behaviorName: 'navigate_to_pose', result: {} });
    assert.equal(await device.query('b'), 'UNKNOWN');
    data.crsId = 'wrong';
    await assert.rejects(device.pose(), /INVALID_POSE/);
    data.crsId = 'test-map';
    data.poseUrl = 'wrong';
    await assert.rejects(device.pose(), /INVALID_POSE/);
    await device.send('b', route, target);
    assert.equal(await device.cancel('external'), 'UNKNOWN');
    data.cancelStatus = 2;
    assert.equal(await device.cancel('b'), 'REJECTED');
    data.cancelId = 'other';
    assert.equal(await device.cancel('b'), 'UNKNOWN');
    const ended = new Promise<DeviceEvent>((resolve) =>
      device.subscribe((event) => {
        if (event.type !== 'feedback') resolve(event);
      }),
    );
    streams.get('b')!.end();
    assert.deepEqual(await ended, { type: 'disconnect', behaviorId: 'b' });
  },
);

async function sshFixture(t: TestContext, targets: Map<number, number>) {
  const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({
    format: 'pem',
    type: 'sec1',
  });
  const parsed = ssh2.utils.parseKey(key);
  if (parsed instanceof Error) throw parsed;
  const fingerprint = 'SHA256:' + createHash('sha256').update(parsed.getPublicSSH()).digest('base64').replace(/=$/, '');
  const forwarded = new Set<number>();
  const server = new ssh2.Server({ hostKeys: [key] }, (client) => {
    client.on('error', (error) => {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        error.message !== 'KEY_EXCHANGE_FAILED' &&
        code !== 'EPIPE' &&
        code !== 'ECONNRESET' &&
        code !== 'ECONNABORTED'
      )
        throw error;
    });
    client.on('authentication', (ctx) => (ctx.method === 'password' ? ctx.accept() : ctx.reject()));
    client.on('tcpip', (accept, reject, info) => {
      const destination = targets.get(info.destPort);
      if (info.destIP !== address || !destination) return reject();
      forwarded.add(info.destPort);
      const channel = accept();
      const socket = connect(destination, address);
      channel.on('close', () => socket.destroy()).on('error', () => socket.destroy());
      socket.on('error', () => channel.destroy());
      socket.pipe(channel).pipe(socket);
    });
  });
  server.listen(0, address);
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const port = (server.address() as AddressInfo).port;
  return { port, fingerprint, forwarded };
}

test('NAV-INT-37 configured SSH keys must match for both points and control', async (t) => {
  const http = await httpFixture(t);
  const grpc = await grpcFixture(t);
  const { port, fingerprint, forwarded } = await sshFixture(
    t,
    new Map([
      [10039, http.port],
      [10066, grpc.profile.port],
    ]),
  );
  const endpoint = address + ':' + port;
  const scope = { solutionId: 'S', robotId: 'R' };
  function withKeys(keys: Record<string, string>) {
    const service = new NavigationService({
      mock: false,
      robots: { get: async () => ({ address, port }) },
      verifyHost: getVisualizationSshHostVerifier(JSON.stringify(keys)),
      broadcast: () => {},
    });
    t.after(() => service.shutdown());
    return service;
  }
  for (const keys of [{}, { [address + ':22']: fingerprint }, { [endpoint]: 'SHA256:' + 'A'.repeat(43) }]) {
    const service = withKeys(keys);
    await assert.rejects(service.points(scope, 'floor-1'), { code: 'POINTS_REFRESH_FAILED' });
    const controller = await service.resolve(scope);
    await assert.rejects(controller.device.active(), { code: 'BEHAVIOR_UNKNOWN' });
    assert.equal(forwarded.size, 0);
    assert.equal(http.calls.length, 0);
  }
  const service = withKeys({ [endpoint]: fingerprint });
  assert.deepEqual((await service.points(scope, 'floor-1')).points, [target]);
  const controller = await service.resolve(scope);
  assert.equal(await controller.device.active(), null);
  assert.deepEqual(forwarded, new Set([10039, 10066]));
});

test('Live SSH: separate loopback forwards, host verification and explicit shutdown', { timeout: 15000 }, async (t) => {
  const http = await httpFixture(t);
  const grpc = await grpcFixture(t);
  const ws = new WebSocketServer({ host: address, port: 0 });
  await once(ws, 'listening');
  t.after(() => {
    for (const socket of ws.clients) socket.terminate();
    ws.close();
  });
  const { port, fingerprint, forwarded } = await sshFixture(
    t,
    new Map([
      [http.port, http.port],
      [grpc.profile.port, grpc.profile.port],
      [10081, (ws.address() as AddressInfo).port],
    ]),
  );
  const verifyHost = getVisualizationSshHostVerifier(JSON.stringify({ [address + ':' + port]: fingerprint }));
  const ssh = { port, username: 'local', password: 'fixture', verifyHost };
  const device = bindLoopback({ address, binding, profile: grpc.profile, ssh }, () => false, http.port);
  t.after(() => device.close());
  const [snapshot, current] = await Promise.all([readPoints(device, 'R'), device.pose()]);
  assert.deepEqual(snapshot.points, [target]);
  const { receivedAt, ...sample } = current;
  assert.deepEqual(sample, pose);
  assert.ok(Number.isFinite(receivedAt));
  await device.setCarrier!('{"type":"empty","name":"empty"}');
  assert.equal(grpc.writes[0].device, 'Navigation');
  assert.deepEqual(forwarded, new Set([http.port, grpc.profile.port]));
  const monitor = new NavigationChannels();
  t.after(() => monitor.close());
  const endpoints = await monitor.open({ address, ssh }, grpc.profile.port, http.port, true);
  const socket = new WebSocket(endpoints.monitorUrl!);
  await once(socket, 'open');
  assert.ok(forwarded.has(10081));
  device.close();
  assert.equal(socket.readyState, WebSocket.OPEN);
  const closed = once(socket, 'close');
  socket.close();
  await closed;
  await assert.rejects(device.pose(), /NAVIGATION_CLOSED/);
});

test(
  'Live controller: real HTTP and gRPC I/O report completion on matching terminal result',
  { timeout: 10000 },
  async (t) => {
    const http = await httpFixture(t);
    const grpc = await grpcFixture(t);
    grpc.data.current = observation('previous', 0);
    const device = bindLoopback({ address, binding, profile: grpc.profile }, () => true, http.port);
    const scope = { solutionId: 'S', robotId: 'R' };
    const controller = new NavigationController('R', device, map, true, () => {}, Math.random, testClock);
    t.after(() => controller.dispose());
    const { pointsVersion } = await controller.points();
    const running = new Promise<void>((resolve) =>
      device.subscribe((event) => {
        if (event.type === 'feedback') resolve();
      }),
    );
    const terminal = new Promise<void>((resolve) =>
      device.subscribe((event) => {
        if (event.type === 'result') resolve();
      }),
    );
    controller.command(scope, 'tasks', {
      pageInstanceId: 'local',
      requestId: 'one',
      expectedTaskId: null,
      mode: 'single',
      pointIds: [target.id],
      pointsVersion,
    });
    await running;
    assert.equal(controller.status(scope).state, 'Running');
    assert.equal(controller.status(scope).distanceRemaining, 0);
    const id = grpc.sent[0].behaviorId;
    grpc.streams.get(id)!.write(observation(id, 0));
    await terminal;
    assert.equal(controller.status(scope).state, 'Completed');
    assert.equal(grpc.sent.length, 1);
  },
);

test('NAV-INT-10 a point moved during planning must never be sent to VRS', { timeout: 10000 }, async (t) => {
  const http = await httpFixture(t);
  const grpc = await grpcFixture(t);
  grpc.data.current = observation('previous', 0);
  const device = bindLoopback({ address, binding, profile: grpc.profile }, () => true, http.port);
  const scope = { solutionId: 'S', robotId: 'R' };
  let complete!: () => void;
  const done = new Promise<void>((resolve) => {
    complete = resolve;
  });
  const controller = new NavigationController(
    'R',
    device,
    map,
    true,
    () => {
      if (controller.status(scope).state === 'Stopped') complete();
    },
    Math.random,
    testClock,
  );
  t.after(() => controller.dispose());
  const { pointsVersion } = await controller.points();
  const plan = device.plan;
  device.plan = async (...args) => {
    const route = await plan(...args);
    http.data.items = [http.item('A', target.x + 0.0001)];
    return route;
  };
  controller.command(scope, 'tasks', {
    pageInstanceId: 'local',
    requestId: 'one',
    expectedTaskId: null,
    mode: 'single',
    pointIds: [target.id],
    pointsVersion,
  });
  await done;
  assert.equal(controller.status(scope).reason, 'POINTS_CHANGED');
  assert.equal(grpc.sent.length, 0);
  assert.equal(grpc.cancellations.length, 0);
});

test(
  'NAV-INT-06 VRS accepts cancellation but only a matching terminal result releases the next leg',
  { timeout: 10000 },
  async (t) => {
    const http = await httpFixture(t);
    const grpc = await grpcFixture(t);
    http.data.items = [http.item('A', 1.25), http.item('B', 3)];
    grpc.data.current = observation('previous', 0);
    const device = bindLoopback({ address, binding, profile: grpc.profile }, () => true, http.port);
    const scope = { solutionId: 'S', robotId: 'R' };
    const controller = new NavigationController('R', device, map, true, () => {}, Math.random, testClock);
    t.after(() => controller.dispose());
    const nextEvent = (type: DeviceEvent['type']) =>
      new Promise<void>((resolve) => {
        const release = device.subscribe((event) => {
          if (event.type === type) {
            release();
            resolve();
          }
        });
      });
    const { pointsVersion } = await controller.points();
    const task = {
      pageInstanceId: 'local',
      requestId: 'one',
      expectedTaskId: null,
      mode: 'single',
      pointIds: [target.id],
      pointsVersion,
    };
    const running = nextEvent('feedback');
    const accepted = controller.command(scope, 'tasks', task) as { taskId: string };
    await running;
    const id = grpc.sent[0].behaviorId;
    grpc.data.cancelId = id;
    grpc.data.current = observation(id);
    const query = device.query;
    let observed!: () => void;
    const checked = new Promise<void>((resolve) => {
      observed = resolve;
    });
    device.query = async (behaviorId) => {
      const status = await query(behaviorId);
      observed();
      return status;
    };
    controller.command(scope, 'tasks', {
      ...task,
      requestId: 'two',
      retryCount: 0,
      pointIds: ['M2:B'],
      expectedTaskId: accepted.taskId,
    });
    await checked;
    assert.equal(controller.status(scope).state, 'Stopping');
    assert.deepEqual(grpc.cancellations, [id]);
    assert.equal(grpc.sent.length, 1);
    const replacement = nextEvent('feedback');
    grpc.data.current = observation(id, 9004);
    grpc.streams.get(id)!.write(grpc.data.current);
    await replacement;
    assert.equal(grpc.subscriptions.length, 2);
    assert.equal(grpc.sent.length, 2);
    const replacementId = grpc.sent[1].behaviorId;
    assert.notEqual(replacementId, id);
    assert.equal(controller.status(scope).target?.name, 'B');
    const terminal = nextEvent('result');
    grpc.streams.get(replacementId)!.write(observation(replacementId, 9003));
    await terminal;
    assert.equal(controller.status(scope).state, 'Failed');
    assert.equal(controller.status(scope).errorCode, '9003');
    assert.equal(grpc.sent.length, 2);
  },
);

async function liveFixture(t: TestContext, sshPort = 22) {
  const http = await httpFixture(t);
  const grpc = await grpcFixture(t);
  grpc.data.wall = () => (Date.now() - 20) / 1000;
  grpc.data.crsId = '';
  const ws = new WebSocketServer({ host: address, port: 0 });
  await once(ws, 'listening');
  const wsPort = (ws.address() as AddressInfo).port;
  const webSocketUrl = 'ws://127.0.0.1:' + wsPort;
  const tunnel =
    sshPort === 22
      ? undefined
      : await sshFixture(
          t,
          new Map([
            [10039, http.port],
            [10066, grpc.profile.port],
            [10081, wsPort],
          ]),
        );
  if (tunnel) {
    const connectSsh = ssh2.Client.prototype.connect;
    t.mock.method(ssh2.Client.prototype, 'connect', function (this: ssh2.Client, config: ssh2.ConnectConfig) {
      assert.equal(config.host, address);
      assert.equal(config.port, sshPort);
      return connectSsh.call(this, { ...config, port: tunnel.port });
    });
  }
  const sample = { sketch_id: 'floor-1', x: pose.x, y: pose.y, theta: 0 };
  const publish = () => {
    for (const socket of ws.clients) {
      if (socket.readyState === 1) socket.send(JSON.stringify({ op: 'publish', topic: 'slam_pose', msg: sample }));
    }
  };
  ws.on('connection', (socket) =>
    socket.on('message', (data) => {
      assert.deepEqual(JSON.parse(data.toString()), { op: 'subscribe', topic: 'slam_pose', type: 'dds_data::Pose2f' });
      publish();
    }),
  );
  const scope = { solutionId: 'S', robotId: 'R' };
  const options = {
    mock: false,
    robots: {
      async get() {
        return { address, port: sshPort };
      },
    },
    broadcast: () => {},
    loopbackPorts: tunnel ? undefined : { marie: http.port, vrs: grpc.profile.port },
  };
  const visual = '00000000-0000-4000-8000-000000000001';
  const base = 'http://localhost/api/solutions/S/robots/R/navigation/';
  const services: NavigationService[] = [];
  t.after(async () => {
    for (const service of services) await service.shutdown();
    for (const socket of ws.clients) socket.terminate();
    ws.close();
  });
  async function workstation() {
    const service = new NavigationService(options);
    services.push(service);
    const app = createNavigationRoutes(service);
    const status = async () => (await app.request(base + 'status')).json();
    const post = (path: string, data: object) =>
      app.request(base + path, { method: 'POST', body: JSON.stringify(data) });
    const headers = { 'X-Navigation-Sketch-Id': 'floor-1', 'X-Visualization-Page': visual };
    const refresh = () => app.request(base + 'points', { headers });
    assert.equal((await refresh()).status, 409);
    service.openPage(
      scope,
      visual,
      { id: 'R', address, alias: 'Demo', thingsId: 'local-' + http.port, sshPort, webSocketPort: 10081 },
      webSocketUrl,
    );
    const points = await (await refresh()).json();
    assert.equal(points.canControl, true);
    assert.equal((await status()).live, true);
    const task = {
      mode: 'single',
      pointIds: [target.id],
      pointsVersion: points.pointsVersion,
      visualizationPageInstanceId: visual,
      pageInstanceId: 'local',
      requestId: 'first',
      expectedTaskId: null,
    };
    const wait = async (state: string) => {
      for (let i = 0; i < (tunnel ? 600 : 200); i++) {
        const current = await status();
        if (current.state === state) return current;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.fail('Expected ' + state + ', received ' + JSON.stringify(await status()));
    };
    return { post, task, wait, status, refresh, service, app, base };
  }
  return { http, grpc, sample, publish, workstation, tunnel, ...(await workstation()) };
}

test(
  'NAV-INT-38 SSH port 10081 without configured keys supports points, motion and stop after page close',
  { timeout: 15000 },
  async (t) => {
    const f = await liveFixture(t, 10081);
    assert.deepEqual(f.tunnel?.forwarded, new Set([10039]));
    const timer = setInterval(f.publish, 500);
    t.after(() => clearInterval(timer));
    assert.equal((await f.post('tasks', f.task)).status, 202);
    const { taskId } = await f.wait('Running');
    assert.deepEqual(f.tunnel?.forwarded, new Set([10039, 10066, 10081]));
    assert.equal(f.grpc.sent.length, 1);
    const id = f.grpc.sent[0].behaviorId;
    f.service.closePage({ solutionId: 'S', robotId: 'R' }, f.task.visualizationPageInstanceId);
    assert.equal((await f.status()).state, 'Running');
    assert.deepEqual(f.grpc.cancellations, []);
    f.grpc.data.cancelId = id;
    const response = await f.post('stop', { taskId, requestId: 'stop', pageInstanceId: 'reopened' });
    assert.equal((await response.json()).state, 'Stopping');
    for (let i = 0; i < 200 && !f.grpc.cancellations.length; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(f.grpc.cancellations, [id]);
    f.grpc.streams.get(id)!.write(observation(id, 9004));
    await f.wait('Stopped');
  },
);

test('NAV-INT-38 reject invalid SSH ports and keep 10081 reserved for the monitor on the robot', async () => {
  for (const port of [0, 65536, 1.5, NaN]) {
    const ssh = { port, username: 'local', password: 'fixture' };
    await assert.rejects(new NavigationChannels().open({ address, ssh }, 10066), /INVALID_NAVIGATION_PORT/);
  }
  await assert.rejects(new NavigationChannels().open({ address }, 10081), /INVALID_NAVIGATION_PORT/);
  await assert.rejects(new NavigationChannels().open({ address }, null, 10081), /INVALID_NAVIGATION_PORT/);
});

test(
  'NAV-INT-15 live REST to DDS, Marie and VRS requires a registered page and excludes a second process',
  { timeout: 15000 },
  async (t) => {
    const f = await liveFixture(t);
    const { grpc, task, post, wait } = f;
    assert.equal((await post('tasks', { ...task, confirmLiveMotion: false })).status, 422);
    assert.equal((await post('tasks', { ...task, visualizationPageInstanceId: 'unknown' })).status, 403);
    assert.equal((await post('tasks', { ...task, pointsVersion: 'other' })).status, 409);
    assert.equal(grpc.subscriptions.length, 0);
    assert.equal(grpc.sent.length, 0);
    const response = await post('tasks', task);
    assert.equal(response.status, 202);
    const { taskId } = await response.json();
    await wait('Running');
    assert.equal(grpc.sent.length, 1);
    assert.deepEqual(grpc.sent[0].properties, expectedProperties);
    f.service.closePage({ solutionId: 'S', robotId: 'R' }, task.visualizationPageInstanceId);
    assert.equal((await f.status()).state, 'Running');
    assert.equal(grpc.cancellations.length, 0);
    const second = await f.workstation();
    await second.post('tasks', second.task);
    assert.equal((await second.wait('Failed')).reason, 'DEVICE_BUSY');
    assert.equal(grpc.sent.length, 1);
    const id = grpc.sent[0].behaviorId;
    grpc.data.current = Buffer.alloc(0);
    grpc.data.cancelId = id;
    const stop = await post('stop', { taskId, requestId: 'stop', pageInstanceId: 'reopened' });
    assert.equal((await stop.json()).state, 'Stopping');
    while (!grpc.cancellations.length) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(grpc.cancellations, [id]);
    grpc.streams.get(id)!.write(observation(id, 9004));
    await wait('Stopped');
    grpc.data.current = Buffer.alloc(0);
    await second.post('tasks', { ...second.task, requestId: 'retry' });
    await second.wait('Running');
    grpc.streams.get(grpc.sent[1].behaviorId)!.write(observation(grpc.sent[1].behaviorId, 0));
    await second.wait('Completed');
  },
);

test(
  'NAV-INT-16 live preflight accepts current samples with device clocks ahead or behind Studio',
  { timeout: 15000 },
  async (t) => {
    const { grpc, http, post, wait, task } = await liveFixture(t);
    for (const offset of [23, -3600000, 3600000]) {
      grpc.data.wall = () => (Date.now() + offset) / 1000;
      assert.equal((await post('tasks', { ...task, requestId: 'offset-' + offset })).status, 202);
      await wait('Running');
      const id = grpc.sent.at(-1)!.behaviorId;
      grpc.streams.get(id)!.write(observation(id, 0));
      await wait('Completed');
    }
    assert.equal(http.plans.length, 3);
    assert.equal(grpc.sent.length, 3);
    assert.equal(grpc.subscriptions.filter((sub) => sub.topic === '/localization/current_pose').length, 3);
    assert.deepEqual(grpc.cancellations, []);
  },
);

test(
  'NAV-INT-16 live preflight blocks foreign behavior, invalid pose data, incorrect pose and incorrect sketch',
  { timeout: 15000 },
  async (t) => {
    const { grpc, post, wait, task, sample } = await liveFixture(t);
    async function fail(reason: string) {
      assert.equal((await post('tasks', { ...task, requestId: reason })).status, 202);
      assert.equal((await wait('Failed')).reason, reason);
    }
    grpc.data.current = observation('external');
    await fail('EXTERNAL_BEHAVIOR');
    grpc.data.current = Buffer.alloc(0);
    grpc.data.wall = () => 0;
    await fail('POSE_INVALID');
    grpc.data.wall = () => (Date.now() + 3600000) / 1000;
    sample.x++;
    await fail('POSE_MISMATCH');
    sample.sketch_id = 'other';
    await fail('MAP_CHANGED');
    assert.deepEqual(grpc.sent, []);
    assert.deepEqual(grpc.cancellations, []);
  },
);

test(
  'NAV-INT-17 a live map change independently cancels the owned behavior and suppresses the next target',
  { timeout: 15000 },
  async (t) => {
    const { grpc, task, post, wait, sample, publish, refresh, http } = await liveFixture(t);
    http.data.items = [http.item('A', 1.25), http.item('B', 3)];
    const { pointsVersion } = await (await refresh()).json();
    await post('tasks', { ...task, pointsVersion, mode: 'loop', pointIds: ['M2:A', 'M2:B'] });
    await wait('Running');
    const id = grpc.sent[0].behaviorId;
    grpc.data.current = observation(id);
    grpc.data.cancelId = id;
    sample.sketch_id = 'floor-2';
    publish();
    assert.equal((await wait('Stopping')).reason, 'MAP_CHANGED');
    while (!grpc.cancellations.length) await new Promise((resolve) => setTimeout(resolve, 10));
    grpc.streams.get(id)!.write(observation(id, 0));
    await wait('Stopped');
    assert.deepEqual(grpc.cancellations, [id]);
    assert.equal(grpc.sent.length, 1);
  },
);

test(
  'NAV-INT-18 live emergency event cancels the active behavior despite empty GetBehavior',
  { timeout: 10000 },
  async (t) => {
    const { grpc, task, post, wait } = await liveFixture(t);
    await post('tasks', task);
    await wait('Running');
    const id = grpc.sent[0].behaviorId;
    grpc.data.cancelId = id;
    grpc.monitors.get('/emergencyButton/status')!.write(
      pack('Sample', {
        device: 'EmergencyButtonRobotDevice',
        payload: {
          typeUrl: 'type.googleapis.com/ai.fg.vrs.behavior.EmergencyButtonRobotDevicePressed',
          value: pack('Flag', { value: true }),
        },
      }),
    );
    assert.equal((await wait('Stopping')).reason, 'EMERGENCY_STOP');
    while (!grpc.cancellations.length) await new Promise((resolve) => setTimeout(resolve, 10));
    grpc.streams.get(id)!.write(observation(id, 9004));
    await wait('Stopped');
    assert.deepEqual(grpc.cancellations, [id]);
  },
);

const releaseUrl = process.env.ROBOTOPS_TEST_LOCAL_RELEASE;
if (releaseUrl)
  test('NAV-PKG-01 packaged live server against isolated robot ports', { timeout: 50000 }, async (t) => {
    assert.match(releaseUrl, /^http:\/\/127\.0\.0\.1:3\d{4}$/);
    const http = await httpFixture(t, 10039);
    const grpc = await grpcFixture(t, 10066);
    grpc.data.wall = () => (Date.now() + 3600000) / 1000;
    grpc.data.crsId = '';
    const ws = new WebSocketServer({ host: address, port: 10081 });
    await once(ws, 'listening');
    t.after(() => {
      for (const socket of ws.clients) socket.terminate();
      ws.close();
    });
    ws.on('connection', (socket) => {
      const publishPose = () =>
        socket.send(
          JSON.stringify({
            op: 'publish',
            topic: 'slam_pose',
            msg: { x: pose.x, y: pose.y, theta: 0, sketch_id: 'floor-1' },
          }),
        );
      const timer = setInterval(publishPose, 500);
      socket.on('close', () => clearInterval(timer));
      socket.on('message', (data) => {
        const { op, topic } = JSON.parse(data.toString());
        assert.ok(op === 'subscribe' || op === 'unsubscribe');
        if (op !== 'subscribe') return;
        if (topic === 'slam_pose') publishPose();
        if (topic === 'nav_global_map')
          socket.send(
            JSON.stringify({
              op: 'publish',
              topic,
              msg: {
                origin: [-10, -5],
                resolution: 0.05,
                width: 800,
                height: 600,
                sequence_number: 7,
                data: Array.from(deflateSync(Buffer.alloc(800 * 600))),
              },
            }),
          );
      });
    });
    const request = async (path: string, body?: object, headers: Record<string, string> = {}) => {
      const response = await fetch(releaseUrl + '/api/solutions' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...headers },
        body: body && JSON.stringify(body),
      });
      const data = await response.json();
      assert.ok(response.ok, path + ' failed ' + JSON.stringify(data));
      return data;
    };
    const { id } = await request('', { name: 'Isolated navigation release check' });
    const base = '/' + id + '/robots';
    const robot = await request(base, { address, alias: 'Loopback fixture' });
    const path = base + '/' + robot.id;
    const visual = '00000000-0000-4000-8000-000000000002';
    const registered = await request(path + '/visualization/session', { pageInstanceId: visual });
    assert.equal(registered.webSocketUrl, 'ws://127.0.0.1:10081');
    const nav = path + '/navigation/';
    const snapshot = await request(nav + 'points', undefined, {
      'X-Navigation-Sketch-Id': 'floor-1',
      'X-Visualization-Page': visual,
    });
    assert.equal(snapshot.canControl, true);
    assert.equal(snapshot.simulated, undefined);
    assert.equal((await request(nav + 'status')).live, true);
    assert.equal(grpc.sent.length, 0);
    const { taskId } = await request(nav + 'tasks', {
      pageInstanceId: 'local',
      visualizationPageInstanceId: visual,
      requestId: 'start',
      mode: 'single',
      pointIds: [target.id],
      pointsVersion: snapshot.pointsVersion,
      expectedTaskId: null,
    });
    const wait = async (state: string) => {
      for (let i = 0; i < 120; i++) {
        const current = await request(nav + 'status');
        if (current.state === state) return;
        if (current.state === 'Failed') assert.fail(current.reason);
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      assert.fail(JSON.stringify(await request(nav + 'status')));
    };
    await wait('Running');
    assert.equal(http.plans.length, 1);
    assert.equal(grpc.sent.length, 1);
    assert.deepEqual(grpc.sent[0].properties, expectedProperties);
    const behavior = grpc.sent[0].behaviorId;
    grpc.data.cancelId = behavior;
    await request(nav + 'stop', { taskId, pageInstanceId: 'local', requestId: 'stop' });
    for (let i = 0; i < 80 && !grpc.cancellations.length; i++) await new Promise((resolve) => setTimeout(resolve, 15));
    assert.deepEqual(grpc.cancellations, [behavior]);
    await wait('Stopping');
    grpc.streams.get(behavior)!.write(observation(behavior, 9004));
    await wait('Stopped');
    grpc.data.wall = () => (Date.now() - 3600000) / 1000;
    grpc.data.poseDelay = 5000;
    const { verifyReleasePanel } = await import('../../../e2e-test/fixtures/navigationRelease.js');
    await verifyReleasePanel(
      releaseUrl,
      robot.id,
      () => {
        assert.equal(grpc.sent.length, 2);
        assert.deepEqual(grpc.sent[1].properties, expectedProperties);
        grpc.data.cancelId = grpc.sent[1].behaviorId;
      },
      async () => {
        const second = grpc.sent[1].behaviorId;
        for (let i = 0; i < 80 && grpc.cancellations.length < 2; i++)
          await new Promise((resolve) => setTimeout(resolve, 15));
        assert.deepEqual(grpc.cancellations, [behavior, second]);
        grpc.streams.get(second)!.write(observation(second, 9004));
      },
    );
  });

test('NAV-INT-20 preserve the final VRS detail through REST and decode incomplete reasons', async (t) => {
  const { grpc, task, post, wait } = await liveFixture(t);
  await post('tasks', { ...task, retryCount: 0 });
  await wait('Running');
  const id = grpc.sent[0].behaviorId;
  grpc.streams.get(id)!.write(observation(id, 9000, 'target pose is not stable'));
  const status = await wait('Failed');
  assert.equal(status.failures[0].message, 'target pose is not stable');
  assert.equal(status.failures[0].code, '9000');
  assert.equal(status.failures[0].source, 'VRS');
});
test('NAV-INT-26 direct parameter RPC and a terminal automatic clear use the registered device and exact field tags', async (t) => {
  const f = await liveFixture(t);
  const { visualizationPageInstanceId } = f.task;
  const manual = {
    requestId: 'write',
    visualizationPageInstanceId,
    action: 'set',
    objectId: 'builtin:cart2',
    revision: '1',
  };
  assert.equal((await f.post('carrier', { ...manual, visualizationPageInstanceId: 'bad' })).status, 403);
  assert.equal((await (await f.post('carrier', manual)).json()).state, 'accepted');
  await f.post('carrier', manual);
  assert.equal(f.grpc.writes.length, 1);
  const request = f.grpc.writes[0];
  assert.equal(request.device, 'Navigation');
  assert.ok(request.stamp.seconds > 0);
  assert.equal(request.parameters.length, 1);
  assert.equal(request.parameters[0].name, 'storage_type');
  const payload = JSON.parse(request.parameters[0].value.stringValue);
  assert.equal(payload.type, 'cart');
  assert.equal(payload.name, 'cart2');
  assert.equal(payload.properties.install_point, 'POINT(0.0 0.0)');
  assert.equal(payload.properties.perception.object, 'four_leg_cart');
  assert.ok(payload.properties.footprint.startsWith('POLYGON((0.4 0.4'));
  const points = await (await f.refresh()).json();
  const response = await f.app.request(f.base + 'points/M2%3AA/object', {
    method: 'PUT',
    body: JSON.stringify({
      visualizationPageInstanceId,
      objectId: 'builtin:empty',
      pointsVersion: points.pointsVersion,
      bindingsVersion: points.bindingsVersion,
    }),
  });
  assert.equal(response.status, 200);
  const { bindingsVersion } = await response.json();
  assert.equal((await f.post('tasks', { ...f.task, bindingsVersion })).status, 202);
  await f.wait('Running');
  assert.equal(f.grpc.writes.length, 1);
  const id = f.grpc.sent[0].behaviorId;
  f.grpc.streams.get(id)!.write(observation(id, 0));
  for (const [index, name, type] of [
    [1, 'lift', 'Lift'],
    [2, 'undock_from_cage', 'Undock'],
  ] as const) {
    for (let i = 0; i < 100 && !f.grpc.sent[index]; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const sent = f.grpc.sent[index];
    assert.equal(sent.behaviorName, name);
    assert.equal(f.grpc.writes.length, index);
    const behaviorId = sent.behaviorId;
    const typeUrl = 'type.googleapis.com/ai.fg.vrs.behavior.' + type + 'BehaviorResult';
    f.grpc.streams.get(behaviorId)!.write(
      pack('Behavior', {
        behaviorId,
        behaviorName: name,
        result: { payload: { typeUrl, value: pack(type + 'Reply', { success: true }) } },
      }),
    );
  }
  await f.wait('Completed');
  assert.equal(f.grpc.writes.length, 2);
  assert.deepEqual(JSON.parse(f.grpc.writes[1].parameters[0].value.stringValue), { type: 'empty', name: 'empty' });
  const manualAgain = await f.post('carrier', { ...manual, requestId: 'post-completion' });
  assert.equal((await manualAgain.json()).state, 'accepted');
  assert.equal(f.grpc.writes.length, 3);
  for (const reply of [[], [...f.grpc.data.reply, ...f.grpc.data.reply]]) {
    assert.throws(() => f.grpc.profile.storageResult!(pack('ParameterResponse', { result: reply })));
  }
  assert.equal(
    f.grpc.profile.storageResult!(pack('ParameterResponse', { result: [{ reason: 'Failed' }] })).successful,
    false,
  );
});

function singleDockRoute() {
  const start = [pose.x, pose.y];
  const end = [target.x, target.y];
  return JSON.stringify({
    type: 'FeatureCollection',
    status: 'successful',
    features: [
      { properties: { type: 'overview' }, geometry: { type: 'LineString', coordinates: [start, end] } },
      { properties: { type: 'start', node: { coordinates: start } } },
      {
        properties: {
          type: 'end',
          LocationYamlExporterGenID: target.name,
          interactive_dir: 2.229,
          node: { coordinates: end },
        },
      },
    ],
  });
}

test('NAV-INT-33 single-leg charger docking retains the original route and requires no charging report', async (t) => {
  const f = await liveFixture(t);
  f.http.data.route = singleDockRoute();
  const snapshot = await (await f.refresh()).json();
  const link = await f.app.request(f.base + 'points/M2%3AA/object', {
    method: 'PUT',
    body: JSON.stringify({
      visualizationPageInstanceId: f.task.visualizationPageInstanceId,
      objectId: 'builtin:charger',
      pointsVersion: snapshot.pointsVersion,
      bindingsVersion: snapshot.bindingsVersion,
    }),
  });
  assert.equal(link.status, 200);
  const { bindingsVersion } = await link.json();
  assert.equal((await f.post('tasks', { ...f.task, bindingsVersion })).status, 202);
  await f.wait('Running');
  assert.equal(f.grpc.sent.length, 1);
  const sent = f.grpc.sent[0];
  assert.equal(sent.behaviorName, 'dock_to_charger');
  assert.deepEqual(sent.properties, [expectedProperties[1], { key: 'REFERENCE_ROUTE', value: f.http.data.route }]);
  const dock = unpack('DockBehavior', sent.payload.value);
  assert.ok(Math.abs(dock.dockPose.pose.position.z - (2.229 + 3.14)) < 1e-6);
  assert.equal(JSON.parse(dock.dockInfo).properties.perception.object, 'v_shape');
  assert.ok(!f.grpc.subscriptions.some((s) => s.device === 'ChargingRobotDevice'));
  f.grpc.streams.get(sent.behaviorId)!.write(
    pack('Behavior', {
      behaviorId: sent.behaviorId,
      behaviorName: sent.behaviorName,
      result: { payload: { typeUrl: sent.payload.typeUrl + 'Result', value: pack('DockReply', { success: true }) } },
    }),
  );
  await f.wait('Completed');
  assert.equal(f.grpc.writes.length, 0);
});

test('NAV-INT-34 encode docking and lifting with exact payloads, require matching typed terminal results', () => {
  const profile = protobufProfile({});
  const dock = { info: 'geometry', x: 1.25, y: -2.5, yaw: 1.5, referenceRoute: singleDockRoute() };
  assert.throws(
    () => profile.auxiliary!('motion', { ...dock, kind: 'dock_to_charger', referenceRoute: ' ' }),
    /INVALID_DOCK_ROUTE/,
  );
  for (const [kind, type] of [
    ['dock_to_cage', 'Dock'],
    ['dock_to_charger', 'Dock'],
    ['undock_from_cage', 'Undock'],
    ['undock_from_charging_station', 'Undock'],
    ['lift', 'Lift'],
  ] as const) {
    const url = 'type.googleapis.com/ai.fg.vrs.behavior.' + type + 'Behavior';
    const request = profile.auxiliary!('motion', kind === 'lift' ? { kind, direction: 'TOP' } : { kind, ...dock });
    const decoded = unpack('SendBehaviorRequest', request);
    assert.equal(decoded.behaviorName, kind);
    assert.equal(decoded.payload.typeUrl, url);
    assert.deepEqual(decoded.properties[0], expectedProperties[1]);
    assert.deepEqual(
      decoded.properties.filter((p: { key: string }) => p.key === 'REFERENCE_ROUTE'),
      type === 'Dock' ? [{ key: 'REFERENCE_ROUTE', value: dock.referenceRoute }] : [],
    );
    if (type === 'Lift') assert.deepEqual(decoded.properties[1], { key: 'verticalState', value: 'TOP' });
    else {
      const data = unpack(type + 'Behavior', decoded.payload.value);
      assert.equal(data.dockInfo, 'geometry');
      if (type === 'Dock') assert.deepEqual(data.dockPose.pose.position, { x: 1.25, y: -2.5, z: 1.5 });
    }
    const result = (fields: object) =>
      pack('Behavior', {
        behaviorId: 'motion',
        behaviorName: kind,
        result: { payload: { typeUrl: url + 'Result', value: pack(type + 'Reply', fields) } },
      });
    for (const success of [true, false]) {
      const event = profile.observe(result(success ? { success } : {}), kind);
      assert.ok(event?.type === 'result');
      assert.equal(event.success, success);
      assert.equal(event.errorCode, 0);
    }
    assert.equal(profile.observe(result({ success: true }), 'navigate_to_pose'), null);
    assert.equal(profile.observe(result({ success: true, code: 3 }), kind), null);
    assert.deepEqual(profile.observe(result({ code: 3, message: 'failure' }), kind), {
      type: 'result',
      behaviorId: 'motion',
      success: false,
      errorCode: 3,
      message: 'failure',
    });
    if (kind !== 'lift')
      assert.equal(
        (profile.observe(result({ code: type === 'Dock' ? 8 : 4 }), kind) as { errorCode: number }).errorCode,
        9004,
      );
  }
});

test('NAV-INT-31 live Marie route stops short and a detached page cannot interrupt Dock and Lift', async (t) => {
  const f = await liveFixture(t);
  const line = [
    [pose.x, pose.y],
    [1.25, -4],
    [target.x, target.y],
  ];
  f.http.data.route = JSON.stringify({
    type: 'FeatureCollection',
    status: 'successful',
    features: [
      { properties: { type: 'overview' }, geometry: { type: 'LineString', coordinates: line } },
      ...line.map((coordinates, i) => ({
        properties: {
          type: ['start', 'segment', 'end'][i],
          LocationYamlExporterGenID: i === 2 ? target.name : undefined,
          node: { coordinates },
        },
      })),
    ],
  });
  const snapshot = await (await f.refresh()).json();
  const response = await f.app.request(f.base + 'points/M2%3AA/object', {
    method: 'PUT',
    body: JSON.stringify({
      visualizationPageInstanceId: f.task.visualizationPageInstanceId,
      objectId: 'builtin:cart',
      pointsVersion: snapshot.pointsVersion,
      bindingsVersion: snapshot.bindingsVersion,
    }),
  });
  assert.equal(response.status, 200);
  const { bindingsVersion } = await response.json();
  assert.equal((await f.post('tasks', { ...f.task, bindingsVersion })).status, 202);
  await f.wait('Running');
  f.service.closePage({ solutionId: 'S', robotId: 'R' }, f.task.visualizationPageInstanceId);
  const first = f.grpc.sent[0];
  const features = JSON.parse(first.properties[0].value).features;
  assert.deepEqual(features[0].geometry.coordinates, line.slice(0, 2));
  assert.equal(features[2].properties.type, 'end');
  f.grpc.streams.get(first.behaviorId)!.write(observation(first.behaviorId, 0));
  for (const [index, kind, type] of [
    [1, 'dock_to_cage', 'Dock'],
    [2, 'lift', 'Lift'],
  ] as const) {
    for (let i = 0; i < 100 && !f.grpc.sent[index]; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const sent = f.grpc.sent[index];
    assert.equal(sent.behaviorName, kind);
    assert.equal(f.grpc.writes.length, 0);
    if (index === 1) {
      const dock = unpack('DockBehavior', sent.payload.value);
      assert.deepEqual(
        sent.properties.map((p: { key: string }) => p.key),
        ['BehaviorRequestExecutionMode', 'REFERENCE_ROUTE'],
      );
      const reference = JSON.parse(sent.properties[1].value);
      assert.deepEqual(reference.features[0].geometry.coordinates, line.slice(1));
      assert.equal(reference.features[1].properties.type, 'start');
      assert.equal(reference.features[2].properties.type, 'end');
      assert.equal(reference.features[2].properties.LocationYamlExporterGenID, target.name);
      assert.equal(dock.dockPose.pose.position.x, target.x);
      assert.equal(dock.dockPose.pose.position.y, target.y);
      assert.ok(Math.abs(dock.dockPose.pose.position.z - Math.PI / 2) < 1e-6);
      assert.equal(JSON.parse(dock.dockInfo).properties.perception.object, 'four_leg_cart');
    } else assert.deepEqual(sent.properties[1], { key: 'verticalState', value: 'TOP' });
    const behaviorId = sent.behaviorId;
    f.grpc.streams.get(behaviorId)!.write(
      pack('Behavior', {
        behaviorId,
        behaviorName: kind,
        result: {
          payload: {
            typeUrl: 'type.googleapis.com/ai.fg.vrs.behavior.' + type + 'BehaviorResult',
            value: pack(type + 'Reply', { success: true }),
          },
        },
      }),
    );
  }
  await f.wait('Completed');
  assert.equal(f.grpc.writes.length, 1);
  assert.equal(f.grpc.cancellations.length, 0);
  assert.equal(f.http.plans.length, 1);
});
