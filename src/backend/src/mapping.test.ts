import { it, describe } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import ssh2 from "ssh2";
import { MockSshTunnelManager } from "./services/mockSshTunnelManager.js";
import { RobotVisualizationService } from "./services/robotVisualizationService.js";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { getVisualizationSshHostVerifier, SSH_PASSWORD } from "./config.js";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  existsSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { Hono } from "hono";
import AdmZip from "adm-zip";
import { MappingService } from "./services/mapping/service.js";
import {
  type Action,
  type Target,
  type Job,
  type Progress,
  BeforeDispatch,
  fresh,
} from "./services/mapping/model.js";
import { MockDevice, mapFixture } from "./services/mapping/mock.js";
import { toolsBundle, jobScript, sessionCommand, SshDevice, packageHash } from "./services/mapping/ssh.js";
import { receive, verify, digest } from "./services/mapping/artifacts.js";
import { mappingRoutes } from "./routes/mappingRoutes.js";

const t: Target = { solutionId: "site", robotId: "a", address: "192.0.2.61", port: 22 };
class Device extends MockDevice {
  calls: Action[] = [];
  fail?: Action;
  before?: Action;
  after?: (job: Job) => void;
  constructor() {
    super(0);
  }
  override async run(target: Target, j: Job, progress: Progress, dispatch: () => void) {
    if (this.before === j.action) throw new BeforeDispatch("Not ready");
    this.calls.push(j.action);
    await super.run(target, j, progress, dispatch);
    this.after?.(j);
    if (j.action === this.fail) throw new Error("private sentinel");
  }
}
async function fixture(test: { after: (fn: () => void) => void }, original = "active") {
  const directory = mkdtempSync(join(tmpdir(), "robotops-mapping-"));
  const device = new Device();
  device.current(t).vrs = original;
  const options = { directory, device, mock: true, stableMs: 0 };
  const service = new MappingService(options);
  test.after(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await service.inspect(t);
  const status = () => service.snapshot(t);
  const request = (action: Action) => {
    const { modeId, runId, revision } = status();
    return { action, modeId, runId, expectedRevision: revision, requestId: randomUUID(), confirmed: true };
  };
  async function finish(id: string) {
    for (let i = 0; i < 500 && !service.operation(t, id).finished; i++) await wait(5);
    assert.ok(service.operation(t, id).finished);
    return status();
  }
  const run = (action: Action) => finish(service.submit(t, { ...request(action), overwrite: true }));
  return { device, service, status, request, finish, run, options };
}
describe("Robot mapping", () => {
  it("TC-RM-BE-001/002 rejects foreign origins and untrusted fields, no automatic writes", async (test) => {
    const { service, device, request } = await fixture(test);
    const app = new Hono();
    app.route(
      "/api/solutions/:solutionId/robots",
      mappingRoutes(service, { getRobotInfo: async () => ({ ...t, id: "a" }) } as unknown as Parameters<
        typeof mappingRoutes
      >[1]),
    );
    const base = "http://localhost/api/solutions/site/robots/a/mapping";
    const reply = await app.request(base + "/status", { headers: { Origin: "http://other.example" } });
    assert.equal(reply.status, 403);
    const status = await app.request(base + "/status");
    assert.equal(status.headers.get("Cache-Control"), "no-store");
    for (const key of ["path", "address", "command", "sudo"]) {
      const r = await app.request(base + "/operations", {
        method: "POST",
        body: JSON.stringify({ ...request("prepare"), [key]: "x" }),
      });
      assert.equal(r.status, 422);
    }
    device.current(t).state = 1;
    await service.inspect(t);
    assert.deepEqual(service.snapshot(t).allowedActions, []);
    assert.deepEqual(device.calls, []);
  });
  it("TC-RM-BE-027 streams verified files, handles cancellation and rejects changed files", async (test) => {
    const { service, run } = await fixture(test);
    await run("prepare");
    await run("start");
    await run("stop");
    await run("preview");
    const { runId } = await run("download");
    const app = new Hono();
    app.route(
      "/api/solutions/:solutionId/robots",
      mappingRoutes(service, { getRobotInfo: async () => ({ ...t, id: "a" }) } as unknown as Parameters<
        typeof mappingRoutes
      >[1]),
    );
    const base = `http://localhost/api/solutions/site/robots/a/mapping/runs/${runId}/files/`;
    for (const kind of ["png", "zip"] as const) {
      const { path } = service.file(t, runId!, kind);
      const response = await app.request(base + kind);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Content-Type"), kind === "png" ? "image/png" : "application/zip");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(path));
      await (await app.request(base + kind)).body!.cancel();
      writeFileSync(path, "changed");
      assert.equal((await app.request(base + kind)).status, 410);
    }
  });
  it("TC-RM-BE-005/006 accepts a request once and protects aliases and identity", async (test) => {
    const { service, device, request, finish } = await fixture(test);
    const body = request("prepare");
    const id = service.submit(t, body);
    assert.equal(service.submit(t, body), id);
    assert.throws(() => service.submit(t, { ...body, action: "restore" }));
    assert.throws(() => service.submit(t, { ...body, requestId: randomUUID() }));
    await finish(id);
    assert.equal(service.submit(t, body), id);
    const alias = { ...t, solutionId: "another" };
    await service.inspect(alias);
    assert.deepEqual(service.snapshot(alias).allowedActions, []);
    assert.throws(() => service.snapshot({ ...t, address: "192.0.2.22" }));
    assert.match(service.snapshot(alias).error!, /Another mapping session/);
    assert.equal(service.snapshot(t).phase, "Ready");
    assert.deepEqual(device.calls, ["prepare"]);
  });
  it("TC-RM-BE-007 replaces a changed endpoint without inheriting operations or VRS recovery", async (test) => {
    const { service, device, options, request, run } = await fixture(test);
    const old = request("prepare");
    await run("prepare");
    const start = request("start");
    const next = { ...t, port: 10053 };
    service.detach(t.solutionId, t.robotId, { address: next.address, port: next.port });
    await service.inspect(next);
    assert.throws(() => service.submit(next, old), /State changed/);
    assert.throws(() => service.submit(next, start), /State changed/);
    const restart = new MappingService(options);
    await restart.inspect(next);
    const fresh = restart.snapshot(next);
    assert.equal(fresh.phase, "Idle");
    assert.equal(fresh.modeId, undefined);
    assert.equal(fresh.services.original, undefined);
    assert.deepEqual(fresh.allowedActions, ["prepare"]);
    assert.deepEqual(device.calls, ["prepare"]);
    assert.equal(device.current(t).vrs, "inactive");
  });
  it("TC-RM-BE-007 detaches before dispatch and ignores late results after deletion", async (test) => {
    const { device, options, request, service } = await fixture(test);
    const other = { ...t, solutionId: "another", address: "192.0.2.99" };
    await service.inspect(other);
    let attempted = false;
    device.run = async (_target, _job, _progress, dispatch) => {
      service.detach(t.solutionId);
      assert.throws(dispatch, BeforeDispatch);
      attempted = true;
    };
    service.submit(t, request("prepare"));
    await wait(0);
    assert.ok(attempted);
    assert.equal(readdirSync(options.directory).length, 1);
    assert.deepEqual(service.snapshot(other).allowedActions, ["prepare"]);
    const checking = service.inspect(other);
    const ready = service.ready(other);
    service.detach(other.solutionId, other.robotId);
    await Promise.all([assert.rejects(checking, /target changed/), assert.rejects(ready, /target changed/)]);
    assert.deepEqual(readdirSync(options.directory), []);
    assert.equal(new MappingService(options).snapshot(t).modeId, undefined);
  });
  it("TC-RM-BE-007 never resurrects a deleted journal after a dispatched command completes", async (test) => {
    const { device, options, request, service } = await fixture(test);
    let completed = false;
    device.run = async (_target, _job, _progress, dispatch) => {
      dispatch();
      service.detach(t.solutionId, t.robotId);
      completed = true;
    };
    service.submit(t, request("prepare"));
    await wait(0);
    assert.ok(completed);
    assert.deepEqual(readdirSync(options.directory), []);
  });
  it("TC-RM-BE-061 discards late registration reads and confirmations from a removed registration", async (test) => {
    const { service, device, request, options } = await fixture(test);
    const old = request("prepare");
    let inspections = 0;
    const inspect = device.inspect.bind(device);
    device.inspect = async (...args) => {
      inspections++;
      return inspect(...args);
    };
    for (const change of ["remove", "edit"]) {
      const app = new Hono();
      const registered = { ...t, id: t.robotId };
      const robots = {
        getRobotInfo: async () => {
          service.detach(
            t.solutionId,
            t.robotId,
            change === "edit" ? { address: t.address, port: 10053 } : undefined,
          );
          return registered;
        },
      } as unknown as Parameters<typeof mappingRoutes>[1];
      app.route("/api/solutions/:solutionId/robots", mappingRoutes(service, robots));
      const response = await app.request("http://localhost/api/solutions/site/robots/a/mapping/inspect", {
        method: "POST",
      });
      assert.equal(response.status, 409);
      assert.match((await response.json()).message, /target changed/);
      assert.equal(inspections, change === "remove" ? 0 : 1);
      if (change === "remove") {
        assert.deepEqual(readdirSync(options.directory), []);
        await service.inspect(t);
        assert.throws(() => service.submit(t, old), /State changed/);
      } else {
        assert.throws(() => service.snapshot(t), /target changed/);
        assert.equal(service.snapshot({ ...t, port: 10053 }).modeId, undefined);
      }
    }
    assert.deepEqual(device.calls, []);
  });
  it("TC-RM-BE-062 checks registrations before resuming stale or interrupted journals", async (test) => {
    for (const change of ["remove", "edit", "same", "unavailable"]) {
      const { service, device, run, options } = await fixture(test);
      await run("prepare");
      const before = await run("start");
      service.close();
      const restarted = new MappingService(options);
      const next = { ...t, address: "192.0.2.166" };
      let checks = 0;
      const inspect = device.inspect.bind(device);
      device.inspect = async (...args) => {
        checks++;
        return inspect(...args);
      };
      await restarted.reconcileTargets(async () => {
        if (change === "unavailable") throw new Error("Temporary storage issue");
        return change === "edit" ? next : change === "remove" ? undefined : t;
      });
      assert.equal(checks, 0);
      if (change === "remove") {
        assert.deepEqual(readdirSync(options.directory), []);
      } else if (change === "edit") {
        await restarted.inspect(next);
        assert.equal(restarted.snapshot(next).modeId, undefined);
        assert.deepEqual(restarted.snapshot(next).allowedActions, ["prepare"]);
      } else {
        await restarted.inspect(t);
        assert.equal(restarted.snapshot(t).runId, before.runId);
        assert.deepEqual(restarted.snapshot(t).allowedActions, ["stop"]);
      }
      assert.deepEqual(device.calls, ["prepare", "start"]);
    }
  });
  it("TC-RM-BE-063 stops monitoring and file checks when detached mid-read", async (test) => {
    for (const phase of ["monitor", "verify"]) {
      const { device, service, options, run } = await fixture(test);
      await run("prepare");
      await run("start");
      if (phase === "verify") await run("stop");
      device.current(t).state = 2;
      const inspect = device.inspect.bind(device);
      let checks = 0;
      device.inspect = async (...args) => {
        checks++;
        const snapshot = await inspect(...args);
        service.detach(t.solutionId);
        return snapshot;
      };
      await assert.rejects(service.inspect(t, phase === "monitor"), /target changed/);
      assert.equal(checks, 1);
      assert.deepEqual(readdirSync(options.directory), []);
    }
  });
  it("TC-RM-BE-064 never publishes a transfer completed after deletion", async (test) => {
    const { service, device, request, run, options } = await fixture(test);
    await run("prepare");
    await run("start");
    await run("stop");
    const read = device.read.bind(device);
    let written = false;
    device.read = async (...args) => {
      await read(...args);
      service.detach(t.solutionId);
      written = true;
    };
    service.submit(t, request("download"));
    for (let i = 0; i < 100 && (!written || readdirSync(options.directory).length); i++) await wait(5);
    assert.ok(written);
    assert.deepEqual(readdirSync(options.directory), []);
  });
  it("TC-RM-BE-065 preserves state 4 recovery when another operation changes Picasso before export", async (test) => {
    const { device, run, service, status } = await fixture(test);
    await run("prepare");
    await run("start");
    await run("stop");
    device.current(t).state = 4;
    await run("download");
    assert.match(status().error!, /Picasso exception/);
    assert.deepEqual(status().allowedActions, ["prepare"]);
    assert.equal(status().runId, undefined);
    await run("prepare");
    await service.inspect(t);
    assert.equal((await run("restore")).services.vrs, "active");
    assert.deepEqual(device.calls, ["prepare", "start", "stop", "prepare", "restore"]);
  });
  it("TC-RM-BE-009/010 validates the bundled allowlist and original ARM64 utility", () => {
    const files = toolsBundle();
    assert.equal(files.length, 13);
    assert.deepEqual(
      files.find((file) => file.name === "prepare_mapping.sh")?.bytes,
      readFileSync(new URL("../../scripts/robot-mapping/mapping/prepare_mapping.sh", import.meta.url)),
    );
    assert.equal(files.find((f) => f.name === "grpcurl_arm")?.bytes.readUInt16LE(18), 183);
    assert.ok(!files.some((f) => /playback|patch/.test(f.name)));
    assert.throws(() => toolsBundle(Buffer.alloc(12)));
    assert.throws(() => jobScript({ id: "invalid" } as Job, "true"));
  });
  it("TC-RM-BE-011 isolates unknown states, exceptions and prior results", async (test) => {
    const { device, service, status } = await fixture(test);
    for (const state of [0, 1, 2, 3, 4, 5]) {
      device.current(t).state = state;
      await service.inspect(t);
      assert.deepEqual(status().allowedActions, [0, 2, 3, 4].includes(state) ? ["prepare"] : []);
    }
  });
  for (const original of ["active", "inactive"])
    it("TC-RM-BE-014/020 two rounds retain the " + original + " baseline", async (test) => {
      const { run, request, device, status } = await fixture(test, original);
      const first = await run("prepare");
      const start = await run("start");
      assert.equal(start.phase, "Mapping");
      const saved = await run("stop");
      assert.equal(saved.phase, "Results");
      assert.throws(() => service.submit(t, request("start")));
      const next = await run("start");
      assert.equal(next.modeId, first.modeId);
      assert.notEqual(next.runId, start.runId);
      assert.equal(next.services.original, original);
      assert.deepEqual(next.allowedActions, ["stop"]);
      await run("stop");
      assert.equal(device.current(t).vrs, "inactive");
      assert.equal((await run("restore")).services.vrs, original);
      assert.equal(status().modeId, undefined);
    });
  it("TC-RM-BE-015/028 never reports success on state 4 or leaks errors", async (test) => {
    const { device, run, service, status } = await fixture(test);
    await run("prepare");
    await run("start");
    device.after = () => {
      device.current(t).state = 4;
    };
    device.fail = "stop";
    await run("stop");
    await service.inspect(t);
    assert.match(status().error!, /exception/i);
    assert.deepEqual(status().allowedActions, ["prepare"]);
    assert.doesNotMatch(JSON.stringify(status()), /sentinel/);
  });
  it("TC-RM-BE-016/017/018 recovers a lost save receipt after restart without dispatching again", async (test) => {
    const { device, run, options } = await fixture(test);
    await run("prepare");
    await run("start");
    device.fail = "stop";
    const result = await run("stop");
    assert.equal(result.phase, "Review");
    const recovered = new MappingService(options);
    assert.deepEqual(recovered.snapshot(t).allowedActions, []);
    await recovered.inspect(t);
    assert.equal(recovered.snapshot(t).phase, "Results");
    assert.equal(recovered.snapshot(t).recovered, true);
    assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
  });
  it("TC-RM-BE-019 blocks an external end until a fresh check", async (test) => {
    const { device, service, run, status } = await fixture(test);
    await run("prepare");
    await run("start");
    device.current(t).state = 2;
    await service.inspect(t);
    assert.deepEqual(status().allowedActions, []);
    await service.inspect(t);
    assert.ok(status().allowedActions.includes("prepare"));
    assert.ok(!status().allowedActions.includes("download"));
  });
  it("TC-RM-BE-021 preflight failures can be inspected without a stuck operation", async (test) => {
    const { device, service, run, status } = await fixture(test);
    device.before = "prepare";
    assert.match((await run("prepare")).error!, /Not ready/);
    await service.inspect(t);
    assert.deepEqual(status().allowedActions, ["prepare"]);
    assert.equal(device.calls.length, 0);
  });
  it("TC-RM-BE-022/024/027 old ZIP cannot replace a missing result and a PNG is retrievable independently", async (test) => {
    const { device, service, run } = await fixture(test);
    const old = { hash: "old", modified: "1", bytes: 3, inode: "1" };
    assert.ok(!fresh(old, old, 1));
    assert.ok(fresh(old, { ...old, inode: "2" }, 1));
    device.current(t).files.zip = old;
    await service.inspect(t);
    await run("prepare");
    await run("start");
    device.after = () => {
      device.current(t).files.zip = old;
    };
    const saved = await run("stop");
    assert.equal(saved.artifacts.zip.state, "STALE");
    assert.ok(!saved.allowedActions.includes("download"));
    await run("preview");
    const file = service.file(t, saved.runId!, "png");
    assert.deepEqual(readFileSync(file.path), mapFixture());
    assert.throws(() => service.file(t, saved.runId!, "zip"));
    assert.throws(() => service.file(t, "../bad", "png"));
  });
  it("TC-RM-BE-025/026 rejects malformed files and removes failed transfers", async (test) => {
    const { options, run, service } = await fixture(test);
    assert.throws(() => verify("png", mapFixture().subarray(0, 25)));
    const zip = new AdmZip();
    zip.addFile("not-a-sketch/map", Buffer.from("bad"));
    assert.throws(() => verify("zip", zip.toBuffer()));
    const path = join(options.directory, "mock.zip");
    await assert.rejects(
      receive("zip", { bytes: 5, inode: "a", hash: "bad", modified: "1" }, path, async () => {
        throw new Error();
      }),
    );
    assert.ok(!existsSync(path + ".part"));
    await run("prepare");
    await run("start");
    await run("stop");
    const result = await run("download");
    assert.equal(readFileSync(service.file(t, result.runId!, "zip").path).toString("ascii", 0, 2), "PK");
  });
});
it("TC-RM-BE-003/004 separates mapping leases from navigation on the same page ID", async (test) => {
  const manager = new MockSshTunnelManager();
  test.after(() => manager.closeAll("done"));
  const info = { ...t, id: t.robotId, port: 10081, alias: "test", basicInfo: null };
  const robots = {
    get: async () => info,
    getRobotInfo: async () => info,
  } as unknown as ConstructorParameters<typeof RobotVisualizationService>[0];
  let grants = 0;
  const normal = new RobotVisualizationService(robots, manager, undefined, () => grants++);
  const mapping = new RobotVisualizationService(robots, manager, undefined, undefined, "mapping:");
  const args = [t.solutionId, t.robotId, randomUUID()] as const;
  const visual = await normal.createSession(...args);
  const monitor = await mapping.createSession(...args);
  assert.equal(grants, 1);
  assert.equal(visual.tunnel?.localPort, 10081);
  assert.ok(monitor.tunnel!.localPort >= 49152);
  assert.equal(monitor.tunnel!.remotePort, 10081);
  await assert.rejects(normal.heartbeat(t.solutionId, t.robotId, monitor.sessionId!, args[2]));
  await mapping.closePage(...args);
  assert.ok(!manager.getSnapshot(monitor.sessionId!));
  assert.equal((await normal.heartbeat(t.solutionId, t.robotId, visual.sessionId!, args[2])).state, "READY");
});

it("TC-RM-BE-008/010/011/026 runs SSH checks and SFTP transfers against a loopback peer", async (test) => {
  const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
    type: "sec1",
    format: "pem",
  });
  const parsed = ssh2.utils.parseKey(key);
  if (parsed instanceof Error) throw parsed;
  const commands: string[] = [];
  const uploads = new Map<string, Buffer[]>();
  const png = mapFixture();
  const stamp = { bytes: png.length, modified: "1234567.123456789", inode: "12", hash: digest(png) };
  let installed = false;
  let deniedCode = 0;
  let authenticatedCommands = 0;
  let receiptValue = "missing";
  let runWorker: ((command: string, channel: ssh2.ServerChannel, disconnect: () => void) => void) | undefined;
  let state = "i 0";
  let authentications = 0;
  const server = new ssh2.Server({ hostKeys: [key] }, (client) => {
    client.on("error", (error) => {
      const code = (error as NodeJS.ErrnoException).code;
      if (error.message !== "KEY_EXCHANGE_FAILED" && code !== "EPIPE" && code !== "ECONNRESET") throw error;
    });
    client.on("authentication", (ctx) => {
      if (ctx.method !== "password") return ctx.reject();
      authentications++;
      ctx.accept();
    });
    if ("setNoDelay" in client && typeof client.setNoDelay === "function") client.setNoDelay(true);
    client.on("session", (accept) => {
      const session = accept();
      session.on("sftp", (open) => {
        const s = open();
        s.on("OPEN", (id, name, flags) => {
          if (flags & ssh2.utils.sftp.OPEN_MODE.WRITE) uploads.set(name, []);
          else assert.equal(name, "/opt/cosmos/map/preview/PreviewMap.png");
          s.handle(id, Buffer.from(name));
        });
        s.on("FSETSTAT", (id) => s.status(id, 0));
        s.on("WRITE", (id, handle, _offset, data) => {
          uploads.get(String(handle))!.push(Buffer.from(data));
          s.status(id, 0);
        });
        s.on("READ", (id, _handle, offset, length) => {
          if (offset >= png.length) s.status(id, 1);
          else s.data(id, png.subarray(offset, offset + length));
        });
        s.on("CLOSE", (id) => s.status(id, 0));
      });
      session.on("exec", (open, _reject, info) => {
        commands.push(info.command);
        const channel = open();
        const cmd = info.command;
        if (runWorker) return runWorker(cmd, channel, () => client.end());
        const output = cmd.includes("value=interrupted")
          ? receiptValue
          : cmd.includes("echo yes; else echo no")
            ? installed
              ? "yes"
              : "no"
            : cmd.includes("MappingState")
              ? ["active", "323", state, "1234567", "missing", "missing"].join("\n")
              : cmd.includes("PreviewMap.png")
                ? Object.values(stamp).join(" ")
                : "running";
        const reply = () => {
          channel.write(output + "\n");
          if (deniedCode) channel.stderr.write("private sentinel");
          channel.exit(deniedCode && cmd.includes("sudo -l") ? deniedCode : 0);
          channel.end();
        };
        if (cmd.includes("echo ROBOTOPS_MAPPING_READY")) {
          channel.write("ROBOTOPS_MAPPING_");
          channel.write("READY\nROBOTOPS_MAPPING_READY\n");
          if (cmd.includes("mapping_progress=1")) {
            channel.write("STEP release_");
            channel.write("pivot\nSTEP private sentinel\nSTEP release_davinci\n");
          }
        }
        if (cmd.includes("read -t 30 -r mapping_password")) {
          channel.once("data", (input: Buffer) => {
            assert.ok(input.equals(Buffer.from(SSH_PASSWORD + "\n")));
            authenticatedCommands++;
            reply();
          });
        } else reply();
      });
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  test.after(() => {
    server.close();
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback port");
  const target = { ...t, address: "127.0.0.1", port: address.port };
  const fingerprint =
    "SHA256:" + createHash("sha256").update(parsed.getPublicSSH()).digest("base64").replace(/=$/, "");
  const endpoint = target.address + ":" + target.port;
  const withKeys = (raw?: string) => new SshDevice(getVisualizationSshHostVerifier(raw));
  const ssh = withKeys(JSON.stringify({ [endpoint]: fingerprint }));
  const probe = await ssh.inspect(target);
  assert.equal(probe.state, 0);
  assert.equal(probe.pid, 323);
  assert.equal(commands.length, 1);
  assert.doesNotMatch(commands[0], /systemd-run|sudo|stop_mapping/);
  state = "i 5";
  await assert.rejects(ssh.inspect(target), /Unknown Picasso/);
  const job: Job = {
    action: "stop",
    state: 1,
    pid: 100,
    id: randomUUID(),
    vrs: "inactive",
    restore: false,
  };
  state = "i 0";
  assert.equal((await ssh.inspect(target, job)).receipt, "interrupted");
  assert.match(commands.at(-1)!, /flock -sn 8/);
  await test.test(
    "TC-RM-BE-033 distinguishes an in-flight command from an abandoned receipt",
    { skip: process.platform !== "linux" },
    () => {
      const stdout = commands.at(-2)!;
      const home = mkdtempSync(join(tmpdir(), "mapping-receipt-"));
      test.after(() => rmSync(home, { recursive: true, force: true }));
      const root = join(home, ".robotops-mapping");
      mkdirSync(root);
      const record = join(root, job.id + ".result");
      const lock = join(root, "lock");
      const run = (locked = false) => {
        const cmd = locked
          ? (["flock", [lock, "/bin/bash", "-c", stdout]] as const)
          : (["/bin/bash", ["-c", stdout]] as const);
        const result = spawnSync(cmd[0], cmd[1], {
          cwd: home,
          env: { HOME: home, PATH: "/bin:/usr/bin" },
          encoding: "utf8",
        });
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim().split("\n")[0];
      };
      assert.equal(run(), "missing");
      writeFileSync(record, "running\n");
      assert.equal(run(), "interrupted");
      assert.equal(run(true), "running");
      assert.equal(run(), "interrupted");
      writeFileSync(record, "ok\n");
      assert.equal(run(), "ok");
    },
  );
  receiptValue = "interrupted\n123.45";
  assert.equal((await ssh.inspect(target, job)).receipt, "interrupted");
  receiptValue = "running\n123.45";
  await assert.rejects(ssh.inspect(target, job), /still running/);
  const directory = mkdtempSync(join(tmpdir(), "mapping-sftp-"));
  test.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "map.png");
  await test.test(
    "TC-RM-BE-029 enforces configured keys before authentication on every mapping channel",
    async () => {
      const before = authentications;
      const sent = commands.length;
      for (const config of [
        {},
        { [target.address + ":22"]: fingerprint },
        { [endpoint]: "SHA256:" + "A".repeat(43) },
      ]) {
        const rejected = withKeys(JSON.stringify(config));
        const failure = /SSH host key verification failed/;
        await assert.rejects(rejected.inspect(target), failure);
        await assert.rejects(rejected.validate(target, "png", stamp), failure);
        await assert.rejects(
          rejected.read(target, "png", stamp, file, () => {}),
          failure,
        );
        await assert.rejects(
          rejected.run(
            target,
            job,
            () => {},
            () => assert.fail("Unexpected dispatch"),
          ),
          failure,
        );
      }
      assert.throws(() => withKeys("invalid"), /SHA256/);
      assert.throws(() => withKeys(JSON.stringify({ [endpoint]: "invalid" })), /SHA256/);
      assert.equal(authentications, before);
      assert.equal(commands.length, sent);
      assert.equal(uploads.size, 0);
      assert.equal(existsSync(file), false);
    },
  );
  await test.test(
    "TC-RM-BE-030 accepts missing and blank SSH configuration without OpenSSH files",
    async () => {
      state = "i 0";
      for (const raw of [undefined, "", "  "]) {
        const service = new MappingService({ directory, device: withKeys(raw), mock: false });
        try {
          await service.inspect(target);
          const status = service.snapshot(target);
          assert.equal(status.ssh, true);
          assert.deepEqual(status.allowedActions, ["prepare"]);
        } finally {
          service.close();
        }
      }
      const localFile = join(directory, "default.png");
      await withKeys().read(target, "png", stamp, localFile, () => {});
      assert.deepEqual(readFileSync(localFile), png);
    },
  );
  await ssh.read(target, "png", stamp, file, () => {});
  assert.deepEqual(readFileSync(file), png);
  const prepare: Job = { ...job, action: "prepare", state: 0, vrs: "active", id: randomUUID() };
  let count = 0;
  const deploy = () =>
    ssh.run(
      target,
      prepare,
      () => {},
      () => {
        count++;
      },
    );
  await test.test("TC-RM-BE-031 identifies sudo and storage failures before deployment", async () => {
    for (const [code, reason] of [
      [43, "512 MiB"],
      [45, "VRS"],
      [46, "perception"],
      [47, "StartMapping"],
      [48, "StopMapping"],
    ] as const) {
      deniedCode = code;
      await assert.rejects(
        deploy(),
        (error) =>
          error instanceof BeforeDispatch &&
          error.message.includes(reason) &&
          !error.message.includes("sentinel"),
      );
      assert.equal(count, 0);
      assert.equal(uploads.size, 0);
    }
    deniedCode = 0;
  });
  await deploy();
  assert.equal(count, 1);
  assert.equal(uploads.size, 13);
  for (const tool of toolsBundle()) {
    const parts = uploads.get(`.robotops-mapping/upload-${prepare.id}/${tool.name}`);
    assert.equal(digest(Buffer.concat(parts!)), tool.hash);
  }
  uploads.clear();
  installed = true;
  const steps: string[] = [];
  await withKeys().run(
    target,
    { ...prepare, id: randomUUID() },
    (step) => steps.push(step),
    () => {
      count++;
    },
  );
  assert.equal(uploads.size, 0);
  assert.equal(count, 2);
  await test.test(
    "TC-RM-BE-032 supports systemd 237 and sends one direct D-Bus method per round action",
    async () => {
      assert.match(commands.at(-1)!, /source .*prepare_mapping\.sh --prepare/);
      assert.deepEqual(
        steps.filter((step) => step.includes("gRPC")),
        ["Stopping Pivot localization over gRPC", "Releasing the previous DaVinci session over gRPC"],
      );
      assert.ok(!steps.some((step) => step.includes("sentinel")));
      assert.ok(!commands.some((cmd) => cmd.includes("restart cosmos.picasso.service")));
      const sent = commands.length;
      const authBefore = authenticatedCommands;
      for (const action of ["start", "stop", "restore"] as const) {
        await ssh.run(
          target,
          {
            ...job,
            action,
            id: randomUUID(),
            state: action === "stop" ? 1 : 2,
            restore: action === "restore",
          },
          () => {},
          () => {},
        );
      }
      assert.equal(commands.length, sent + 3);
      assert.equal(authenticatedCommands, authBefore + 3);
      const [start, stop, restore] = commands.slice(sent);
      for (const cmd of [start, stop]) {
        assert.equal(cmd.match(/sudo dbus-send/g)?.length, 1);
        assert.doesNotMatch(cmd, /_mapping\.sh|grpcurl|sha256sum|systemctl (start|stop|restart)/);
      }
      assert.match(start, /\.StartMapping/);
      assert.match(stop, /--reply-timeout=900000 .*\.StopMapping/);
      assert.match(restore, /sudo systemctl start cosmos-vrs\.service/);
      assert.doesNotMatch(restore, /dbus-send/);
      for (const cmd of commands) {
        assert.ok(!cmd.includes(SSH_PASSWORD));
        assert.doesNotMatch(cmd, /boot_id|\.robotops-mapping\/owner|\.result\.owner/);
        assert.doesNotMatch(
          cmd,
          /systemd-run|--working-directory|loginctl|Linger|sudo -n|export mapping_password/,
        );
        if (cmd.includes("read -t 30 -r mapping_password")) assert.match(cmd, /\/usr\/bin\/sudo -k -S/);
      }
    },
  );
  await test.test(
    "TC-RM-BE-038 requires a device reservation before dispatch and releases once",
    async () => {
      let grants = 0;
      const submit = () =>
        ssh.run(
          target,
          job,
          () => {},
          () => {
            grants++;
          },
        );
      runWorker = (_cmd, _channel, disconnect) => disconnect();
      await assert.rejects(submit(), BeforeDispatch);
      assert.equal(grants, 0);
      runWorker = (_cmd, channel, disconnect) => {
        channel.once("data", () => disconnect());
        channel.write("ROBOTOPS_MAPPING_READY\nROBOTOPS_MAPPING_READY\n");
      };
      await assert.rejects(submit(), (err) => err instanceof Error && !(err instanceof BeforeDispatch));
      assert.equal(grants, 1);
      runWorker = undefined;
    },
  );
  await test.test(
    "TC-RM-BE-039 foreground SSH loss cannot abort a released D-Bus operation or replay it",
    { skip: process.platform !== "linux", timeout: 20000 },
    async () => {
      const home = mkdtempSync(join(tmpdir(), "mapping-disconnect-"));
      const root = join(home, ".robotops-mapping");
      mkdirSync(root);
      const owner = join(root, "owner");
      writeFileSync(owner, "untouched legacy file");
      const env = { HOME: home, PATH: home + ":/bin:/usr/bin" };
      const fake = (name: string, body: string) =>
        writeFileSync(join(home, name), "#!/bin/bash\nset -eu\n" + body + "\n", { mode: 0o700 });
      fake("systemctl", 'if [[ "$3" == MainPID ]]; then echo 100; else echo inactive; fi');
      fake("busctl", 'echo "i $(cat state)"');
      fake(
        "fixture-sudo",
        `read -r auth
    [[ "$auth" == local && "$5" == dbus-send ]]
    echo "$9" >> calls
    for i in {1..250}; do
      [[ -f release ]] && break
      sleep .02
    done
    [[ -f release ]]
    if [[ "$*" == *StartMapping ]]; then echo 1 > state; else echo 2 > state; fi
    echo "int32 200"`,
      );
      const local = (j: Job) => {
        const cmd = sessionCommand(jobScript(j, ""));
        const safe = cmd.replace("/usr/bin/sudo", "fixture-sudo");
        assert.match(safe, /fixture-sudo/);
        assert.ok(!safe.includes("/usr/bin/sudo"));
        return safe;
      };
      const calls = join(home, "calls");
      const release = join(home, "release");
      const poll = async (check: () => boolean) => {
        for (let i = 0; i < 180 && !check(); i++) await wait(20);
        assert.ok(check());
      };
      try {
        for (const [i, action] of (["start", "stop"] as const).entries()) {
          const current: Job = { ...job, action, id: randomUUID(), state: i };
          writeFileSync(join(home, "state"), String(i));
          rmSync(release, { force: true });
          const command = local(current);
          const worker = spawn("/bin/bash", ["-c", command], { cwd: home, env, detached: true });
          const done = once(worker, "exit");
          const record = join(root, current.id + ".result");
          const countCalls = () =>
            existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0;
          let dropped!: () => void;
          runWorker = (cmd, channel, disconnect) => {
            assert.equal(cmd, sessionCommand(jobScript(current, "")));
            worker.stdout.pipe(channel, { end: false });
            channel.once("data", () => worker.stdin.end("local\n"));
            dropped = disconnect;
          };
          let sent = 0;
          const lost = assert.rejects(
            ssh.run(
              target,
              current,
              () => {},
              () => {
                sent++;
              },
            ),
            (err) => err instanceof Error && !(err instanceof BeforeDispatch),
          );
          await poll(() => countCalls() === i + 1);
          assert.equal(sent, 1);
          assert.equal(readFileSync(record, "utf8").trim(), "running");
          dropped();
          process.kill(-worker.pid!, "SIGHUP");
          await lost;
          await done;
          assert.notEqual(spawnSync("flock", ["-n", join(root, "lock"), "/bin/true"]).status, 0);
          writeFileSync(release, "");
          await poll(() => readFileSync(record, "utf8").trim() === "ok");
          assert.equal(readFileSync(owner, "utf8"), "untouched legacy file");
          writeFileSync(join(home, "state"), String(i));
          const replay = spawnSync("/bin/bash", ["-c", local(current)], {
            cwd: home,
            env,
            input: "local\n",
          });
          assert.notEqual(replay.status, 0);
          assert.equal(countCalls(), i + 1);
        }
      } finally {
        runWorker = undefined;
        rmSync(home, { recursive: true, force: true });
      }
    },
  );
  if (process.platform === "linux")
    for (const cmd of commands) assert.equal(spawnSync("/bin/bash", ["-n", "-c", cmd]).status, 0);
});

it("TC-RM-BE-012/020 preserves restoration after a partial prepare failure", async (test) => {
  const { device, service, run, status } = await fixture(test);
  device.after = (j) => {
    if (j.action === "prepare") device.current(t).receipt = "failed";
  };
  await run("prepare");
  await service.inspect(t);
  assert.equal(status().services.original, "active");
  assert.equal(status().services.vrs, "inactive");
  assert.ok(status().allowedActions.includes("restore"));
  assert.equal((await run("restore")).services.vrs, "active");
});

it("TC-RM-BE-018 denies an ambiguous save with stale outputs", async (test) => {
  const { device, service, run, status } = await fixture(test);
  await run("prepare");
  await run("start");
  device.fail = "stop";
  device.after = () => {
    device.current(t).files = { png: null, zip: null };
  };
  await run("stop");
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.equal(status().phase, "Review");
  assert.match(status().error!, /new file/);
});

it("TC-RM-BE-023 detects a file replacement during stability checks", async (test) => {
  const { device, run } = await fixture(test);
  await run("prepare");
  await run("start");
  const inspect = device.inspect.bind(device);
  let n = 0;
  device.inspect = async (target, job) => {
    const p = await inspect(target, job);
    if (p.files.zip) p.files.zip.inode = String(++n);
    return p;
  };
  const status = await run("stop");
  assert.equal(status.artifacts.zip.state, "CHECKING");
  assert.equal(status.artifacts.png.state, "READY");
  assert.ok(!status.allowedActions.includes("download"));
});

it(
  "TC-RM-BE-012/015/020 validates the Bash job and its receipts with local stand-ins",
  { skip: process.platform !== "linux" },
  (test) => {
    const cwd = mkdtempSync(join(tmpdir(), "mapping-job-"));
    test.after(() => rmSync(cwd, { recursive: true, force: true }));
    const root = join(cwd, ".robotops-mapping");
    const version = join(root, packageHash);
    mkdirSync(version, { recursive: true });
    const simulate = (action: Job["action"], state: number, body: string, check = "true", pid = 22) => {
      const j = {
        id: randomUUID(),
        action,
        state: action === "stop" ? 1 : state,
        pid,
        vrs: "inactive",
        restore: false,
      };
      if (action === "prepare")
        writeFileSync(join(version, action + "_mapping.sh"), "#!/bin/bash\n" + body + "\n", { mode: 0o700 });
      const marker = j.id + ".state";
      const env = `
      busctl() { if [[ -f ${marker} ]]; then cat ${marker}; else echo "i ${state}"; fi; }
      systemctl() { if [[ "$3" == MainPID ]]; then echo 22; else echo inactive; fi; }
      standin() { read -r line; [[ "$line" == fixture && "$1" == dbus-send ]] || exit 98;  ${body.replaceAll("NEXT_STATE", marker) || "exit 98"}; }
    `;
      const script = jobScript(j, check).replace("/usr/bin/sudo -k -S -p ''", "standin");
      assert.ok(!script.includes("/usr/bin/sudo"));
      const result = spawnSync("/bin/bash", ["-c", env + script], {
        cwd,
        input: "fixture\n",
        env: { HOME: cwd, PATH: "/bin:/usr/bin" },
      });
      const receipt = readFileSync(join(root, j.id + ".result"), "utf8").trim();
      assert.equal(result.status === 0, receipt === "ok", String(result.stderr));
      return receipt;
    };
    assert.equal(simulate("prepare", 0, "exit 0", "false"), "rejected");
    assert.equal(existsSync(join(root, "owner")), false);
    assert.equal(simulate("prepare", 0, "exit 0"), "ok");
    assert.equal(existsSync(join(root, "owner")), false);
    assert.equal(simulate("start", 0, "echo '   int32 200'"), "accepted");
    assert.equal(simulate("start", 0, "echo '   int32 200'; echo 'i 1' > NEXT_STATE"), "ok");
    assert.equal(simulate("start", 0, "echo 'int32 2000'"), "declined");
    assert.equal(simulate("start", 0, "echo 'malformed'"), "unknown");
    assert.equal(simulate("start", 0, "echo '   int32 500'; exit 1"), "unknown");
    assert.equal(simulate("stop", 2, "exit 0"), "rejected");
    assert.equal(simulate("stop", 1, "exit 0", "true", 23), "rejected");
    assert.equal(simulate("start", 0, "exit 0", "true", 23), "rejected");
    assert.equal(simulate("stop", 1, "echo 'int32 200'"), "accepted");
    assert.equal(simulate("stop", 1, "echo 'int32 200'; echo 'i 2' > NEXT_STATE"), "ok");
    assert.equal(simulate("restore", 2, ""), "ok");
    assert.equal(existsSync(join(root, "owner")), false);
  },
);

it("TC-RM-BE-016/017 a restart during upload cannot create an unissued pending job", async (test) => {
  const { device, service, options, request, finish } = await fixture(test);
  let restart!: MappingService;
  device.run = async () => {
    restart = new MappingService(options);
    throw new BeforeDispatch("Upload interrupted.");
  };
  await finish(service.submit(t, request("prepare")));
  await restart.inspect(t);
  assert.deepEqual(restart.snapshot(t).allowedActions, ["prepare"]);
  assert.equal(restart.snapshot(t).modeId, undefined);
});

it("TC-RM-BE-015/017 requires positive start evidence and keeps the same run after restart", async (test) => {
  const { device, run, options } = await fixture(test);
  await run("prepare");
  const p = device.current(t);
  device.after = () => {
    p.receipt = "failed";
  };
  await run("start");
  const restarted = new MappingService(options);
  await restarted.inspect(t);
  assert.deepEqual(restarted.snapshot(t).allowedActions, []);
  p.receipt = "accepted";
  await restarted.inspect(t);
  const recovered = restarted.snapshot(t);
  assert.ok(recovered.runId);
  assert.equal(recovered.round, 1);
  assert.equal(recovered.started, undefined);
  assert.equal(recovered.recovered, true);
  assert.deepEqual(recovered.allowedActions, ["stop"]);
  await restarted.inspect(t);
  assert.equal(restarted.snapshot(t).runId, recovered.runId);
  assert.deepEqual(device.calls, ["prepare", "start"]);
});

it("TC-RM-BE-016/018 waits for a terminal receipt and never repeats stop", async (test) => {
  const { device, run, service, status } = await fixture(test);
  await run("prepare");
  await run("start");
  const p = device.current(t);
  device.after = () => {
    p.receipt = "running";
  };
  device.fail = "stop";
  const pending = await run("stop");
  assert.match(pending.error!, /running/);
  assert.equal(pending.waitingForReceipt, true);
  assert.deepEqual(pending.allowedActions, []);
  await service.inspect(t, true);
  assert.equal(status().phase, "Review");
  p.receipt = "ok";
  await service.inspect(t, true);
  assert.equal(status().phase, "Results");
  assert.equal(status().artifacts.zip.state, "READY");
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
});

it("TC-RM-BE-019/020 requires fresh preparation if VRS becomes active outside mapping", async (test) => {
  const { device, run, service, status, request } = await fixture(test, "inactive");
  await run("prepare");
  const stale = request("start");
  device.current(t).vrs = "active";
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(status().modeId, undefined);
  assert.throws(() => service.submit(t, stale));
  assert.deepEqual(device.calls, ["prepare"]);
  assert.equal((await run("prepare")).services.original, "active");
  await run("start");
  device.current(t).state = 3;
  await service.inspect(t);
  assert.equal(status().phase, "Review");
  await service.inspect(t);
  assert.ok(status().allowedActions.includes("restore"));
});

it("TC-RM-BE-014/027 preserves a confirmed result when the next start fails on the device", async (test) => {
  const { device, run, service, status } = await fixture(test);
  await run("prepare");
  await run("start");
  const first = await run("stop");
  await run("download");
  device.after = () => {
    Object.assign(device.current(t), { state: 2, receipt: "failed" });
  };
  const failed = await run("start");
  assert.equal(failed.runId, first.runId);
  assert.equal(failed.round, 1);
  await service.inspect(t);
  assert.equal(status().phase, "Results");
  assert.ok(status().allowedActions.includes("download"));
  device.after = undefined;
  const next = await run("start");
  assert.equal(next.round, 2);
  assert.notEqual(next.runId, first.runId);
  assert.ok(existsSync(service.file(t, first.runId!, "zip").path));
});

it("TC-RM-BE-022/023 refuses a pre-stop file and later replacements even after reinspection", async (test) => {
  const { device, run, service, status, options } = await fixture(test);
  await run("prepare");
  await run("start");
  const p = device.current(t);
  const during = { hash: "during", inode: "21", bytes: 500, modified: String(Date.now() / 1000) };
  assert.equal(fresh(during, { ...during, modified: String(Date.now() / 1000 + 1) }, 1), false);
  await wait(6);
  device.after = () => {
    p.files.zip = during;
  };
  const saved = await run("stop");
  assert.equal(saved.artifacts.zip.state, "STALE");
  assert.equal(saved.artifacts.png.state, "READY");
  const png = p.files.png!;
  p.files.png = { ...png, inode: "replaced" };
  await service.inspect(t);
  assert.equal(status().artifacts.png.state, "STALE");
  assert.ok(!status().allowedActions.includes("preview"));
  const restart = new MappingService(options);
  await restart.inspect(t);
  assert.equal(restart.snapshot(t).artifacts.png.state, "STALE");
  p.files.png = png;
  await restart.inspect(t);
  assert.equal(restart.snapshot(t).artifacts.png.state, "READY");
});

it("TC-RM-BE-020/021 rechecks perception before releasing the original service baseline", async (test) => {
  const { device, run, service, status } = await fixture(test);
  const prepared = await run("prepare");
  device.current(t).pid = 0;
  const failed = await run("restore");
  assert.equal(failed.modeId, prepared.modeId);
  assert.deepEqual(device.calls, ["prepare"]);
  await service.inspect(t);
  assert.ok(!status().allowedActions.includes("restore"));
  device.current(t).pid = 22;
  await service.inspect(t);
  assert.equal((await run("restore")).services.vrs, "active");
});

it("TC-RM-BE-006 prevents duplicate mapping via ThingId aliases without merging unrelated ports", async (test) => {
  const { options } = await fixture(test);
  const primary = { ...t, identity: "alpha2-1" };
  const alias = { ...t, address: "robot.local", port: 10053 };
  const service = new MappingService({
    ...options,
    knownRobots: () => [{ ...alias, thingsId: primary.identity }],
  });
  await service.inspect(primary);
  assert.deepEqual(service.snapshot(primary).allowedActions, ["prepare"]);
  const id = service.submit(primary, {
    requestId: randomUUID(),
    action: "prepare",
    confirmed: true,
    expectedRevision: service.snapshot(primary).revision,
  });
  const other = { ...alias, robotId: "other" };
  const separate = { ...alias, port: 10054, robotId: "separate" };
  await service.inspect(other);
  assert.deepEqual(service.snapshot(other).allowedActions, []);
  await service.inspect(separate);
  assert.deepEqual(service.snapshot(separate).allowedActions, ["prepare"]);
  while (!service.operation(primary, id).finished) await wait(5);
  await service.inspect(other);
  assert.deepEqual(service.snapshot(other).allowedActions, []);
});

it("TC-RM-BE-019 cannot silently resume an old run after an observed Picasso exception", async (test) => {
  const { device, service, run, status } = await fixture(test);
  await run("prepare");
  await run("start");
  device.current(t).state = 4;
  await service.inspect(t, true);
  assert.equal(status().phase, "Review");
  device.current(t).state = 1;
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.equal(status().observingExternal, false);
});

it("TC-RM-BE-021 retains export access but disallows another run after failed restore", async (test) => {
  const { device, run, service, status } = await fixture(test);
  await run("prepare");
  await run("start");
  await run("stop");
  device.after = () =>
    Object.assign(device.current(t), {
      vrs: "inactive",
      receipt: "failed",
    });
  await run("restore");
  await service.inspect(t);
  assert.equal(status().restoring, true);
  assert.deepEqual(status().allowedActions, ["restore", "preview", "download"]);
  device.after = undefined;
  await run("download");
  assert.ok(!status().allowedActions.includes("start"));
  assert.equal((await run("restore")).restoring, false);
  assert.ok(status().allowedActions.includes("prepare"));
});

it("TC-RM-BE-026/027 clears only the interrupted transfer on restart and preserves its verified copy", async (test) => {
  const { run, options, service } = await fixture(test);
  await run("prepare");
  await run("start");
  await run("stop");
  const saved = await run("download");
  const path = service.file(t, saved.runId!, "zip").path;
  const original = readFileSync(path);
  const journal = join(
    options.directory,
    readdirSync(options.directory).find((n) => n.endsWith(".json"))!,
  );
  const entry = JSON.parse(readFileSync(journal, "utf8"));
  delete entry.operations.at(-1).finished;
  writeFileSync(journal, JSON.stringify(entry));
  writeFileSync(path + ".part", original.subarray(0, 20));
  const restarted = new MappingService(options);
  assert.equal(existsSync(path + ".part"), false);
  assert.deepEqual(readFileSync(restarted.file(t, saved.runId!, "zip").path), original);
  await restarted.inspect(t);
  assert.ok(restarted.snapshot(t).allowedActions.includes("download"));
});

it("TC-RM-BE-034 stops once even when the reply precedes the state change", async (test) => {
  const { device, service, status, run, request, finish } = await fixture(test);
  await run("prepare");
  const first = await run("start");
  const p = device.current(t);
  device.after = () => Object.assign(p, { state: 1, receipt: "accepted" });
  device.fail = "stop";
  const original = request("stop");
  const id = service.submit(t, original);
  await finish(id);
  assert.equal(service.submit(t, original), id);
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.throws(() => service.submit(t, request("stop")));
  p.state = 2;
  await service.inspect(t);
  assert.equal(status().phase, "Results");
  assert.equal(status().runId, first.runId);
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
});

it("TC-RM-BE-035 resumes a pending save after SSH drops twice and Studio restarts", async (test) => {
  const { device, service, options, run } = await fixture(test);
  await run("prepare");
  const first = await run("start");
  const inspect = device.inspect.bind(device);
  let offline = false;
  device.inspect = async (...args) => {
    if (offline) throw new Error("connection closed");
    return inspect(...args);
  };
  device.after = () => {
    offline = true;
  };
  device.fail = "stop";
  const pending = await run("stop");
  assert.equal(pending.phase, "Review");
  assert.deepEqual(pending.allowedActions, []);
  service.close();
  const restarted = new MappingService(options);
  test.after(() => restarted.close());
  await restarted.inspect(t);
  offline = false;
  restarted.monitor();
  for (let i = 0; i < 85 && restarted.snapshot(t).phase !== "Results"; i++) await wait(50);
  const saved = restarted.snapshot(t);
  assert.equal(saved.phase, "Results");
  assert.equal(saved.runId, first.runId);
  assert.equal(saved.operation?.error, undefined);
  assert.equal(saved.artifacts.zip.state, "READY");
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
});

it("TC-RM-BE-036 an accepted second start cannot reopen the previous result or start a third run", async (test) => {
  const { device, run, status, service, request } = await fixture(test);
  await run("prepare");
  await run("start");
  const old = await run("stop");
  await run("download");
  const p = device.current(t);
  device.after = () => Object.assign(p, { state: 2, receipt: "accepted" });
  device.fail = "start";
  await run("start");
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.throws(() => service.submit(t, { ...request("start"), overwrite: true }));
  assert.ok(existsSync(service.file(t, old.runId!, "zip").path));
  p.state = 1;
  await Promise.all([service.inspect(t), service.inspect(t)]);
  assert.equal(status().round, 2);
  assert.notEqual(status().runId, old.runId);
  assert.deepEqual(status().allowedActions, ["stop"]);
  assert.deepEqual(device.calls, ["prepare", "start", "stop", "start"]);
});

it("TC-RM-BE-037 a Picasso exception breaks continuity for pending D-Bus calls", async (test) => {
  const { device, run, service, status, options } = await fixture(test);
  await run("prepare");
  const p = device.current(t);
  device.after = () => Object.assign(p, { state: 4, receipt: "accepted" });
  device.fail = "start";
  await run("start");
  await service.inspect(t);
  assert.match(status().error!, /exception/i);
  p.state = 1;
  const restarted = new MappingService(options);
  await restarted.inspect(t);
  assert.deepEqual(restarted.snapshot(t).allowedActions, []);
  assert.equal(restarted.snapshot(t).round, 0);
  assert.deepEqual(device.calls, ["prepare", "start"]);
});

it("TC-RM-BE-040 ignores legacy journals when Picasso is idle and VRS is already active", async (test) => {
  const { device, run, service, options, request } = await fixture(test);
  await run("prepare");
  await run("start");
  const saved = await run("stop");
  await run("download");
  const stale = { ...request("start"), overwrite: true };
  const path = service.file(t, saved.runId!, "zip").path;
  const journal = join(
    options.directory,
    readdirSync(options.directory).find((f) => f.endsWith(".json"))!,
  );
  const legacy = JSON.parse(readFileSync(journal, "utf8"));
  legacy.error = "Robot restarted. Verify service ownership on site.";
  Object.assign(legacy.probe, { boot: randomUUID(), owner: randomUUID(), lastJobId: randomUUID() });
  legacy.baseline.boot = randomUUID();
  for (const op of legacy.operations)
    if (op.job) Object.assign(op.job, { boot: randomUUID(), mode: randomUUID(), previousId: randomUUID() });
  writeFileSync(journal, JSON.stringify(legacy));
  Object.assign(device.current(t), { state: 0, vrs: "active", pid: 222 });
  const restarted = new MappingService(options);
  await restarted.inspect(t);
  const fresh = restarted.snapshot(t);
  assert.equal(fresh.phase, "Idle");
  assert.equal(fresh.services.original, undefined);
  assert.equal(fresh.modeId, undefined);
  assert.equal(fresh.runId, undefined);
  assert.equal(fresh.error, undefined);
  assert.equal(fresh.artifacts.zip.state, "ABSENT");
  assert.equal(fresh.history, true);
  assert.deepEqual(fresh.allowedActions, ["prepare"]);
  assert.throws(() => restarted.submit(t, stale));
  assert.equal(restarted.file(t, saved.runId!, "zip").path, path);
  assert.doesNotMatch(
    readFileSync(journal, "utf8"),
    /"(boot|owner|lastJobId|previousId|mode)"|Robot restarted/,
  );
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
});

it("TC-RM-BE-043 rejects a delayed stop from an earlier round in the same Studio", async (test) => {
  const { device, run, service, request, status } = await fixture(test);
  await run("prepare");
  await run("start");
  const old = request("stop");
  await run("stop");
  await run("start");
  assert.throws(() => service.submit(t, old), /State changed/);
  assert.deepEqual(status().allowedActions, ["stop"]);
  assert.deepEqual(device.calls, ["prepare", "start", "stop", "start"]);
});

it("TC-RM-BE-041 hides a superseded preparation failure in state 2 but keeps the original record", async (test) => {
  const { device, service, status, run, options } = await fixture(test);
  device.current(t).state = 2;
  await service.inspect(t);
  device.before = "prepare";
  const failed = await run("prepare");
  assert.equal(failed.operation?.error, "Not ready");
  await service.inspect(t);
  assert.equal(status().observedState, 2);
  assert.equal(status().operation?.error, undefined);
  assert.equal(status().error, undefined);
  const restarted = new MappingService(options);
  await restarted.inspect(t);
  assert.equal(restarted.snapshot(t).operation?.error, undefined);
  assert.equal(restarted.operation(t, failed.operation!.id).error, "Not ready");
  assert.deepEqual(restarted.snapshot(t).allowedActions, ["prepare"]);
  assert.equal(device.calls.length, 0);
});

it("TC-RM-BE-042 only a refused stop permits a newly confirmed stop after inspection", async (test) => {
  const { device, service, status, run } = await fixture(test);
  await run("prepare");
  await run("start");
  const p = device.current(t);
  device.fail = "stop";
  device.after = () => Object.assign(p, { state: 1, receipt: "unknown" });
  await run("stop");
  for (const receipt of ["unknown", "failed", "accepted"]) {
    p.receipt = receipt;
    await service.inspect(t);
    assert.deepEqual(status().allowedActions, []);
  }
  p.receipt = "declined";
  await service.inspect(t);
  assert.match(status().error!, /refused/);
  assert.deepEqual(status().allowedActions, []);
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["stop"]);
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
  device.fail = undefined;
  device.after = undefined;
  assert.equal((await run("stop")).phase, "Results");
});

it("TC-RM-BE-044 keeps an interrupted save blocked until idle, never replays and never accepts old files", async (test) => {
  const { device, run, service, status } = await fixture(test);
  await run("prepare");
  await run("start");
  device.after = () => Object.assign(device.current(t), { state: 1, receipt: "interrupted" });
  device.fail = "stop";
  await run("stop");
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  Object.assign(device.current(t), { state: 0, vrs: "active", receipt: "running" });
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  device.current(t).receipt = "interrupted";
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(status().artifacts.zip.state, "ABSENT");
  assert.deepEqual(device.calls, ["prepare", "start", "stop"]);
});

it("TC-RM-BE-045 observes untracked collection without claiming a run", async (test) => {
  const { device, service, status } = await fixture(test);
  Object.assign(device.current(t), { state: 1, vrs: "inactive" });
  await service.inspect(t);
  assert.equal(status().observingExternal, true);
  assert.equal(status().ssh, true);
  assert.deepEqual(status().allowedActions, []);
  device.current(t).state = 2;
  await service.inspect(t, true);
  assert.equal(status().observingExternal, false);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(device.calls.length, 0);
});

it("TC-RM-BE-046 handles a lost restore receipt using live services and never repeats a successful start", async (test) => {
  for (const original of ["active", "inactive"]) {
    const { device, run, options } = await fixture(test, original);
    await run("prepare");
    await run("start");
    await run("stop");
    device.fail = "restore";
    device.after = () => {
      device.current(t).receipt = "interrupted";
    };
    await run("restore");
    const recovered = new MappingService(options);
    await recovered.inspect(t);
    const s = recovered.snapshot(t);
    assert.equal(s.phase, "Idle");
    assert.equal(s.restoring, false);
    assert.equal(s.services.vrs, original);
    assert.equal(s.modeId, undefined);
    assert.deepEqual(s.allowedActions, ["prepare", "preview", "download"]);
    assert.deepEqual(device.calls, ["prepare", "start", "stop", "restore"]);
  }
});

it("TC-RM-BE-047 allows explicit restore after an interrupted preparation or unsuccessful exit", async (test) => {
  const { device, run, service, status } = await fixture(test);
  const p = device.current(t);
  device.fail = "prepare";
  device.after = () => Object.assign(p, { receipt: "interrupted", vrs: "inactive" });
  await run("prepare");
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare", "restore"]);
  assert.equal(status().services.original, "active");
  device.fail = "restore";
  await run("restore");
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["restore"]);
  assert.equal(status().restoring, true);
  assert.deepEqual(device.calls, ["prepare", "restore"]);
  device.fail = device.after = undefined;
  assert.equal((await run("restore")).services.vrs, "active");
});

it("TC-RM-BE-048 requires preparation after perception changes and never stops a replacement run", async (test) => {
  const { device, service, run, status, request } = await fixture(test);
  const p = device.current(t);
  await run("prepare");
  p.pid++;
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare", "restore"]);
  await run("prepare");
  await run("start");
  const old = request("stop");
  p.pid++;
  await service.inspect(t);
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.throws(() => service.submit(t, old));
  assert.deepEqual(device.calls, ["prepare", "prepare", "start"]);
  Object.assign(p, { state: 0, vrs: "active" });
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(status().round, 0);
});

it("TC-RM-BE-049 rejects a PID change between the last observation and D-Bus dispatch", async (test) => {
  for (const action of ["start", "stop"] as const) {
    const { device, run } = await fixture(test);
    await run("prepare");
    if (action === "stop") await run("start");
    device.current(t).pid++;
    const result = await run(action);
    assert.ok(result.error);
    assert.ok(!device.calls.includes(action));
  }
});

it("TC-RM-BE-050 a new preparation after exit starts at round one and preserves the earlier download", async (test) => {
  const { service, run, status } = await fixture(test);
  await run("prepare");
  await run("start");
  await run("stop");
  const first = await run("download");
  const path = service.file(t, first.runId!, "zip").path;
  await run("restore");
  assert.ok(status().allowedActions.includes("download"));
  await run("prepare");
  assert.equal(status().round, 0);
  assert.equal(status().runId, undefined);
  assert.equal(status().artifacts.zip.state, "ABSENT");
  assert.equal(status().history, true);
  assert.equal((await run("start")).round, 1);
  assert.equal(service.file(t, first.runId!, "zip").path, path);
});

it("TC-RM-BE-051 discards a pending start after service replacement instead of adopting state 1", async (test) => {
  const { service, device, run, status } = await fixture(test);
  await run("prepare");
  device.fail = "start";
  device.after = () => {
    device.current(t).pid++;
  };
  await run("start");
  await service.inspect(t);
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.equal(status().round, 0);
  assert.equal(status().runId, undefined);
  assert.deepEqual(device.calls, ["prepare", "start"]);
});

it("TC-RM-BE-052 clears an interrupted stop on reboot into state 2 without accepting the old result", async (test) => {
  const { service, device, run, status } = await fixture(test);
  await run("prepare");
  await run("start");
  await run("stop");
  await run("start");
  device.fail = "stop";
  device.after = () => Object.assign(device.current(t), { receipt: "interrupted" });
  await run("stop");
  Object.assign(device.current(t), { state: 2, pid: 333, vrs: "active" });
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(status().history, true);
  assert.equal(status().round, 0);
  assert.equal(status().modeId, undefined);
  assert.equal(status().artifacts.zip.state, "ABSENT");
  assert.deepEqual(device.calls, ["prepare", "start", "stop", "start", "stop"]);
});

it("TC-RM-BE-053 recovers a completed save without a final receipt only with fresh files from this run", async (test) => {
  for (const changed of [true, false]) {
    const { device, run, options } = await fixture(test);
    await run("prepare");
    await run("start");
    await run("stop");
    const old = structuredClone(device.current(t).files);
    const next = await run("start");
    device.fail = "stop";
    device.after = () => {
      device.current(t).receipt = "interrupted";
      if (!changed) device.current(t).files = old;
    };
    await run("stop");
    const restarted = new MappingService(options);
    await restarted.inspect(t);
    const s = restarted.snapshot(t);
    assert.equal(s.runId, next.runId);
    assert.equal(s.round, 2);
    assert.equal(s.phase, changed ? "Results" : "Review");
    assert.equal(s.allowedActions.includes("download"), changed);
    assert.equal(s.recovered, changed);
    assert.ok(!s.allowedActions.includes("stop"));
    assert.deepEqual(device.calls, ["prepare", "start", "stop", "start", "stop"]);
  }
});

it("TC-RM-BE-054 keeps the service baseline until both perception and the exit job are confirmed", async (test) => {
  const { device, run, service, status } = await fixture(test);
  await run("prepare");
  device.fail = "restore";
  const p = device.current(t);
  device.after = () => Object.assign(p, { receipt: "running" });
  await run("restore");
  await service.inspect(t);
  assert.equal(status().waitingForReceipt, true);
  assert.deepEqual(status().allowedActions, []);
  Object.assign(p, { receipt: "interrupted", pid: 0 });
  await service.inspect(t);
  assert.equal(status().services.original, "active");
  assert.equal(status().restoring, true);
  assert.deepEqual(status().allowedActions, []);
  p.pid = 5678;
  await service.inspect(t);
  assert.equal(status().services.original, undefined);
  assert.equal(status().restoring, false);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.deepEqual(device.calls, ["prepare", "restore"]);
});

it("TC-RM-BE-055 only explicit prepare can recover state 4 and retain the original VRS baseline", async (test) => {
  for (const original of ["active", "inactive"]) {
    const { service, device, status, request, run, options } = await fixture(test, original);
    const p = device.current(t);
    p.state = 4;
    await service.inspect(t);
    assert.equal(status().ssh, true);
    assert.deepEqual(status().allowedActions, ["prepare"]);
    assert.match(status().error!, /Prepare mapping/);
    for (const action of ["start", "stop", "restore", "preview", "download"] as const)
      assert.throws(() => service.submit(t, request(action)));
    assert.equal(device.calls.length, 0);
    const first = await run("prepare");
    assert.equal(first.observedState, 0);
    assert.equal(first.error, undefined);
    device.after = () => Object.assign(p, { state: 4, receipt: "declined" });
    device.fail = "start";
    const failed = await run("start");
    assert.equal(failed.phase, "Review");
    assert.deepEqual(failed.allowedActions, ["prepare"]);
    device.fail = device.after = undefined;
    const restarted = new MappingService(options);
    assert.deepEqual(restarted.snapshot(t).allowedActions, []);
    await restarted.inspect(t);
    assert.deepEqual(restarted.snapshot(t).allowedActions, ["prepare"]);
    restarted.close();
    const ready = await run("prepare");
    assert.equal(ready.phase, "Ready");
    assert.equal(ready.error, undefined);
    assert.equal(ready.services.original, original);
    assert.equal(ready.modeId, first.modeId);
    assert.equal(ready.round, 0);
    assert.equal((await run("start")).round, 1);
    assert.equal((await run("stop")).phase, "Results");
    assert.equal((await run("restore")).services.vrs, original);
    assert.deepEqual(device.calls, ["prepare", "start", "prepare", "start", "stop", "restore"]);
  }
});

it("TC-RM-BE-056 stale state 4 never overrides connection, service or active mapping checks", async (test) => {
  const { service, device, status, request, run } = await fixture(test);
  const p = device.current(t);
  p.state = 4;
  await service.inspect(t);
  const inspect = device.inspect.bind(device);
  device.inspect = async () => {
    throw new Error("unreachable");
  };
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  assert.equal(status().ssh, false);
  device.inspect = inspect;
  p.vrs = "deactivating";
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, []);
  p.vrs = "active";
  await service.inspect(t);
  assert.deepEqual(status().allowedActions, ["prepare"]);
  p.state = 1;
  assert.match((await run("prepare")).error!, /changed/);
  await service.inspect(t);
  assert.throws(() => service.submit(t, request("prepare")));
  assert.deepEqual(device.calls, []);
});

it("TC-RM-BE-057 a failed prepare remaining in exception can be retried without losing VRS restoration", async (test) => {
  const { service, device, status, run } = await fixture(test);
  const p = device.current(t);
  p.state = 4;
  await service.inspect(t);
  device.after = () => Object.assign(p, { state: 4, receipt: "failed" });
  device.fail = "prepare";
  await run("prepare");
  assert.deepEqual(status().allowedActions, ["prepare"]);
  assert.equal(status().services.original, "active");
  assert.equal(status().services.vrs, "inactive");
  device.fail = device.after = undefined;
  device.after = () => {
    p.state = 2;
  };
  assert.equal((await run("prepare")).phase, "Review");
  await service.inspect(t);
  assert.ok(!status().allowedActions.includes("start"));
  device.after = undefined;
  assert.equal((await run("prepare")).phase, "Ready");
  assert.equal((await run("restore")).services.vrs, "active");
});

it(
  "TC-RM-BE-058 runs the bundled preparation against simulated systemd 237 and gRPC devices",
  { skip: process.platform !== "linux" },
  (test) => {
    const home = mkdtempSync(join(tmpdir(), "mapping-prepare-"));
    test.after(() => rmSync(home, { recursive: true, force: true }));
    const root = join(home, ".robotops-mapping");
    const dir = join(root, packageHash);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "prepare_mapping.sh"),
      toolsBundle().find((f) => f.name === "prepare_mapping.sh")!.bytes,
    );
    writeFileSync(join(dir, "BaseService.proto"), "");
    const fake = (name: string, body: string) =>
      writeFileSync(join(home, name), '#!/bin/bash\nset -eu\ncd "$FIXTURE"\n' + body + "\n", { mode: 0o700 });
    fake("busctl", 'echo "i $(cat state)"');
    fake(
      "systemctl",
      `
    if [[ "$3" == ActiveState ]]; then cat vrs
    elif [[ "$*" == *perception* ]]; then echo 100
    elif [[ -f "$5.restart" && $SIM != stale ]]; then echo 42
    else echo 41; fi`,
    );
    fake(
      "fixture-sudo",
      `
    read -r auth
    shift 4
    echo "$*" >> calls
    case "$*" in
      "systemctl stop cosmos-vrs.service")
          echo inactive > vrs
          if [[ $SIM == switched ]]; then echo 1 > state; fi ;;
      "-l systemctl --no-block restart "*)
          [[ $SIM != denied ]] ;;
      "systemctl --no-block restart "*)
          [[ $(cat vrs) == inactive && $SIM != restart && $# == 4 ]]
          touch "$4.restart"
          case "$4" in
            cosmos.picasso.service) echo 0 > state; touch init-10064 ;;
            cosmos.pivot.service) touch pivot-done init-10061 ;;
            cosmos.davinci.service) touch session-done init-10062 ;;
            *) exit 10 ;;
          esac ;;
      awk*) true ;;
      *) exit 11 ;;
    esac`,
    );
    fake(
      "sleep",
      "if [[ $SIM == stale ]]; then echo tick >> ticks; if [[ $(wc -l < ticks) -gt 2 ]]; then exit 59; fi; fi",
    );
    fake(
      ".robotops-mapping/" + packageHash + "/grpcurl_arm",
      `
    echo "$*" >> calls
    port=$(echo "$*" | grep -oE '100[0-9]{2}')
    case "$*" in
      *GetDeviceState)
        if [[ -f "init-$port" ]]; then echo '{"status":"INITIALIZED"}'
        else echo '{"status":"ACTIVE"}'; fi ;;
      *InitDeviceRequest) mv "init-$port" "initialized-$port" ;;
      *GetComputingStage)
        if [[ $SIM == saving ]]; then echo '{"state":3}'; else echo '{"state":0}'; fi ;;
      *GetActiveSessions)
        [[ $SIM != rpc ]] || exit 3
        if [[ $SIM == bad ]]; then echo '{"errorCode":0,"hasActiveSessions":true,"sessionIds":[13,14]}'
        elif [[ $SIM == error ]]; then echo '{"errorCode":5,"hasActiveSessions":false,"sessionIds":[]}'
        elif [[ $SIM == replacement && -f pivot-done || $SIM == replacedAfter && -f session-request ]]; then
            echo '{"errorCode":0,"hasActiveSessions":true,"sessionIds":[238]}'
        elif [[ -f session-done || $SIM == idle || $SIM == stale || $SIM == restart || $SIM == denied ]]; then
            echo '{"errorCode": 0, "hasActiveSessions": false, "sessionIds": []}'
        else
            echo '{"errorCode": 0, "hasActiveSessions": true, "sessionIds": [63864]}'
            if [[ -f session-request && $SIM != davinci ]]; then touch session-done; fi
        fi ;;
      *IsWorking)
        if [[ -f pivot-done || $SIM == idle || $SIM == stale || $SIM == restart || $SIM == denied ]]; then
            echo '{"errorCode":0,"isWorking":false}'
        else
            echo '{"errorCode":0,"isWorking":true}'
            if [[ -f pivot-request && $SIM != pivot ]]; then touch pivot-done; fi
        fi ;;
      *PivotDevice/Terminate)
        [[ $(cat vrs) == inactive ]]
        if [[ $SIM == rejected ]]; then echo '{"response":2}'; exit; fi
        if [[ $SIM == lost ]]; then echo '{"response":1}'; exit 3; fi
        touch pivot-request
        echo '{"response":1}' ;;
      *StopSession)
        [[ -f pivot-done && "$*" == *63864* ]]
        if [[ $SIM == stopRejected ]]; then echo '{"response":2}'; exit; fi
        if [[ $SIM == resumed ]]; then echo active > vrs; fi
        touch session-request
        echo '{"response":1}' ;;
      *PicassoDevice/Terminate)
        [[ -f session-done && "$*" == *63864* && $SIM != cleanup ]]
        echo '{"response":1}' ;;
      *) exit 9 ;;
    esac`,
    );
    const job: Job = {
      action: "prepare",
      id: randomUUID(),
      pid: 100,
      state: 4,
      vrs: "active",
      restore: false,
    };
    assert.throws(() => jobScript({ ...job, state: 1 }, "true"));
    for (const action of ["start", "stop", "restore"] as const)
      assert.throws(() => jobScript({ ...job, action, vrs: "inactive" }, "true"));
    for (const [sim, state, code, restart] of [
      ["normal", 0, 0],
      ["disconnected", 0, 0],
      ["idle", 2, 0],
      ["normal", 3, 0],
      ["normal", 4, 0, "picasso"],
      ["pivot", 2, 0, "pivot"],
      ["davinci", 3, 0, "davinci"],
      ["rpc", 0, 60],
      ["bad", 0, 60],
      ["error", 0, 60],
      ["replacement", 4, 60],
      ["replacedAfter", 0, 60],
      ["rejected", 0, 62],
      ["lost", 0, 62],
      ["stopRejected", 0, 63],
      ["cleanup", 0, 64],
      ["denied", 4, 58],
      ["restart", 4, 59, "picasso"],
      ["stale", 4, 59, "picasso"],
      ["changed", 4, 56],
      ["switched", 0, 56],
      ["resumed", 0, 56],
      ["saving", 0, 61],
    ] as const) {
      const j = { ...job, state, id: randomUUID() };
      const cwd = mkdtempSync(join(home, "case-"));
      const calls = join(cwd, "calls");
      writeFileSync(join(cwd, "state"), sim === "changed" ? "1" : String(state));
      writeFileSync(join(cwd, "vrs"), "active");
      const script = jobScript(j, "true").replace("/usr/bin/sudo", "fixture-sudo");
      const command = sessionCommand(
        sim === "disconnected" ? script.replace("exec 7>&1", "exec 7> >(exit 0)") : script,
      );
      assert.ok(!command.includes("/usr/bin/sudo"));
      const result = spawnSync("/bin/bash", ["-c", command], {
        cwd: home,
        env: { HOME: home, PATH: home + ":/bin:/usr/bin", SIM: sim, FIXTURE: cwd },
        input: "local\n",
        timeout: 5000,
      });
      const trace = existsSync(calls) ? readFileSync(calls, "utf8") : "";
      assert.equal(result.status, code, sim + " " + result.stderr.toString() + trace);
      assert.doesNotMatch(trace, /dbus-send|systemctl start |StartSession|PivotDevice\/Start/);
      const restarts = trace.match(/^systemctl --no-block restart .+$/gm) ?? [];
      assert.deepEqual(
        restarts,
        restart ? ["systemctl --no-block restart cosmos." + restart + ".service"] : [],
        sim,
      );
      if (!restart && sim !== "denied") assert.doesNotMatch(trace, /--no-block restart/);
      if (sim === "saving" || sim === "changed") assert.doesNotMatch(trace, /systemctl stop/);
      if (["saving", "changed", "switched", "idle", "rpc", "bad", "error"].includes(sim))
        assert.doesNotMatch(trace, /\/Terminate|\/StopSession/);
      if (["replacement", "rejected", "lost"].includes(sim)) assert.doesNotMatch(trace, /\/StopSession/);
      if (["replacement", "replacedAfter", "resumed", "stopRejected"].includes(sim))
        assert.doesNotMatch(trace, /PicassoDevice\/Terminate/);
      if (!code && sim !== "idle") {
        assert.match(
          trace,
          /systemctl stop cosmos-vrs.service[\s\S]*PivotDevice\/Terminate[\s\S]*StopSession[\s\S]*PicassoDevice\/Terminate/,
        );
        if (sim === "disconnected") assert.doesNotMatch(result.stdout.toString(), /STEP/);
        else
          assert.match(result.stdout.toString(), /STEP release_pivot\n(?:STEP pivot\n)?STEP release_davinci/);
      }
      for (const rpc of ["PivotDevice/Terminate", "StopSession", "PicassoDevice/Terminate"])
        assert.ok(trace.split(rpc).length <= 2, sim);
      const init = trace
        .split("\n")
        .filter((line) => line.includes("InitDeviceRequest"))
        .map((line) => line.match(/100\d{2}/)?.[0]);
      assert.deepEqual(
        init,
        !code && restart ? [{ picasso: "10064", pivot: "10061", davinci: "10062" }[restart]] : [],
      );
      assert.equal(
        readFileSync(join(root, j.id + ".result"), "utf8").trim(),
        sim === "changed" ? "rejected" : code ? "failed" : "ok",
      );
    }
  },
);

it("TC-RM-BE-059 preserves finished and cancelled states across lost preparation replies", async (test) => {
  for (const state of [2, 3]) {
    const { device, service, run, status, options } = await fixture(test);
    device.current(t).state = state;
    await service.inspect(t);
    device.fail = "prepare";
    await run("prepare");
    assert.ok(!status().allowedActions.includes("start"));
    const recovered = new MappingService(options);
    test.after(() => recovered.close());
    await recovered.inspect(t);
    assert.equal(recovered.snapshot(t).phase, "Ready");
    assert.equal(recovered.snapshot(t).observedState, state);
    assert.deepEqual(recovered.snapshot(t).allowedActions, ["start", "restore"]);
    assert.deepEqual(device.calls, ["prepare"]);
  }
});

it("TC-RM-BE-060 rejects an unexpected state reset after a successful preparation receipt", async (test) => {
  const { device, service, run, status } = await fixture(test);
  device.current(t).state = 2;
  await service.inspect(t);
  device.after = () => {
    device.current(t).state = 0;
  };
  assert.equal((await run("prepare")).phase, "Review");
  assert.ok(!status().allowedActions.includes("start"));
});
