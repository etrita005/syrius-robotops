import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import {
  addRobotViaAPI,
  clickSidebarTab,
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  expect,
  openSolutionInWorkspace,
  test,
} from "../fixtures/test-fixture.js";
import { captureVisualizationSockets, type MockConnection } from "../fixtures/visualization-sockets.js";

const tunneled = "192.0.2.62";
let host: string;
const topics = [
  "slam_v2_global_map",
  "slam_v2_local_map",
  "slam_pose",
  "nav_laser_point_cloud",
  "slam_mapping_marker_pose",
];
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
async function confirm(page: Page, name: string, action = name) {
  await expect(button(page, name)).toBeEnabled();
  await button(page, name).click();
  await dialog(page).getByRole("button", { name: action, exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
}
async function begin(page: Page) {
  await confirm(page, "Prepare mapping");
  await confirm(page, "Start mapping");
  await expect(button(page, "End mapping")).toBeEnabled();
}
async function nextStream(sockets: MockConnection[], previous: MockConnection) {
  await expect.poll(() => previous.closed).toBe(true);
  await expect.poll(() => sockets.find((s) => !s.closed)?.commands.length).toBe(5);
  return sockets.find((s) => !s.closed)!;
}
async function inject(page: Page, socket: MockConnection) {
  const send = (topic: string, msg: unknown) =>
    socket.route.send(JSON.stringify({ op: "publish", topic, msg }));
  for (const [i, w, h] of [
    [0, 100, 60],
    [1, 200, 200],
  ]) {
    const data = await page.evaluate(
      ([w, h]) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, w, h);
        if (w === 200) {
          ctx.fillStyle = "rgb(150,150,150)";
          ctx.fillRect(30, 30, 40, 40);
        }
        ctx.fillStyle = "black";
        ctx.fillRect(5, 6, 2, h - 12);
        ctx.fillRect(5, h - 8, w - 12, 2);
        return c.toDataURL().split(",")[1];
      },
      [w, h],
    );
    send(topics[i], {
      session_id: 0,
      path: [],
      map_preview: {
        id: 1,
        width: w,
        height: h,
        resolution: i ? 0.02 : 0.1,
        origin: i ? [-1, -1] : [-4, -2],
        format: "PNG",
        data: [...Buffer.from(data, "base64")],
      },
    });
  }
  send(topics[2], { timestamp: 10, x: 2, y: 3, theta: Math.PI / 2 });
  send(topics[3], {
    timestamp: 10.018,
    pose: { x: 1, y: 1, theta: 2 },
    points: [{ x: 1, y: 0, is_valid: true }],
  });
  send(topics[4], { poses: [] });
  send(topics[4], { poses: [{ x: 1, y: 2, z: 0.8, qx: 0, qy: 0, qz: 1, qw: 1 }] });
}

test.describe("Robot mapping", () => {
  let solutionId: string, name: string, id: string, tunnelId: string;
  test.beforeEach(async ({ apiURL }, info) => {
    const index = Number(info.title.match(/RM-(\d+)/)?.[1]);
    host = `192.0.2.${index === 1 ? 61 : 62 + index}`;
    name = "Map-" + randomUUID().slice(0, 8);
    solutionId = (await createSolutionViaAPI(apiURL, name)).id;
    id = (await addRobotViaAPI(apiURL, solutionId, host, "Mapping A")).id;
    tunnelId = (await addRobotViaAPI(apiURL, solutionId, tunneled, "Mapping B")).id;
    const r = await fetch(`${apiURL}/api/solutions/${solutionId}/robots/${tunnelId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port: 10053 }),
    });
    expect(r.ok).toBe(true);
  });
  test.afterEach(async ({ apiURL }) => {
    if (solutionId) await deleteSolutionViaAPI(apiURL, solutionId);
  });
  async function open(page: Page, list = false) {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const sockets = await captureVisualizationSockets(page, [host, tunneled]);
    await openSolutionInWorkspace(page, name);
    await clickSidebarTab(page, "Robots");
    if (list) await page.getByLabel("List view").click();
    const robot = list ? tunnelId : id;
    const entry = page.getByTestId("robot-mapping-button-" + robot);
    await expect(entry).toHaveAccessibleName("Open robot mapping");
    const adjacent = await entry.evaluate((mapping, robotId) => {
      const visualization = document.querySelector(`[data-testid="robot-visualization-button-${robotId}"]`);
      if (!visualization) return false;
      let mappingControl = mapping;
      while (mappingControl.parentElement && !mappingControl.parentElement.contains(visualization))
        mappingControl = mappingControl.parentElement;
      return (
        !!mappingControl.previousElementSibling?.contains(visualization) &&
        mapping.getBoundingClientRect().x > visualization.getBoundingClientRect().x
      );
    }, robot);
    expect(adjacent).toBe(true);
    const session = page.waitForResponse((r) => r.url().endsWith("/mapping/session"));
    await entry.click();
    const payload = await (await session).json();
    expect(payload.transport).toBe(list ? "SSH_TUNNEL" : "DIRECT");
    await expect(page.getByTestId("robot-mapping-page")).toBeVisible();
    await expect.poll(() => sockets.find((s) => !s.closed)?.commands.length).toBe(5);
    const socket = sockets.find((s) => !s.closed)!;
    expect(socket.url).toBe(payload.webSocketUrl);
    expect(socket.commands.map((c) => c.topic).sort()).toEqual([...topics].sort());
    expect(socket.commands.every((c) => c.op === "subscribe")).toBe(true);
    return { socket, sockets };
  }

  test("TC-E2E-RM-001: grid opens a read-only direct monitor", async ({ appPage: p }) => {
    const writes: string[] = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/mapping/operations")) writes.push(r.url());
    });
    const { socket } = await open(p);
    expect(socket.url).toBe(`ws://${host}:10081`);
    const back = p.getByTestId("robot-mapping-back");
    await expect(back).toHaveText("Back to Robots");
    await expect(back).toHaveClass(/cds--btn--ghost/);
    await expect(back).toHaveClass(/cds--btn--sm/);
    await expect(back.locator("svg")).toHaveCount(1);
    expect(await back.evaluate((el) => el.getBoundingClientRect().right > window.innerWidth - 40)).toBe(true);
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(button(p, "Start mapping")).toBeDisabled();
    await button(p, "Back to Robots").click();
    await expect.poll(() => socket.closed).toBe(true);
    expect(writes).toEqual([]);
  });

  test("TC-E2E-RM-002: list, SSH tunnel, overlay, measurement, save and download", async ({ appPage: p }) => {
    const { socket: initial, sockets } = await open(p, true);
    expect(initial.url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+$/);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await p.route(
      "**/mapping/operations",
      async (route) => {
        await hold;
        await route.continue();
      },
      { times: 1 },
    );
    await button(p, "Prepare mapping").click();
    await expect(dialog(p)).toContainText("release old localization sessions over gRPC");
    await expect(dialog(p)).toContainText("Services restart only if recovery is needed");
    await expect(dialog(p)).not.toContainText("Picasso will restart");
    await dialog(p).getByRole("button", { name: "Prepare mapping" }).click();
    await button(p, "Hide progress").click();
    await p.getByRole("button", { name: /View progress/ }).click();
    await expect(button(p, "Hide progress")).toBeVisible();
    release();
    await expect(dialog(p)).toHaveCount(0);
    await confirm(p, "Start mapping");
    await expect(button(p, "End mapping")).toBeEnabled();
    const socket = await nextStream(sockets, initial);
    await inject(p, socket);
    await expect(p.getByText(/Laser \/ pose 18 ms/)).toBeVisible();
    await expect(p.getByText(/^LIVE/)).toBeVisible();
    await expect(p.getByText(/Marker poses/)).toContainText("1 ·");
    const canvas = p.getByLabel("Mapping canvas");
    await expect(p.getByText("Global map", { exact: false })).toContainText(/\d+\.\d s/);
    await expect(p.getByText("Local map", { exact: false })).toContainText(/\d+\.\d s/);
    await button(p, "Fit").click();
    const scale = await canvas.evaluate((element) => {
      const c = element as HTMLCanvasElement;
      return 0.87 * Math.min(c.clientWidth / 10, c.clientHeight / 6);
    });
    const pixels = await canvas.evaluate((element, scale) => {
      const c = element as HTMLCanvasElement;
      const ctx = c.getContext("2d")!;
      const sample = (x: number, y: number) =>
        Array.from(
          ctx
            .getImageData(
              Math.floor((c.clientWidth / 2 + (x - 1) * scale) * devicePixelRatio),
              Math.floor((c.clientHeight / 2 - (y - 1) * scale) * devicePixelRatio),
              1,
              1,
            )
            .data.slice(0, 3),
        );
      return {
        bottom: sample(-2, -1.3),
        top: sample(-2, 3.3),
        known: sample(0, 0),
        unknown: sample(0, 2),
        pose: sample(2, 3),
        cloud: sample(2, 4),
        markerX: sample(1, 2.15),
      };
    }, scale);
    expect(pixels.bottom).toEqual([0, 0, 0]);
    expect(pixels.top).toEqual([255, 255, 255]);
    expect(pixels.unknown).toEqual([255, 255, 255]);
    expect(pixels.known[0]).toBeLessThan(pixels.known[1]);
    expect(pixels.pose).toEqual([15, 98, 254]);
    expect(pixels.cloud).toEqual([250, 77, 86]);
    expect(pixels.markerX).toEqual([218, 30, 40]);
    await button(p, "Measure").click();
    await canvas.click({ position: { x: 166, y: 176 } });
    await canvas.click({ position: { x: 326, y: 296 } });
    const length = `${(200 / scale).toFixed(2)} m · ΔX ${(160 / scale).toFixed(2)} m · ΔY ${(-120 / scale).toFixed(2)} m`;
    await expect(p.getByText(length)).toBeVisible();
    await button(p, "Rotate clockwise").click();
    await button(p, "Zoom in").click();
    await expect(p.getByText(length)).toBeVisible();
    await button(p, "Fit").click();
    await test.info().attach("Mapping overlay", { body: await p.screenshot(), contentType: "image/png" });
    await button(p, "Clear").click();
    await canvas.press("Enter");
    await canvas.press("Shift+ArrowRight");
    await canvas.press("Enter");
    await expect(p.getByText(/m · ΔX/)).toBeVisible();
    await canvas.press("Escape");
    await expect(button(p, "Measure")).toHaveAttribute("aria-pressed", "false");
    await confirm(p, "End mapping");
    await button(p, "Preview PNG").click();
    await expect(p.getByRole("img", { name: "Saved map preview" })).toBeVisible();
    await expect(p.getByText(/480 × 320/)).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(dialog(p)).toHaveCount(0);
    const download = p.waitForEvent("download", { timeout: 10000 });
    await button(p, "Download map").click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/-sketch\.zip$/);
    expect((await readFile(await file.path()!)).subarray(0, 4)).toEqual(Buffer.from([80, 75, 3, 4]));
    expect(socket.commands.every((c) => c.op === "subscribe" || c.op === "unsubscribe")).toBe(true);
    await confirm(p, "Exit & restore services");
    await expect(p.getByText("VRS active")).toBeVisible();
  });

  test("TC-E2E-RM-003: protect previous results and resume the second run", async ({ appPage: p }) => {
    const { socket: initial, sockets } = await open(p);
    await begin(p);
    const socket = await nextStream(sockets, initial);
    await inject(p, socket);
    await expect(p.getByText(/^LIVE/)).toBeVisible();
    await confirm(p, "End mapping");
    await button(p, "Start mapping").click();
    await dialog(p).getByText("Cancel").click();
    await expect(button(p, "Download map")).toBeEnabled();
    await confirm(p, "Start mapping", "Accept & start");
    await expect(p.getByText("Waiting for a new map")).toBeVisible();
    await expect(p.getByText(/Run 02/)).toBeVisible();
    const next = await nextStream(sockets, socket);
    next.route.send(
      JSON.stringify({
        op: "publish",
        topic: topics[4],
        msg: { poses: [{ x: 1, y: 2, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }] },
      }),
    );
    await expect(p.getByText(/Marker poses/)).toContainText("Waiting");
    await expect(p.getByText("No paired cloud")).toBeVisible();
    await inject(p, next);
    await expect(p.getByText(/^LIVE/)).toBeVisible();
    await expect(p.getByText(/Laser \/ pose 18 ms/)).toBeVisible();
    const api = `/api/solutions/${solutionId}/robots/${id}`;
    const mode = await (await p.request.get(api + "/mapping/status")).json();
    expect(mode.mock).toBe(true);
    expect((await p.request.post(api + "/power", { data: { action: "reboot" } })).status()).toBe(409);
    expect((await p.request.put(api, { data: { port: 10053 } })).status()).toBe(409);
    await button(p, "Back to Robots").click();
    await dialog(p).getByRole("button", { name: "Cancel" }).click();
    await expect(button(p, "End mapping")).toBeEnabled();
    await expect(p.getByText("VRS stopped")).toBeVisible();
    await confirm(p, "Back to Robots", "Leave page");
    await p.getByTestId("robot-mapping-button-" + id).click();
    await expect(button(p, "End mapping")).toBeEnabled();
    await expect(p.getByText("VRS stopped")).toBeVisible();
    await confirm(p, "End mapping");
    await confirm(p, "Exit & restore services");
    await expect(p.getByText("VRS active")).toBeVisible();
    await expect(button(p, "Download map")).toBeEnabled();
    await confirm(p, "Prepare mapping");
    await expect(button(p, "Start mapping")).toBeEnabled();
    await expect(p.getByText("Run 02")).toHaveCount(0);
    await expect(button(p, "Download map")).toBeDisabled();
    await expect(p.getByText(/Previous files detected/)).toBeVisible();
    await confirm(p, "Start mapping", "Accept & start");
    await expect(p.getByText("Run 01")).toBeVisible();
    await confirm(p, "End mapping");
    await confirm(p, "Exit & restore services");
    await expect(button(p, "Prepare mapping")).toBeEnabled();
  });

  test("TC-E2E-RM-004: prepare error, disconnected monitor and lost stop response", async ({
    appPage: p,
  }) => {
    let uncertain = false;
    let saving = true;
    let failed = false,
      stops = 0;
    await p.route("**/mapping/status", async (route) => {
      const response = await route.fetch();
      const snapshot = await response.json();
      if (uncertain && snapshot.operation?.action === "stop" && snapshot.operation.finished) {
        snapshot.phase = "Review";
        snapshot.allowedActions = [];
        snapshot.waitingForReceipt = saving;
        snapshot.error = "Save unconfirmed";
      }
      await route.fulfill({ response, json: snapshot });
    });
    await p.route("**/mapping/operations", async (route) => {
      const action = route.request().postDataJSON().action;
      if (!failed && action === "prepare") {
        failed = true;
        return route.fulfill({ status: 503, json: { message: "Perception unavailable" } });
      }
      if (action === "stop") {
        stops++;
        uncertain = true;
        const response = await route.fetch();
        await response.dispose();
        return route.abort();
      }
      return route.continue();
    });
    const { socket: initial, sockets } = await open(p);
    await confirm(p, "Prepare mapping");
    await expect(p.getByText("Perception unavailable")).toBeVisible();
    await button(p, "Check status").click();
    await begin(p);
    const socket = await nextStream(sockets, initial);
    await socket.route.close();
    await expect(button(p, "Reconnect")).toBeVisible();
    await button(p, "End mapping").click();
    await dialog(p).getByRole("button", { name: "End mapping" }).click();
    await expect(p.getByText(/Waiting for device receipt/)).toBeVisible();
    await button(p, "Hide progress").click();
    await expect(button(p, "End mapping")).toBeDisabled();
    saving = false;
    await expect(p.getByRole("alert")).toContainText("Save unconfirmed");
    await expect(button(p, "End mapping")).toBeDisabled();
    await expect(button(p, "Download map")).toBeDisabled();
    uncertain = false;
    await button(p, "Check status").click();
    await expect(button(p, "Download map")).toBeEnabled();
    expect(stops).toBe(1);
    await confirm(p, "Exit & restore services");
  });

  test("TC-E2E-RM-005: narrow screen and independent PNG availability", async ({ appPage: p }) => {
    let partial = true;
    await p.route(/\/mapping\/(status|inspect|operations)$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const s = json.snapshot ?? json;
      if (partial && s.phase === "Results") {
        s.artifacts.zip = { state: "ABSENT" };
        s.allowedActions = s.allowedActions.filter((a: string) => a !== "download");
      }
      await route.fulfill({ response, json });
    });
    await open(p);
    await p.setViewportSize({ width: 720, height: 1024 });
    await begin(p);
    await expect(button(p, "Back to Robots")).toBeInViewport();
    await expect(button(p, "End mapping")).toBeInViewport();
    await confirm(p, "End mapping");
    await expect(p.getByText(/Map package unavailable/)).toBeVisible();
    await expect(button(p, "Preview PNG")).toBeEnabled();
    await expect(button(p, "Download map")).toBeDisabled();
    partial = false;
    await button(p, "Check status").click();
    await expect(button(p, "Download map")).toBeEnabled();
    await confirm(p, "Exit & restore services");
  });

  test("TC-E2E-RM-006: a direct monitor cannot override a rejected SSH host key", async ({ appPage: p }) => {
    let rejected = true;
    let writes = 0;
    p.on("request", (request) => {
      if (request.url().endsWith("/mapping/operations")) writes++;
    });
    await p.route(/\/mapping\/(status|inspect)$/, async (route) => {
      const response = await route.fetch();
      const status = await response.json();
      if (rejected) {
        status.ssh = false;
        status.allowedActions = [];
        status.error = "SSH host key verification failed. Check the address, port and fingerprint.";
      }
      await route.fulfill({ response, json: status });
    });
    await open(p);
    await expect(p.getByText("WS 10081 · Direct")).toBeVisible();
    await expect(p.getByText("SSH unconfirmed")).toBeVisible();
    await expect(p.getByRole("alert")).toContainText("SSH host key verification failed");
    for (const action of ["Prepare mapping", "Start mapping", "End mapping", "Preview PNG", "Download map"])
      await expect(button(p, action)).toBeDisabled();
    rejected = false;
    await button(p, "Check status").click();
    await expect(p.getByText("SSH connected")).toBeVisible();
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(button(p, "Start mapping")).toBeDisabled();
    await expect(p.getByRole("alert")).toHaveCount(0);
    expect(writes).toBe(0);
  });
  test("TC-E2E-RM-007: a specific sudo failure can be diagnosed and rechecked without credentials", async ({
    appPage: p,
  }) => {
    await open(p);
    const base = `/api/solutions/${solutionId}/robots/${id}/mapping`;
    const initial = await (await p.request.get(base + "/status")).json();
    const message = "Sudo authorization failed for Picasso StopMapping.";
    const operationId = randomUUID();
    const snapshot = {
      ...initial,
      ssh: false,
      error: message,
      allowedActions: [],
      operation: {
        id: operationId,
        action: "prepare",
        step: "Checking ARM64, tools and permissions",
        started: Date.now(),
        finished: Date.now(),
        error: message,
      },
    };
    let sent = 0;
    let failed = false;
    await p.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.diagnostics = text;
          },
        },
      });
    });
    await p.route("**/mapping/status", (route) =>
      failed ? route.fulfill({ json: snapshot }) : route.continue(),
    );
    await p.route("**/mapping/inspect", (route) => {
      failed = false;
      return route.continue();
    });
    await p.route("**/mapping/operations", (route) => {
      const input = route.request().postDataJSON();
      expect(Object.keys(input).sort()).toEqual([
        "action",
        "confirmed",
        "expectedRevision",
        "overwrite",
        "requestId",
      ]);
      expect(input.action).toBe("prepare");
      sent++;
      failed = true;
      return route.fulfill({ status: 202, json: { operationId, snapshot } });
    });
    await confirm(p, "Prepare mapping");
    await expect(p.getByRole("alert")).toContainText(message);
    await expect(button(p, "Start mapping")).toBeDisabled();
    await button(p, "Copy diagnostics").click();
    const diagnostics = JSON.parse(await p.evaluate(() => document.body.dataset.diagnostics!));
    expect(diagnostics).toMatchObject({
      action: "prepare",
      step: snapshot.operation.step,
      operationId,
      error: message,
      services: initial.services,
      state: 0,
    });
    await button(p, "Check status").click();
    await expect(p.getByRole("alert")).toHaveCount(0);
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(button(p, "Start mapping")).toBeDisabled();
    expect(sent).toBe(1);
  });
  test("TC-E2E-RM-008: fresh state 2 after opening does not show a historical preflight failure", async ({
    appPage: p,
  }) => {
    let writes = 0;
    p.on("request", (r) => {
      if (r.url().endsWith("/mapping/operations")) writes++;
    });
    await p.route(/\/mapping\/(status|inspect)$/, async (route) => {
      const response = await route.fetch();
      const snapshot = await response.json();
      await route.fulfill({
        response,
        json: {
          ...snapshot,
          observedState: 2,
          observedAt: Date.now(),
          history: true,
          operation: {
            id: "prior",
            action: "prepare",
            step: "Checking ARM64, tools and permissions",
            started: Date.now() - 65000,
            finished: Date.now() - 60000,
            error: "Remote check failed. Verify SSH permissions, services and disk space.",
          },
        },
      });
    });
    await open(p);
    await expect(p.getByText(/Previous files detected/)).toBeVisible();
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(p.getByRole("alert")).toHaveCount(0);
    const checked = p.waitForResponse((r) => r.url().endsWith("/mapping/inspect"));
    await button(p, "Check status").click();
    await checked;
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(p.getByRole("alert")).toHaveCount(0);
    await expect(button(p, "Download map")).toBeDisabled();
    expect(writes).toBe(0);
  });
  test("TC-E2E-RM-009: observe an existing run, then prepare from fresh idle status without taking over", async ({
    appPage: p,
  }) => {
    let collecting = true;
    let writes = 0;
    p.on("request", (r) => {
      if (r.url().endsWith("/mapping/operations")) writes++;
    });
    await p.route(/\/mapping\/(status|inspect)$/, async (route) => {
      const response = await route.fetch();
      const snapshot = await response.json();
      await route.fulfill({
        response,
        json: {
          ...snapshot,
          ssh: true,
          history: true,
          observedState: collecting ? 1 : 0,
          services: { vrs: collecting ? "inactive" : "active", perceptionPid: 100 },
          observingExternal: collecting,
          allowedActions: collecting ? [] : ["prepare"],
          error: collecting ? "Mapping is in progress. This session is read-only." : undefined,
        },
      });
    });
    await open(p);
    await expect(p.getByText("Mapping · View only")).toBeVisible();
    await expect(p.getByText("SSH connected")).toBeVisible();
    await expect(p.getByText(/Use the original session/)).toBeVisible();
    await expect(p.getByRole("alert")).toHaveCount(0);
    for (const action of [
      "Prepare mapping",
      "Start mapping",
      "End mapping",
      "Exit & restore services",
      "Preview PNG",
      "Download map",
    ])
      await expect(button(p, action)).toBeDisabled();
    collecting = false;
    await button(p, "Check status").click();
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    await expect(p.getByText("Not prepared")).toBeVisible();
    await expect(p.getByText("VRS active")).toBeVisible();
    await expect(p.getByText(/Previous files detected/)).toBeVisible();
    await expect(p.getByText(/Use the original session|Another workstation|Robot restarted/)).toHaveCount(0);
    await expect(button(p, "Start mapping")).toBeDisabled();
    await expect(button(p, "Download map")).toBeDisabled();
    expect(writes).toBe(0);
  });

  test("TC-E2E-RM-010: state 4 offers only confirmed preparation and clears the warning on success", async ({
    appPage: p,
  }) => {
    const actions: string[] = [];
    await p.route(/\/mapping\/(status|inspect)$/, async (route) => {
      const response = await route.fetch();
      const snapshot = await response.json();
      if (actions.length) return route.fulfill({ response });
      await route.fulfill({
        response,
        json: {
          ...snapshot,
          ssh: true,
          observedState: 4,
          allowedActions: ["prepare"],
          error:
            "Picasso exception. Confirm the robot is idle, then select Prepare mapping to recover Picasso.",
        },
      });
    });
    p.on("request", (r) => {
      if (r.url().endsWith("/mapping/operations")) actions.push(r.postDataJSON().action);
    });
    await open(p);
    await expect(p.getByRole("alert")).toContainText("Picasso exception");
    await expect(p.getByText("SSH connected")).toBeVisible();
    for (const name of [
      "Start mapping",
      "End mapping",
      "Exit & restore services",
      "Preview PNG",
      "Download map",
    ])
      await expect(button(p, name)).toBeDisabled();
    await button(p, "Prepare mapping").click();
    await expect(dialog(p)).toContainText("Picasso will restart to recover from state 4");
    await expect(dialog(p)).toContainText("release old localization sessions over gRPC");
    await dialog(p).getByRole("button", { name: "Cancel" }).click();
    await button(p, "Check status").click();
    await expect(button(p, "Prepare mapping")).toBeEnabled();
    expect(actions).toEqual([]);
    await confirm(p, "Prepare mapping");
    await expect(button(p, "Start mapping")).toBeEnabled();
    await expect(p.getByRole("alert")).toHaveCount(0);
    expect(actions).toEqual(["prepare"]);
    await confirm(p, "Exit & restore services");
  });
});
