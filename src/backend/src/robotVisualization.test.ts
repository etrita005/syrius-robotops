import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { Duplex } from "node:stream";
import { connect as netConnect, createServer, type Server } from "node:net";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { Client, ClientChannel, ConnectConfig, SyncHostVerifier } from "ssh2";
import { getVisualizationSshHostVerifier } from "./config.js";
import {
  SshTunnelManager,
  type CreateTunnelInput,
  type SshTunnelManagerOptions,
  type TunnelManager,
} from "./services/sshTunnelManager.js";
import { MockSshTunnelManager } from "./services/mockSshTunnelManager.js";
import { RobotVisualizationService } from "./services/robotVisualizationService.js";
import { createRobotVisualizationRoutes } from "./routes/robotVisualizationRoutes.js";
import { RobotNotFoundError } from "./errors/appErrors.js";
import type { RobotService, RobotWithBasicInfo } from "./services/robotService.js";

const TEST_CREDENTIALS = { username: "fixture-user", password: "fixture-password" };
const SESSION_NOT_FOUND = { statusCode: 404, code: "VISUALIZATION_SESSION_NOT_FOUND" };
const LOCAL_ORIGIN = "http://localhost:3000";

class FakeDuplex extends Duplex {
  outbound: Buffer[] = [];

  _read(): void {
    // Data is injected explicitly by tests.
  }

  _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.outbound.push(Buffer.from(chunk));
    callback();
  }

  inject(data: string | Buffer): void {
    this.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
  }
}

class FakeSsh extends EventEmitter {
  connectConfig: ConnectConfig | null = null;
  destroyCount = 0;
  endCount = 0;
  forwards: Array<{ sourceHost: string; sourcePort: number; remoteHost: string; remotePort: number }> = [];
  channels: FakeDuplex[] = [];
  forwardError: Error | null = null;
  deferForwards = false;
  private pendingForwards: Array<() => void> = [];

  constructor(readonly mode: "ready" | "error" | "pending" = "ready") {
    super();
  }

  connect(config: ConnectConfig): this {
    this.connectConfig = config;
    if (this.mode === "ready") queueMicrotask(() => this.emit("ready"));
    if (this.mode === "error") queueMicrotask(() => this.emit("error", new Error("authentication failed")));
    return this;
  }

  forwardOut(
    sourceHost: string,
    sourcePort: number,
    remoteHost: string,
    remotePort: number,
    callback: (error?: Error, channel?: ClientChannel) => void
  ): this {
    this.forwards.push({ sourceHost, sourcePort, remoteHost, remotePort });
    const error = this.forwardError;
    const deliver = () => {
      if (error) return callback(error);
      const channel = new FakeDuplex();
      this.channels.push(channel);
      callback(undefined, channel as unknown as ClientChannel);
    };
    if (this.deferForwards) this.pendingForwards.push(deliver);
    else queueMicrotask(deliver);
    return this;
  }

  deliverNextForward(): void {
    const deliver = this.pendingForwards.shift();
    assert.ok(deliver, "expected a pending forward request");
    deliver();
  }

  destroy(): this {
    this.destroyCount += 1;
    return this;
  }

  end(): this {
    this.endCount += 1;
    return this;
  }
}

class FakeServer extends EventEmitter {
  requestedPort: number | undefined;
  private boundPort: number | undefined;
  host = "";
  closeCount = 0;

  constructor(private readonly usedPorts: Set<number>, private readonly listenError?: string) {
    super();
  }

  listen(port: number, host: string): this {
    this.requestedPort = port;
    this.host = host;
    if (this.listenError || this.usedPorts.has(port)) {
      const code = this.listenError ?? "EADDRINUSE";
      queueMicrotask(() => this.emit("error", Object.assign(new Error(code), { code })));
      return this;
    }
    let assignedPort = port;
    if (assignedPort === 0) {
      assignedPort = 49152;
      while (this.usedPorts.has(assignedPort)) assignedPort += 1;
    }
    this.usedPorts.add(assignedPort);
    this.boundPort = assignedPort;
    queueMicrotask(() => {
      if (this.boundPort !== undefined) this.emit("listening");
    });
    return this;
  }

  address(): { address: string; family: string; port: number } | null {
    return this.boundPort === undefined
      ? null
      : { address: this.host, family: "IPv4", port: this.boundPort };
  }

  close(callback?: (error?: Error) => void): this {
    this.closeCount += 1;
    if (this.boundPort !== undefined) this.usedPorts.delete(this.boundPort);
    this.boundPort = undefined;
    queueMicrotask(() => callback?.());
    return this;
  }

  accept(socket: FakeSocket): void {
    assert.notEqual(this.boundPort, undefined, "expected a listening server");
    this.emit("connection", socket);
  }
}

class FakeSocket extends FakeDuplex {
  remoteAddress = "127.0.0.1";
  remotePort = 41000;
}

function createManager(t: TestContext, options: {
  sshMode?: FakeSsh["mode"];
  timeoutMs?: number;
  now?: () => number;
  leaseTimeoutMs?: number;
  listenError?: string;
  verifyHost?: SshTunnelManagerOptions["verifyHost"];
} = {}) {
  const sshClients: FakeSsh[] = [];
  const servers: FakeServer[] = [];
  const usedPorts = new Set<number>();

  const manager = new SshTunnelManager({
    ...TEST_CREDENTIALS,
    sshFactory: () => {
      const ssh = new FakeSsh(options.sshMode);
      sshClients.push(ssh);
      return ssh as unknown as Client;
    },
    serverFactory: () => {
      const server = new FakeServer(usedPorts, options.listenError);
      servers.push(server);
      return server as unknown as Server;
    },
    now: options.now,
    leaseTimeoutMs: options.leaseTimeoutMs,
    sshReadyTimeoutMs: options.timeoutMs ?? 1_000,
    leaseTimers: false,
    verifyHost: options.verifyHost,
  });
  t.after(() => manager.closeAll("test-cleanup"));
  return { manager, sshClients, servers };
}

function tunnelInput(overrides: Partial<CreateTunnelInput> = {}): CreateTunnelInput {
  return {
    pageInstanceId: randomUUID(),
    solutionId: "sol-1",
    robotId: "robot-1",
    address: "192.0.2.102",
    sshPort: 10053,
    ...overrides,
  };
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
  const deadline = performance.now() + 2_000;
  while (!predicate()) {
    assert.ok(performance.now() < deadline, message);
    await nextTurn();
  }
}

function makeRobot(overrides: Partial<RobotWithBasicInfo> = {}): RobotWithBasicInfo {
  return {
    id: "robot-1",
    address: "192.0.2.101",
    addressType: "ip",
    alias: "AGV-01",
    port: 22,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    basicInfo: {
      model: "M1",
      robotSn: "SN-1",
      thingsId: "M000000000001",
      vendorId: "V1",
      productId: "P1",
      mainBoardSn: "BOARD-1",
      mainBoardId: "B1",
      mainSomSn: "SOM-1",
    },
    softwareInfo: null,
    basicInfoFetchedAt: null,
    ...overrides,
  };
}

function robotLookup(robot: RobotWithBasicInfo): RobotService["getRobotInfo"] {
  return async (solutionId, robotId) => {
    if (solutionId !== "sol-1" || robotId !== robot.id) throw new RobotNotFoundError(robotId);
    return robot;
  };
}

function makeService(robot: RobotWithBasicInfo, tunnelManager: TunnelManager): RobotVisualizationService {
  const lookup = robotLookup(robot);
  return new RobotVisualizationService({ get: lookup, getRobotInfo: lookup }, tunnelManager);
}

function visualizationApp(service: RobotVisualizationService): Hono {
  const app = new Hono();
  app.route("/api/solutions/:solutionId/robots", createRobotVisualizationRoutes(service));
  return app;
}

function sessionUrl(solutionId = "sol-1", robotId = "robot-1", origin = LOCAL_ORIGIN): string {
  return `${origin}/api/solutions/${solutionId}/robots/${robotId}/visualization/session`;
}

function postPage(app: Hono, url: string, pageInstanceId?: string, headers: Record<string, string> = {}) {
  return app.request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: new URL(url).origin,
      "Sec-Fetch-Site": "same-origin",
      ...headers,
    },
    body: JSON.stringify({ pageInstanceId }),
  });
}

describe("robot_visualization backend", { concurrency: false }, () => {
  it("creates a direct session for SSH port 22 without opening a tunnel", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const service = makeService(makeRobot(), manager);
    const result = await service.createSession("sol-1", "robot-1", randomUUID());
    assert.equal(result.transport, "DIRECT");
    assert.equal(result.sessionId, null);
    assert.equal(result.webSocketUrl, "ws://192.0.2.101:10081");
    assert.equal(result.tunnel, null);
    assert.equal(result.robot.thingsId, "M000000000001");
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(sshClients.length, 0);
    assert.equal(servers.length, 0);
  });

  it("rejects invalid pageInstanceId and unknown robots without creating resources", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const service = makeService(makeRobot({ port: 10053 }), manager);
    await assert.rejects(
      () => service.createSession("sol-1", "robot-1", "not-a-uuid"),
      { statusCode: 400, code: "INVALID_VISUALIZATION_PAGE_INSTANCE" }
    );
    await assert.rejects(
      () => service.createSession("other-sol", "robot-1", randomUUID()),
      { statusCode: 404 }
    );
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(sshClients.length, 0);
    assert.equal(servers.length, 0);
  });

  it("establishes the SSH tunnel on port 10053 with backend credentials and loopback mapping", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const service = makeService(makeRobot({ port: 10053, basicInfo: null }), manager);
    const result = await service.createSession("sol-1", "robot-1", randomUUID());
    assert.equal(result.transport, "SSH_TUNNEL");
    assert.ok(result.sessionId);
    assert.equal(result.robot.thingsId, null);
    assert.equal(result.webSocketUrl, "ws://127.0.0.1:10081");
    assert.equal(result.tunnel?.localPort, 10081);
    assert.equal(sshClients[0].connectConfig?.host, "192.0.2.101");
    assert.equal(sshClients[0].connectConfig?.port, 10053);
    assert.equal(sshClients[0].connectConfig?.username, TEST_CREDENTIALS.username);
    assert.equal(sshClients[0].connectConfig?.password, TEST_CREDENTIALS.password);
    assert.equal(sshClients[0].connectConfig?.readyTimeout, 0);
    assert.equal(servers[0].host, "127.0.0.1");
    assert.ok(!JSON.stringify(result).includes(TEST_CREDENTIALS.username));
    assert.ok(!JSON.stringify(result).includes(TEST_CREDENTIALS.password));
  });

  it("passes the configured SHA256 host pin to SSH without accepting a different key or port", async (t) => {
    const key = Buffer.from("visualization-test-host-key");
    const verifyHost = getVisualizationSshHostVerifier(JSON.stringify({
      "[2001:db8::101]:10053": "SHA256:Q2IQgexgjgu34/bCOUFx24vuoOUYARp2dkD0wtdeolQ",
    }));
    assert.ok(verifyHost);
    const { manager, sshClients } = createManager(t, { verifyHost });
    await manager.createSession(tunnelInput({ address: "2001:db8::101", sshPort: 10053 }));
    const trusted = sshClients[0].connectConfig?.hostVerifier as SyncHostVerifier | undefined;
    assert.ok(trusted);
    assert.equal(trusted(key), true);
    assert.equal(trusted(Buffer.from("another-key")), false);

    await manager.createSession(tunnelInput({ address: "2001:db8::101", sshPort: 10054 }));
    const wrongPort = sshClients[1].connectConfig?.hostVerifier as SyncHostVerifier | undefined;
    assert.ok(wrongPort);
    assert.equal(wrongPort(key), false);
    assert.throws(() => getVisualizationSshHostVerifier('{"robot.local:10053":"not-a-fingerprint"}'), /SHA256/);
  });

  it("maps SSH authentication and timeout failures to 502 and 504 and destroys the transport", async (t) => {
    const auth = createManager(t, { sshMode: "error" });
    const authService = makeService(makeRobot({ port: 10053 }), auth.manager);
    await assert.rejects(
      () => authService.createSession("sol-1", "robot-1", randomUUID()),
      { statusCode: 502, code: "VISUALIZATION_SSH_FAILED", message: "Failed to establish SSH tunnel." }
    );
    assert.equal(auth.manager.getSessionCount(), 0);
    assert.equal(auth.sshClients[0].destroyCount, 1);
    assert.equal(auth.servers.length, 0);

    const timeout = createManager(t, { sshMode: "pending", timeoutMs: 10 });
    const timeoutService = makeService(makeRobot({ port: 10053 }), timeout.manager);
    await assert.rejects(
      () => timeoutService.createSession("sol-1", "robot-1", randomUUID()),
      { statusCode: 504, code: "VISUALIZATION_SSH_TIMEOUT" }
    );
    assert.equal(timeout.manager.getSessionCount(), 0);
    assert.equal(timeout.sshClients[0].destroyCount, 1);
    assert.equal(timeout.sshClients[0].endCount, 0);
    assert.equal(timeout.servers.length, 0);
    assert.doesNotThrow(() => timeout.sshClients[0].emit("error", new Error("late transport error")));
  });

  it("uses distinct dynamic loopback ports while 10081 is occupied", async (t) => {
    const { manager, servers, sshClients } = createManager(t);
    const first = await manager.createSession(tunnelInput());
    const second = await manager.createSession(tunnelInput());
    const third = await manager.createSession(tunnelInput());
    assert.deepEqual([first.localPort, second.localPort, third.localPort], [10081, 49152, 49153]);
    assert.deepEqual(servers.map((server) => server.requestedPort), [10081, 10081, 0, 10081, 0]);
    assert.ok(servers.every((server) => server.host === "127.0.0.1"));
    assert.equal(sshClients.length, 3);

    await manager.closeSession(second.id, "test");
    assert.equal(servers[2].address(), null);
    assert.equal(manager.getSnapshot(first.id)?.state, "READY");
    assert.equal(manager.getSnapshot(third.id)?.state, "READY");
    assert.equal((await manager.createSession(tunnelInput())).localPort, 49152);
  });

  it("does not retry a non-conflict listen failure and releases partial resources", async (t) => {
    const { manager, servers, sshClients } = createManager(t, { listenError: "EACCES" });
    await assert.rejects(
      () => manager.createSession(tunnelInput()),
      { statusCode: 500, code: "VISUALIZATION_LISTEN_FAILED" }
    );
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(servers.length, 1);
    assert.equal(servers[0].closeCount, 1);
    assert.equal(sshClients[0].destroyCount, 1);
  });

  it("forwards bidirectional bytes per local connection and isolates channel failures", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const snapshot = await manager.createSession(tunnelInput());
    const socketA = new FakeSocket();
    const socketB = new FakeSocket();
    servers[0].accept(socketA);
    servers[0].accept(socketB);
    await nextTurn();
    assert.equal(sshClients[0].channels.length, 2);
    assert.deepEqual(sshClients[0].forwards[0], {
      sourceHost: "127.0.0.1",
      sourcePort: 41000,
      remoteHost: "127.0.0.1",
      remotePort: 10081,
    });
    const remoteA = sshClients[0].channels[0];
    socketA.inject("ping");
    await nextTurn();
    assert.equal(Buffer.concat(remoteA.outbound).toString(), "ping");

    sshClients[0].channels[1].inject("pong");
    await nextTurn();
    assert.equal(Buffer.concat(socketB.outbound).toString(), "pong");

    remoteA.destroy();
    await nextTurn();
    assert.equal(socketA.destroyed, true);
    assert.equal(socketB.destroyed, false);
    await manager.closeSession(snapshot.id, "test");
  });

  it("destroys only the affected socket when forwardOut fails", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    await manager.createSession(tunnelInput());
    const ssh = sshClients[0];
    const healthy = new FakeSocket();
    servers[0].accept(healthy);
    ssh.forwardError = new Error("forward denied");
    const failed = new FakeSocket();
    servers[0].accept(failed);
    await nextTurn();
    assert.equal(failed.destroyed, true);
    assert.equal(healthy.destroyed, false);
    assert.equal(ssh.channels.length, 1);
    assert.equal(ssh.channels[0].destroyed, false);
    assert.equal(manager.getSessionCount(), 1);
  });

  it("destroys forward channels that arrive after the socket or session has closed", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const session = await manager.createSession(tunnelInput());
    const ssh = sshClients[0];
    ssh.deferForwards = true;

    const disconnected = new FakeSocket();
    servers[0].accept(disconnected);
    const disconnectedClosed = once(disconnected, "close");
    disconnected.destroy();
    await disconnectedClosed;
    ssh.deliverNextForward();
    assert.equal(ssh.channels[0].destroyed, true);
    assert.equal(manager.getSnapshot(session.id)?.state, "READY");

    const pending = new FakeSocket();
    servers[0].accept(pending);
    await manager.closeSession(session.id, "test");
    assert.equal(pending.destroyed, true);
    ssh.deliverNextForward();
    assert.equal(ssh.channels[1].destroyed, true);
    assert.equal(manager.getSessionCount(), 0);
  });

  it("keeps idempotent page sessions, rejects conflicts, and closes exactly once", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const input = tunnelInput();
    const [first, second] = await Promise.all([
      manager.createSession(input),
      manager.createSession(input),
    ]);
    assert.deepEqual(first, second);
    assert.equal(manager.getSessionCount(), 1);
    for (const owner of [{ robotId: "robot-2" }, { solutionId: "sol-2" }]) {
      await assert.rejects(manager.createSession({ ...input, ...owner }), {
        statusCode: 409, code: "VISUALIZATION_SESSION_CONFLICT",
      });
    }
    assert.equal(sshClients.length, 1);
    const socket = new FakeSocket();
    servers[0].accept(socket);
    await nextTurn();
    await Promise.all([
      manager.closeSession(first.id, "a"),
      manager.closeSession(first.id, "b"),
      manager.closeSession(first.id, "c"),
    ]);
    assert.equal(servers[0].closeCount, 1);
    assert.equal(sshClients[0].destroyCount, 1);
    assert.equal(sshClients[0].channels[0].destroyed, true);
    assert.equal(socket.destroyed, true);
    assert.equal(manager.getSessionCount(), 0);
    assert.throws(() => manager.heartbeat(first.id, input.solutionId, input.robotId, input.pageInstanceId), SESSION_NOT_FOUND);
  });

  it("renews the owner's lease and sweeps expired sessions independently", async (t) => {
    let now = 1_000;
    const { manager, servers, sshClients } = createManager(t, { now: () => now, leaseTimeoutMs: 90_000 });
    const input = tunnelInput();
    const first = await manager.createSession(input);
    const second = await manager.createSession(tunnelInput());
    const [firstServer, , secondServer] = servers;
    now += 89_999;
    const renewed = manager.heartbeat(first.id, input.solutionId, input.robotId, input.pageInstanceId);
    assert.equal(renewed.leaseExpiresAt, now + 90_000);
    now = second.leaseExpiresAt;
    await manager.sweepExpired();
    assert.equal(manager.getSessionCount(), 1);
    assert.equal(manager.getSnapshot(first.id)?.state, "READY");
    assert.equal(manager.getSnapshot(second.id), undefined);
    assert.equal(firstServer.closeCount, 0);
    assert.equal(secondServer.closeCount, 1);
    assert.equal(sshClients[0].destroyCount, 0);
    assert.equal(sshClients[1].destroyCount, 1);

    now = renewed.leaseExpiresAt;
    await manager.sweepExpired();
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(firstServer.closeCount, 1);
    assert.equal(sshClients[0].destroyCount, 1);
  });

  it("rejects an expired heartbeat even before the lease is swept", async (t) => {
    let now = 1_000;
    const { manager, servers, sshClients } = createManager(t, { now: () => now });
    const input = tunnelInput();
    const session = await manager.createSession(input);

    now = session.leaseExpiresAt;
    assert.throws(
      () => manager.heartbeat(session.id, input.solutionId, input.robotId, input.pageInstanceId),
      SESSION_NOT_FOUND
    );
    await nextTurn();
    assert.equal(manager.getSnapshot(session.id), undefined);
    assert.equal(servers[0].address(), null);
    assert.equal(sshClients[0].destroyCount, 1);
  });

  it("releases resources on unexpected SSH close without renewing or reusing the failed session", async (t) => {
    let now = 5_000;
    const { manager, sshClients, servers } = createManager(t, { now: () => now });
    const input = tunnelInput();
    const session = await manager.createSession(input);
    const socket = new FakeSocket();
    servers[0].accept(socket);
    await nextTurn();
    sshClients[0].emit("close");
    await nextTurn();
    now += 1_000;
    const hb = manager.heartbeat(session.id, input.solutionId, input.robotId, input.pageInstanceId);
    assert.equal(hb.state, "FAILED");
    assert.equal(hb.leaseExpiresAt, session.leaseExpiresAt);
    assert.ok(hb.error);
    assert.equal(servers[0].closeCount, 1);
    assert.equal(sshClients[0].destroyCount, 1);
    assert.equal(socket.destroyed, true);
    assert.equal(sshClients[0].channels[0].destroyed, true);

    await assert.rejects(manager.createSession(input), SESSION_NOT_FOUND);
    assert.equal(sshClients.length, 1);
    const replacement = await manager.createSession({ ...input, pageInstanceId: randomUUID() });
    assert.notEqual(replacement.id, session.id);
    assert.equal(replacement.state, "READY");
    assert.equal(replacement.localPort, session.localPort);
  });

  it("aborts pending SSH startup during shutdown without leaking sessions", async (t) => {
    const { manager, sshClients, servers } = createManager(t, { sshMode: "pending" });
    await Promise.all([
      assert.rejects(manager.createSession(tunnelInput()), SESSION_NOT_FOUND),
      waitFor(() => !!sshClients[0]?.connectConfig, "expected SSH startup")
        .then(() => manager.closeAll("test-shutdown")),
    ]);
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(sshClients[0].destroyCount, 1);
    assert.equal(servers.length, 0);
  });

  it("does not recognize sessions from a previous backend instance", async (t) => {
    const input = tunnelInput();
    const firstInstance = createManager(t);
    const old = await firstInstance.manager.createSession(input);
    const restarted = createManager(t);
    assert.throws(
      () => restarted.manager.heartbeat(old.id, input.solutionId, input.robotId, input.pageInstanceId),
      SESSION_NOT_FOUND
    );
    assert.equal(restarted.manager.getSessionCount(), 0);
    assert.notEqual((await restarted.manager.createSession(input)).id, old.id);
  });

  it("fails SSH startup if the SSH client closes during handshake", async (t) => {
    const { manager, sshClients, servers } = createManager(t, { sshMode: "pending" });
    await Promise.all([
      assert.rejects(manager.createSession(tunnelInput()), { statusCode: 502, code: "VISUALIZATION_SSH_FAILED" }),
      waitFor(() => !!sshClients[0]?.connectConfig, "expected SSH startup").then(() => sshClients[0].emit("close")),
    ]);
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(sshClients[0].destroyCount, 1);
    assert.equal(servers.length, 0);
  });

  it("provides mock sessions with deterministic ports, events, and solution isolation", async (t) => {
    const manager = new MockSshTunnelManager();
    t.after(() => manager.closeAll("test-cleanup"));
    const service = makeService(makeRobot({ port: 10053, basicInfo: null }), manager);
    const pageA = randomUUID();
    const a = await service.createSession("sol-1", "robot-1", pageA);
    const b = await service.createSession("sol-1", "robot-1", randomUUID());
    assert.equal(a.tunnel?.localPort, 10081);
    assert.equal(b.tunnel?.localPort, 49152);
    assert.equal(a.webSocketUrl, "ws://127.0.0.1:10081");
    assert.equal(b.webSocketUrl, "ws://127.0.0.1:49152");
    const duplicate = await service.createSession("sol-1", "robot-1", pageA);
    assert.equal(duplicate.sessionId, a.sessionId);
    assert.ok(a.sessionId);
    assert.equal((await service.heartbeat("sol-1", "robot-1", a.sessionId, pageA)).state, "READY");
    await manager.closeSolution("other", "test");
    assert.equal(manager.getSessionCount(), 2);
    await manager.closeSolution("sol-1", "test");
    assert.equal(manager.getSessionCount(), 0);
    assert.deepEqual(
      manager.getEvents().map((event) => event.operation),
      ["create", "create", "heartbeat", "close", "close"]
    );
  });

  it("requires a page UUID for create, heartbeat, and idempotent close-page POSTs", async (t) => {
    const { manager } = createManager(t);
    const app = visualizationApp(makeService(makeRobot({ port: 10053 }), manager));
    const base = sessionUrl();
    const page = randomUUID();
    const create = await postPage(app, base, page);
    assert.equal(create.status, 201);
    const { sessionId, tunnel } = await create.json();
    assert.ok(sessionId);
    assert.equal(tunnel.localPort, 10081);
    const heartbeatUrl = `${base}/${sessionId}/heartbeat`;
    const closeUrl = `${base}/close-page`;

    for (const url of [base, heartbeatUrl, closeUrl]) {
      const bad = await postPage(app, url);
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error, "INVALID_VISUALIZATION_PAGE_INSTANCE");
    }
    assert.equal((await app.request(`${base}/${sessionId}`, { method: "DELETE" })).status, 404);
    assert.equal((await postPage(app, `${base}/${sessionId}/close`, page)).status, 404);

    const heartbeat = await postPage(app, heartbeatUrl, page);
    assert.equal(heartbeat.status, 200);
    assert.equal((await heartbeat.json()).state, "READY");
    assert.equal((await postPage(app, closeUrl, page)).status, 204);
    assert.equal((await postPage(app, closeUrl, page)).status, 204);
    const closed = await postPage(app, heartbeatUrl, page);
    assert.equal(closed.status, 404);
    assert.equal((await closed.json()).error, SESSION_NOT_FOUND.code);
    assert.equal(manager.getSessionCount(), 0);
  });

  it("keeps another solution, robot, or page from renewing or closing the owner's tunnel", async (t) => {
    let now = 1_000;
    const { manager } = createManager(t, { now: () => now });
    const app = visualizationApp(makeService(makeRobot({ port: 10053 }), manager));
    const base = sessionUrl();
    const page = randomUUID();
    const create = await postPage(app, base, page);
    assert.equal(create.status, 201);
    const { sessionId } = await create.json();
    const original = manager.getSnapshot(sessionId);
    assert.ok(original);
    now += 1_000;

    for (const [url, pageId] of [[sessionUrl("sol-2"), page], [sessionUrl("sol-1", "robot-2"), page], [base, randomUUID()]]) {
      const heartbeat = await postPage(app, `${url}/${sessionId}/heartbeat`, pageId);
      assert.equal(heartbeat.status, 404);
      assert.equal((await heartbeat.json()).error, SESSION_NOT_FOUND.code);
      assert.equal((await postPage(app, `${url}/close-page`, pageId)).status, 204);
      assert.deepEqual(manager.getSnapshot(sessionId), original);
    }
    const duplicate = await postPage(app, base, page);
    assert.equal(duplicate.status, 201);
    assert.equal((await duplicate.json()).sessionId, sessionId);
  });

  it("rejects different origins and non-loopback requests without changing the tunnel", async (t) => {
    let now = 1_000;
    const { manager, sshClients } = createManager(t, { now: () => now });
    const app = visualizationApp(makeService(makeRobot({ port: 10053 }), manager));
    const base = sessionUrl();
    const page = randomUUID();
    const create = await postPage(app, base, page);
    assert.equal(create.status, 201);
    const { sessionId } = await create.json();
    const original = manager.getSnapshot(sessionId);
    assert.ok(original);
    now += 1_000;

    const otherOrigin = { Origin: "http://localhost:3001" };
    for (const request of [
      postPage(app, base, randomUUID(), otherOrigin),
      postPage(app, `${base}/${sessionId}/heartbeat`, page, otherOrigin),
      postPage(app, `${base}/close-page`, page, otherOrigin),
      postPage(app, sessionUrl("sol-1", "robot-1", "http://robotops.example:3000"), randomUUID()),
      postPage(app, `${base}/close-page`, page, { "Sec-Fetch-Site": "cross-site" }),
    ]) {
      const denied = await request;
      assert.equal(denied.status, 403);
      assert.equal((await denied.json()).error, "VISUALIZATION_LOCAL_ORIGIN_REQUIRED");
    }
    assert.deepEqual(manager.getSnapshot(sessionId), original);
    assert.equal(sshClients.length, 1);
  });

  it("remembers an early close-page before the create request arrives", async (t) => {
    const { manager, sshClients, servers } = createManager(t);
    const app = visualizationApp(makeService(makeRobot({ port: 10053 }), manager));
    const base = sessionUrl("sol-1", "robot-1", "http://[::1]:3000");
    const page = randomUUID();

    assert.equal((await postPage(app, `${base}/close-page`, page)).status, 204);
    const delayed = await postPage(app, base, page);
    assert.equal(delayed.status, 404);
    assert.equal((await delayed.json()).error, SESSION_NOT_FOUND.code);
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(sshClients.length, 0);
    assert.equal(servers.length, 0);
    assert.equal((await postPage(app, base, randomUUID())).status, 201);
  });

  it("cancels a page's in-flight create during SSH startup", async (t) => {
    const { manager, sshClients, servers } = createManager(t, { sshMode: "pending", timeoutMs: 5_000 });
    const app = visualizationApp(makeService(makeRobot({ port: 10053 }), manager));
    const base = sessionUrl("sol-1", "robot-1", "http://127.0.0.1:3000");
    const page = randomUUID();
    const creating = postPage(app, base, page);
    await waitFor(() => !!sshClients[0]?.connectConfig, "SSH startup should be in flight");

    const [firstClose, secondClose, cancelled] = await Promise.all([
      postPage(app, `${base}/close-page`, page),
      postPage(app, `${base}/close-page`, page),
      creating,
    ]);
    assert.equal(firstClose.status, 204);
    assert.equal(secondClose.status, 204);
    assert.equal(cancelled.status, 404);
    assert.equal((await cancelled.json()).error, SESSION_NOT_FOUND.code);
    assert.equal(sshClients[0].destroyCount, 1);

    sshClients[0].emit("ready");
    await nextTurn();
    assert.equal(servers.length, 0);
    assert.equal(manager.getSessionCount(), 0);
  });

  it("TC-RM-BE-066 clears only the edited robot's tunnels and rejects late session creation", async (t) => {
    const { manager } = createManager(t);
    const a = await manager.createSession(tunnelInput());
    const b = await manager.createSession(tunnelInput({ robotId: "robot-2", sshPort: 10054 }));
    await manager.closeSolution("sol-1", "robot-changed", "robot-1");
    assert.equal(manager.getSnapshot(a.id), undefined);
    assert.equal(manager.getSnapshot(b.id)?.state, "READY");
    const service = new RobotVisualizationService({
      getRobotInfo: robotLookup(makeRobot({ port: 10053 })),
      get: robotLookup(makeRobot({ port: 10055 })),
    }, manager, undefined, undefined, "mapping:");
    await assert.rejects(service.createSession("sol-1", "robot-1", randomUUID()), SESSION_NOT_FOUND);
    assert.equal(manager.getSessionCount(), 1);
  });

  for (const [field, changes] of [["address", { address: "192.0.2.111" }], ["SSH port", { port: 22 }]] as const) {
    it(`invalidates the old tunnel on heartbeat when the robot's ${field} changes`, async (t) => {
      const { manager, sshClients, servers } = createManager(t);
      const initialRobot = makeRobot({ port: 10053 });
      let currentRobot = initialRobot;
      const service = new RobotVisualizationService({
        getRobotInfo: robotLookup(initialRobot),
        get: (...args) => robotLookup(currentRobot)(...args),
      }, manager);
      const page = randomUUID();
      const { sessionId } = await service.createSession("sol-1", "robot-1", page);
      assert.ok(sessionId);
      assert.equal((await service.heartbeat("sol-1", "robot-1", sessionId, page)).state, "READY");

      currentRobot = { ...initialRobot, ...changes };
      await assert.rejects(service.heartbeat("sol-1", "robot-1", sessionId, page), SESSION_NOT_FOUND);
      assert.equal(manager.getSnapshot(sessionId), undefined);
      assert.equal(servers[0].address(), null);
      assert.equal(sshClients[0].destroyCount, 1);
    });
  }

  it("listens only on loopback and forwards bytes through a real Node TCP server", { timeout: 5_000 }, async (t) => {
    const ssh = new FakeSsh();
    const servers: Server[] = [];
    const manager = new SshTunnelManager({
      ...TEST_CREDENTIALS,
      sshFactory: () => ssh as unknown as Client,
      serverFactory: () => {
        const server = createServer();
        servers.push(server);
        return server;
      },
      leaseTimers: false,
      sshReadyTimeoutMs: 1_000,
    });
    let disposeSocket: (() => Promise<void>) | undefined;
    t.after(async () => {
      await disposeSocket?.();
      try {
        await manager.closeAll("test-cleanup");
      } finally {
        await Promise.all(servers.filter((server) => server.listening).map((server) =>
          new Promise<void>((resolve) => server.close(() => resolve()))
        ));
      }
    });

    const session = await manager.createSession(tunnelInput());
    const listener = servers.find((server) => server.listening);
    assert.ok(listener);
    assert.deepEqual(listener.address(), { address: "127.0.0.1", family: "IPv4", port: session.localPort });
    assert.equal(session.localHost, "127.0.0.1");

    const socket = netConnect({ host: "127.0.0.1", port: session.localPort });
    const closed = new Promise<void>((resolve) => socket.once("close", resolve));
    disposeSocket = async () => {
      socket.destroy();
      await closed;
    };
    let socketError: Error | undefined;
    socket.on("error", (error) => { socketError = error; });
    await once(socket, "connect", { signal: t.signal });
    await waitFor(() => ssh.channels.length === 1, "expected one SSH channel for the TCP connection");
    const channel = ssh.channels[0];
    const localReceived: Buffer[] = [];
    socket.on("data", (chunk: Buffer) => localReceived.push(chunk));
    socket.write("browser-frame");
    await waitFor(() => Buffer.concat(channel.outbound).length >= "browser-frame".length, "browser bytes did not reach SSH");
    assert.equal(Buffer.concat(channel.outbound).toString(), "browser-frame");
    channel.inject("robot-frame");
    await waitFor(() => Buffer.concat(localReceived).length >= "robot-frame".length, "SSH bytes did not reach the browser");
    assert.equal(Buffer.concat(localReceived).toString(), "robot-frame");

    await manager.closeSession(session.id, "test");
    await closed;
    assert.equal(socketError, undefined);
    assert.equal(socket.destroyed, true);
    assert.equal(channel.destroyed, true);
    assert.equal(listener.address(), null);
    assert.equal(manager.getSessionCount(), 0);
    assert.equal(ssh.destroyCount, 1);
  });
});
