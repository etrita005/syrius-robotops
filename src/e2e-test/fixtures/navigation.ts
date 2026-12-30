import { deflateSync } from "node:zlib";
import type { Page, WebSocketRoute } from "@playwright/test";
import {
  addRobotViaAPI,
  clickSidebarTab,
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  expect,
  openSolutionInWorkspace,
  test as base,
} from "./test-fixture.js";

const solution = "Navigation E2E";
const anchor = { x: 1.25, y: -2.5 };
const grid = {
  origin: [-10, -5],
  resolution: 0.05,
  width: 800,
  height: 600,
  sequence_number: 7,
  data: Array.from(deflateSync(Buffer.alloc(800 * 600))),
};
const frames: Record<string, unknown> = {
  nav_global_map: grid,
  nav_marker_pose: { poses: [{ ...anchor, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }] },
};

type DeviceCall = {
  action?: { kind: string; direction?: string; referenceRoute?: string };
  route?: string;
  pose?: { x: number; y: number };
  payload?: string;
  type: string;
  at: number;
  offset?: number;
  behaviorId?: string;
  target?: { name: string };
};
type Socket = { route: WebSocketRoute; commands: { op: string; topic: string }[]; pose: boolean };
type Scenario = "hold" | "delayed-stop" | "lost-stop" | "partial-refresh" | "unverified" | "overlap";

async function json(url: string, body?: object) {
  const response = await fetch(
    url,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const text = await response.text();
  if (!response.ok) throw new Error(`${url}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

class Navigation {
  readonly sockets: Socket[] = [];
  readonly requests: string[] = [];
  readonly tasks: object[] = [];
  readonly snapshots: { state: string; revision: number; taskId: string; target?: { name: string } }[] = [];
  readonly robots: string[] = [];
  readonly used = new Set<string>();
  private tunnelPort?: number;
  robot = "";
  sketchId?: string;

  publishPose(socket = this.socket) {
    if (!socket?.pose || this.page.isClosed()) return;
    const msg = { ...anchor, theta: 0, timestamp: Date.now(), sketch_id: this.sketchId };
    socket.route.send(JSON.stringify({ op: "publish", topic: "slam_pose", msg }));
  }

  constructor(
    readonly page: Page,
    readonly root: string,
  ) {}

  get endpoint() {
    return `${this.root}/robots/${this.robot}/navigation`;
  }
  get socket() {
    return this.sockets.at(-1)!;
  }
  id = (key: string) => this.page.getByTestId(`navigation-${key}`);
  rv = (key: string) => this.page.getByTestId(`robot-visualization-${key}`);
  row = (name: string) => this.id(`point-M2:${name}`).getByRole("button");
  check = (name: string) => this.page.getByRole("checkbox", { name: `Select ${name}`, exact: true });
  label = (name: string) => this.id(`map-name-M2:${name}`);
  tool = (name: string) =>
    this.page.getByRole("toolbar", { name: "Map tools" }).getByRole("button", { name, exact: true });
  count = (path: string) => this.requests.filter((p) => p.endsWith(`/navigation/${path}`)).length;
  simulate = (action: string, body = {}) => json(`${this.endpoint}/simulator/${action}`, body);
  status = () => json(`${this.endpoint}/status`);
  calls = (): Promise<DeviceCall[]> => json(`${this.endpoint}/simulator/calls`);
  async targets() {
    return (await this.calls()).filter((c) => c.type === "send").map((c) => c.target!.name);
  }

  async install() {
    // Intercept even unknown hosts, dynamic tunnels, Vite HMR and sockets after reload.
    await this.page.context().routeWebSocket(/.*/, (route) => {
      if (new URL(route.url()).port === new URL(this.page.url()).port) return;
      const socket: Socket = { route, commands: [], pose: false };
      this.sockets.push(socket);
      route.onClose(() => {
        socket.pose = false;
      });
      route.onMessage((data) => {
        const command = JSON.parse(String(data));
        socket.commands.push(command);
        const { op, topic } = command;
        if (topic === "slam_pose") {
          socket.pose = op === "subscribe";
          if (socket.pose) this.publishPose(socket);
        } else if (op === "subscribe" && frames[topic]) {
          route.send(JSON.stringify({ op: "publish", topic, msg: frames[topic] }));
        }
      });
    });
    this.page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.includes("/navigation/")) this.requests.push(`${req.method()} ${path}`);
      if (path.endsWith("/navigation/tasks") && req.method() === "POST") {
        const { mode, pointIds, rounds, expectedTaskId } = req.postDataJSON();
        this.tasks.push({ mode, pointIds, rounds, expectedTaskId });
      }
    });
    await this.page.exposeFunction("recordNavigation", (event: Navigation["snapshots"][number]) =>
      this.snapshots.push(event),
    );
    await this.page.addInitScript(() => {
      const streams = new Set<EventSource>();
      let instanceId: string | undefined;
      window.EventSource = class extends EventSource {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          streams.add(this);
          this.addEventListener("ping", (event) => {
            if ((window as any).dropNavigationPings) event.stopImmediatePropagation();
          });
          this.addEventListener("connected", (event) => {
            instanceId = JSON.parse((event as MessageEvent).data).instanceId;
          });
          this.addEventListener("navigation.status", (e) => {
            const message = JSON.parse((e as MessageEvent).data);
            const { state, revision, taskId, round, index, target } = message.payload ?? message;
            (window as any).recordNavigation({ state, revision, taskId, round, index, target });
          });
        }
        close() {
          streams.delete(this);
          super.close();
        }
      };
      (window as any).lateStatus = (data: string) => {
        for (const stream of streams) stream.dispatchEvent(new MessageEvent("navigation.status", { data }));
        return streams.size;
      };
      (window as any).reconnectNavigation = (nextInstanceId?: string) => {
        if (!instanceId) throw new Error("Backend SSE connection has not announced its instance");
        const data = JSON.stringify({ instanceId: nextInstanceId ?? instanceId });
        for (const stream of streams) {
          stream.dispatchEvent(new Event("error"));
          stream.dispatchEvent(new Event("open"));
          stream.dispatchEvent(new MessageEvent("connected", { data }));
        }
      };
    });
    await this.page.goto("/", { waitUntil: "domcontentloaded" });
    await this.page.waitForSelector("header");
  }

  async setTunnelPort(port: number) {
    const update = await fetch(`${this.root}/robots/${this.robots[1]}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port }),
    });
    expect(update.ok).toBe(true);
    this.tunnelPort = port;
  }

  async open(scenario: Scenario = "hold", tunnel = false) {
    this.robot = this.robots[Number(tunnel)];
    await this.simulate("reset", { scenario, random: 0.37 });
    this.used.add(this.endpoint);
    await openSolutionInWorkspace(this.page, solution);
    await clickSidebarTab(this.page, "Robots");
    if (tunnel) await this.page.getByLabel("List view").click();
    const session = this.page.waitForResponse(
      (r) => r.url().endsWith("/visualization/session") && r.request().method() === "POST",
    );
    await this.rv(`button-${this.robot}`).click();
    const payload = await (await session).json();
    expect(payload.transport).toBe(tunnel ? "SSH_TUNNEL" : "DIRECT");
    if (tunnel) expect(payload.robot.sshPort).toBe(this.tunnelPort);
    else expect(payload.sessionId).toBeNull();
    await this.connected();
    expect(this.socket.route.url().replace(/\/$/, "")).toBe(payload.webSocketUrl);
    return payload;
  }

  async connected() {
    await expect(this.rv("status").getByText("CONNECTED", { exact: true })).toBeVisible();
    await expect(this.page.locator(".map-frame-badge")).toContainText(/800.*600/);
    await expect(this.page.locator(".main-view canvas")).toBeVisible();
  }

  async on(scenario: Scenario = "hold", tunnel = false) {
    await this.open(scenario, tunnel);
    await this.id("toggle").click();
    await expect(this.row(scenario === "partial-refresh" ? "P1" : "A")).toBeVisible();
  }

  async run(name = "A") {
    await this.row(name).click();
    await this.id("start").click();
    await expect(this.id("status")).toContainText(/Running/i);
    await expect.poll(() => this.targets()).toEqual([name]);
  }

  async noMotion() {
    expect(this.count("tasks")).toBe(0);
    expect((await this.calls()).filter((c) => ["plan", "send", "cancel"].includes(c.type))).toEqual([]);
  }
}

export const test = base.extend<{ nav: Navigation }>({
  nav: async ({ page, apiURL }, use, info) => {
    expect(["localhost", "127.0.0.1"]).toContain(new URL(apiURL).hostname);
    const { id } = await createSolutionViaAPI(apiURL, solution);
    const nav = new Navigation(page, `${apiURL}/api/solutions/${id}`);
    const timer = setInterval(() => nav.publishPose(), 1000);
    try {
      for (const n of [1, 2]) {
        const robot = await addRobotViaAPI(apiURL, id, `192.0.2.3${n}`, `R${n}`);
        nav.robots.push(robot.id);
      }
      await nav.setTunnelPort(10053);
      await nav.install();
      await use(nav);
    } finally {
      clearInterval(timer);
      try {
        if (!page.isClosed()) await page.close();
        const commands = nav.sockets.map((s) => s.commands);
        for (const url of nav.used) {
          const calls = await json(`${url}/simulator/calls`);
          await info.attach("navigation-evidence", {
            contentType: "application/json",
            body: JSON.stringify({
              url,
              commands,
              requests: nav.requests,
              tasks: nav.tasks,
              statuses: nav.snapshots,
              calls,
            }),
          });
          await json(`${url}/simulator/reset`, { scenario: "default" });
        }
        for (const command of commands.flat()) expect(command.op).toMatch(/^(subscribe|unsubscribe)$/);
      } finally {
        await deleteSolutionViaAPI(apiURL, id);
      }
    }
  },
});
