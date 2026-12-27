import { randomUUID } from "node:crypto";
import { expect, type Locator } from "@playwright/test";
import { test } from "../fixtures/navigation.js";
import { clickSidebarTab, openSolutionInWorkspace } from "../fixtures/test-fixture.js";

test.use({ viewport: { width: 1600, height: 1000 }, serviceWorkers: "block" });

async function center(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("TC-E2E-NAV-001: toggle the Inspector panel on direct and tunnel connections without issuing motion", async ({
  nav,
  page,
  request,
}) => {
  const endpoint = `${nav.root}/robots/${nav.robots[1]}/visualization/session`;
  const pageInstanceId = randomUUID();
  const reserved = await request.post(endpoint, { data: { pageInstanceId } });
  expect(reserved.status()).toBe(201);
  try {
    expect((await reserved.json()).tunnel.localPort).toBe(10081);
    for (const tunnel of [false, true]) {
      const previous = nav.count("points");
      const session = await nav.open("hold", tunnel);
      if (tunnel) expect(session.tunnel.localPort).toBeGreaterThanOrEqual(49152);
      else expect(session.webSocketUrl).toBe("ws://192.0.2.31:10081");
      await expect(page.locator('.right-rail .state-panel ~ [data-testid="navigation-panel"]')).toBeVisible();
      await expect(nav.id("toggle")).toHaveAttribute("aria-checked", "false");
      await expect(nav.id("list")).toBeHidden();
      expect(nav.count("points")).toBe(previous);
      await nav.noMotion();
      for (const cycle of [1, 2]) {
        await nav.id("toggle").click();
        await expect(nav.id("list").getByRole("checkbox")).toHaveCount(3);
        await expect(nav.label("A")).toBeVisible();
        await nav.id("toggle").click();
        await expect(nav.id("list")).toBeHidden();
        await expect(nav.label("A")).toHaveCount(0);
        expect(nav.count("points")).toBe(previous + cycle);
        expect((await nav.calls()).filter((c) => c.type === "fetchPoints")).toHaveLength(cycle);
      }
      await nav.rv("back").click();
      await expect(nav.rv("page")).toHaveCount(0);
      expect(nav.socket.commands.some((c) => c.op === "subscribe")).toBe(true);
      await nav.noMotion();
    }
  } finally {
    await request.post(`${endpoint}/close-page`, { data: { pageInstanceId } });
  }
});

test("TC-E2E-NAV-002: keep the focused target independent of all checkbox operations", async ({ nav }) => {
  await nav.on();
  await nav.row("B").click();
  const selection = async (names: string) => {
    for (const name of "ABC") await expect(nav.check(name)).toBeChecked({ checked: names.includes(name) });
    await expect(nav.row("B")).toHaveAttribute("aria-pressed", "true");
  };
  await nav.check("A").check();
  await selection("A");
  const invert = nav.id("panel").getByRole("button", { name: /Invert selection/i });
  await invert.click();
  await selection("BC");
  await nav
    .id("panel")
    .getByRole("button", { name: /Select all/i })
    .click();
  await selection("ABC");
  await invert.click();
  await selection("");
  await nav.noMotion();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["B"]);
  expect(nav.count("tasks")).toBe(1);
});

test("TC-E2E-NAV-003: map names only select, explicit Start submits the target", async ({ nav, page }) => {
  await nav.on();
  await nav.check("B").check();
  await nav.id("mode-loop").click();
  const name = nav.label("A");
  await name.hover();
  await expect(name).toHaveCSS("cursor", "pointer");
  await expect(name).toHaveCSS("text-decoration-line", /underline/);
  await expect(name).toHaveAttribute("title", "Select A");
  const coords = await center(nav.id("map-coords-M2:A"));
  await page.mouse.click(coords.x, coords.y);
  await nav.noMotion();
  await name.dblclick();
  await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
  await expect(nav.id("mode-single")).toHaveAttribute("aria-pressed", "true");
  await expect(nav.check("B")).toBeChecked();
  await expect(nav.id("draft-target")).toHaveText("Selected: A");
  await nav.noMotion();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText(/Completed/i);
  expect(nav.count("tasks")).toBe(1);
  await nav.id("toggle").click();
  await expect(name).toHaveCount(0);
  await nav.id("toggle").click();
  await nav.row("B").click();
  await expect(name).toBeEnabled();
  await name.press("Enter");
  await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
  expect(nav.count("tasks")).toBe(1);
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A", "A"]);
  expect(nav.count("tasks")).toBe(2);
});

test("TC-E2E-NAV-004: freeze list order and complete two rounds despite selection changes", async ({ nav }) => {
  await nav.on();
  for (const name of "CA") await nav.check(name).check();
  await nav.id("mode-loop").click();
  await expect(nav.id("rounds")).toHaveValue("1");
  await nav.id("rounds").fill("2");
  await nav.id("start").click();
  expect(nav.tasks).toMatchObject([{ mode: "loop", rounds: 2 }]);
  const plan = ["A", "C", "A", "C"];
  let revision = -1;
  for (const [i, name] of plan.entries()) {
    const index = (i % 2) + 1,
      round = Math.floor(i / 2) + 1;
    await expect.poll(() => nav.targets()).toEqual(plan.slice(0, i + 1));
    const status = await nav.status();
    expect(status).toMatchObject({ state: "Running", target: { name }, index, round, rounds: 2, count: 2 });
    expect(status.revision).toBeGreaterThan(revision);
    revision = status.revision;
    await expect(nav.id("status")).toContainText(`Round ${round} of 2`);
    await expect(nav.id("status")).toContainText(`Point ${index} of 2`);
    if (!i) {
      await nav.check("C").uncheck();
      await nav.check("B").check();
    }
    await nav.simulate("result", { errorCode: 0 });
  }
  await expect(nav.id("status")).toContainText(/Completed/i);
  expect(await nav.targets()).toEqual(plan);
  expect(nav.count("tasks")).toBe(1);
});

test("TC-E2E-NAV-005: visit each checked target exactly once in random mode", async ({ nav }) => {
  await nav.on();
  await nav.id("mode-random").click();
  await nav.check("A").check();
  await expect(nav.id("start")).toBeDisabled();
  await expect(nav.id("rounds")).toBeHidden();
  await nav.noMotion();
  await nav
    .id("panel")
    .getByRole("button", { name: /Select all/i })
    .click();
  await nav.id("start").click();
  for (const n of [1, 2, 3]) {
    await expect.poll(() => nav.targets()).toHaveLength(n);
    await nav.simulate("result", { errorCode: 0 });
  }
  await expect(nav.id("status")).toContainText(/Completed/i);
  expect(nav.tasks).toMatchObject([{ mode: "random" }]);
  expect((await nav.targets()).sort()).toEqual(["A", "B", "C"]);
});

test("TC-E2E-NAV-006: block replacement until the previous behavior ends", async ({ nav }) => {
  await nav.on("delayed-stop");
  await nav.run();
  await nav.label("B").click();
  await expect(nav.id("draft-target")).toHaveText("Selected: B");
  await expect(nav.id("status")).toContainText("Running");
  expect(nav.count("tasks")).toBe(1);
  expect((await nav.calls()).filter((c) => c.type === "cancel")).toHaveLength(0);
  await nav.id("start").click();
  await expect(nav.id("status")).toContainText(/Stopping/i);
  await expect(nav.id("status")).toContainText("Pending: B");
  await expect.poll(async () => (await nav.calls()).some((c) => c.type === "cancel")).toBe(true);
  expect(await nav.targets()).toEqual(["A"]);
  await nav.simulate("confirm-stop");
  await expect(nav.id("status")).toContainText(/Completed/i);
  expect(await nav.targets()).toEqual(["A", "B"]);
  const [first, cancel, ended, next] = (await nav.calls()).filter((c) => ["send", "cancel", "result"].includes(c.type));
  expect(first.behaviorId).toBeTruthy();
  expect(cancel).toMatchObject({ type: "cancel", behaviorId: first.behaviorId });
  expect(ended).toMatchObject({ type: "result", behaviorId: first.behaviorId });
  expect(next.type).toBe("send");
  expect(next.behaviorId).not.toBe(first.behaviorId);
  expect(cancel.at).toBeLessThanOrEqual(ended.at);
  expect(ended.at).toBeLessThanOrEqual(next.at);
});

test("TC-E2E-NAV-007: keep an unconfirmed stop visible after toggle off and page exit", async ({ nav }) => {
  await nav.on("lost-stop");
  await nav.run();
  await nav.id("toggle").click();
  await expect(nav.id("list")).toBeHidden({ timeout: 1500 });
  await expect(nav.label("A")).toHaveCount(0);
  await expect.poll(async () => (await nav.status()).state, { timeout: 9000 }).toBe("Unconfirmed");
  await expect(nav.id("stage-retry")).toBeEnabled();
  await expect(nav.id("panel").getByRole("alert")).toContainText(/may still be moving/i);
  const cancel = (await nav.calls()).find((c) => c.type === "cancel");
  expect(Date.now() - cancel!.at).toBeGreaterThanOrEqual(4900);
  await nav.rv("back").click();
  await expect(nav.rv(`button-${nav.robot}`)).toBeVisible();
  const alert = nav.id("alert").filter({ hasText: nav.robot });
  await expect(alert).toContainText(nav.robot);
  await expect(alert).toContainText(/unconfirmed/i);
  await expect(alert).toContainText(/emergency|verify|check/i);
  await nav.id("retry").click();
  await expect
    .poll(async () => (await nav.calls()).filter((c) => c.type === "cancel").map((c) => c.behaviorId))
    .toEqual([cancel!.behaviorId, cancel!.behaviorId]);
  await expect(alert).toBeVisible();
  await nav.simulate("confirm-stop");
  await expect(alert).toBeHidden();
  await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
  expect(await nav.targets()).toEqual(["A"]);
});

test("TC-E2E-NAV-008: retain a complete 1001-point snapshot when refresh fails", async ({ nav }) => {
  await nav.on("partial-refresh");
  const list = nav.id("list");
  await expect(list).toHaveCSS("height", "200px");
  await expect(list.getByRole("checkbox")).toHaveCount(1001);
  await nav.row("P1001").scrollIntoViewIfNeeded();
  await expect(nav.row("P1001")).toBeInViewport();
  await nav.run("P1001");
  await nav.id("refresh").click();
  await expect(nav.id("panel")).toContainText(/stale|expired/i);
  await expect(list.getByRole("checkbox")).toHaveCount(1001);
  await expect(nav.id("start")).toBeDisabled();
  await expect(nav.id("cancel")).toBeEnabled();
  await nav.id("cancel").click();
  await expect(nav.id("status")).toContainText(/Stopped/i);
  await expect(nav.id("start")).toBeDisabled();
  await nav.id("refresh").click();
  await expect(nav.id("panel")).not.toContainText(/stale|expired/i);
  await expect(list.getByRole("checkbox")).toHaveCount(1001);
  await nav.row("P1001").click();
  await expect(nav.id("start")).toBeEnabled();
  expect((await nav.calls()).filter((c) => c.type === "fetchPoints").map((c) => c.offset)).toEqual([
    0, 1000, 0, 1000, 0, 1000,
  ]);
  expect(await nav.targets()).toEqual(["P1001"]);
});

test("TC-E2E-NAV-009: keep point, robot and marker aligned under all camera transforms", async ({
  nav,
  page,
}, info) => {
  test.setTimeout(90000);
  const cdp = await page.context().newCDPSession(page);
  for (const dpr of [1, 2]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1600,
      height: 1000,
      deviceScaleFactor: dpr,
      mobile: false,
    });
    expect(await page.evaluate(() => devicePixelRatio)).toBe(dpr);
    await nav.on();
    const canvas = page.locator(".main-view canvas");
    await expect(canvas).toHaveCount(1);
    const aligned = async () => {
      await expect
        .poll(() =>
          nav.id("map-label-M2:A").evaluate((el) => {
            const xy = (node: Element, key: string) =>
              ["x", "y"].map((k) => parseFloat(node.getAttribute(`data-${key}-${k}`)!));
            const [a, r, m] = [xy(el, "anchor"), xy(el.parentElement!, "robot"), xy(el.parentElement!, "marker")];
            const distance = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
            return Math.max(distance(a, r), distance(a, m), distance(r, m));
          }),
        )
        .toBeLessThanOrEqual(1);
      await nav.label("A").click({ trial: true });
    };
    await aligned();
    const before = await center(nav.label("A"));
    const mid = await center(canvas);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 48, mid.y - 60, { steps: 4 });
    await page.mouse.up();
    await aligned();
    const panned = await center(nav.label("A"));
    expect(Math.hypot(before.x - panned.x, before.y - panned.y)).toBeGreaterThan(30);
    await nav.check("B").check();
    await aligned();
    expect(await center(nav.label("A"))).toEqual(panned);
    for (const tool of ["Zoom in", "Zoom out", "Rotate left", "Rotate right", "Fit", "Robot", "Follow"]) {
      await nav.tool(tool).click();
      await aligned();
    }
    await expect(nav.tool("Follow")).toHaveAttribute("aria-pressed", "true");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1400,
      height: 850,
      deviceScaleFactor: dpr,
      mobile: false,
    });
    await aligned();
    await info.attach(`alignment-dpr-${dpr}`, {
      body: await page.locator(".main-view").screenshot(),
      contentType: "image/png",
    });
    await nav.label("A").click();
    await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
    await nav.id("start").click();
    await expect.poll(() => nav.targets()).toEqual(["A"]);
    await nav.id("cancel").click();
    await expect(nav.id("status")).toContainText(/Stopped/i);
    await nav.rv("back").click();
    await expect(nav.rv("page")).toHaveCount(0);
  }
});

test("TC-E2E-NAV-010: preserve measurement and camera gestures without navigation", async ({ nav, page }) => {
  await nav.on();
  const name = nav.label("A");
  await nav.tool("Measure").click();
  const start = await center(name);
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(start.x + 40, start.y);
  await expect(page.getByLabel("Map measurement")).toContainText(/\d.*m/);
  await nav.tool("Measure").click();
  const compass = page.locator(".map-compass");
  for (const button of ["left", "right"] as const) {
    const angle = await compass.getAttribute("data-rotation");
    const { x, y } = await center(name);
    if (button === "left") await page.keyboard.down("Shift");
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + (button === "left" ? 20 : -20), y, { steps: 3 });
    await page.mouse.up({ button });
    if (button === "left") await page.keyboard.up("Shift");
    await expect(compass).not.toHaveAttribute("data-rotation", angle!);
  }
  const { x, y } = await center(name);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 5, y);
  await page.mouse.move(x, y);
  await page.mouse.up();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...positions: number[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: positions.map((x, id) => ({ x, y, id })) });
  await touch("touchStart", x);
  await touch("touchCancel");
  const b = await center(nav.label("B"));
  await touch("touchStart", x, x + 100);
  await touch("touchMove", x - 10, x + 110);
  await touch("touchEnd");
  await expect.poll(() => center(nav.label("B"))).not.toEqual(b);
  await nav.noMotion();
});

test("TC-E2E-NAV-011: preserve control across Inspector sheets, breakpoints and themes", async ({ nav, page }) => {
  await nav.on();
  await nav.check("B").check();
  await nav.run();
  const { taskId } = await nav.status();
  const inspector = async (width: number) => {
    if (width <= 760) await nav.rv("panels").click();
    if (width <= 1100) await page.getByRole("button", { name: /Inspector/ }).click();
    await expect(nav.check("B")).toBeChecked();
    await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
  };
  for (const width of [1101, 1100, 761, 760, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await inspector(width);
    await expect(nav.id("status")).toContainText("Running");
    if (width <= 1100) {
      await page.getByLabel("Close Inspector").click({ timeout: 4000 });
      await expect(page.getByLabel("Close Inspector")).toBeHidden();
    }
    await expect(nav.id("stage-stop")).toBeInViewport();
    expect(await nav.status()).toMatchObject({ taskId, state: "Running" });
  }
  const theme = await nav.rv("page").getAttribute("data-theme");
  await page.getByLabel(/Switch to (light|dark) mode/).click();
  await expect(nav.rv("page")).not.toHaveAttribute("data-theme", theme!);
  await nav.id("stage-stop").click();
  await inspector(320);
  await expect(nav.id("status")).toContainText("Stopped");
  expect(nav.count("points")).toBe(1);
  expect(nav.count("tasks")).toBe(1);
  expect(await nav.targets()).toEqual(["A"]);
});

test("TC-E2E-NAV-012: preserve other layers and include visible names in screenshots", async ({ nav, page }, info) => {
  await nav.on();
  await nav.run();
  const toggle = (layer: string) => page.locator(`label[for="layer-${layer}"]`).click();
  await toggle("map_markers");
  await expect(nav.label("A")).toBeVisible();
  await toggle("map_markers");
  await toggle("global_map");
  await expect(nav.id("map-layer")).toHaveCount(0);
  await expect(nav.id("start")).toBeDisabled();
  expect((await nav.status()).state).toBe("Running");
  await toggle("global_map");
  await expect(nav.label("A")).toBeVisible();
  await expect(nav.id("start")).toBeEnabled();
  // Observe the text drawn on the very canvas encoded by the download action.
  await page.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype,
      draw = proto.fillText;
    const strings = new WeakMap<HTMLCanvasElement, string[]>();
    proto.fillText = function (...args) {
      const list = strings.get(this.canvas) ?? [];
      list.push(args[0]);
      strings.set(this.canvas, list);
      return draw.apply(this, args);
    };
    const encode = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      (window as any).exportedText = strings.get(this);
      return encode.apply(this, args);
    };
  });
  const download = page.waitForEvent("download");
  await nav.tool("Screenshot").click();
  const png = await download;
  await info.attach("map-with-points", { path: await png.path(), contentType: "image/png" });
  const stream = await png.createReadStream();
  const chunks: Buffer[] = [];
  for await (const part of stream) chunks.push(part);
  const image = Buffer.concat(chunks);
  expect(image.subarray(1, 4).toString()).toBe("PNG");
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual(
    await page.locator(".main-view canvas").evaluate((el: HTMLCanvasElement) => [el.width, el.height]),
  );
  const text: string[] = await page.evaluate(() => (window as any).exportedText);
  expect(text).toEqual(expect.arrayContaining([expect.stringMatching(/^A\b/), "B", "C"]));
  expect(text.join(" ")).not.toMatch(/Inspector|Navigation control|Robot State/i);
  expect((await nav.calls()).filter((c) => c.type === "cancel")).toEqual([]);
  await nav.id("toggle").click();
  await expect(nav.id("map-layer")).toHaveCount(0);
  for (const layer of ["map_markers", "global_map", "robot"])
    await expect(page.locator(`#layer-${layer}`)).toBeChecked();
  await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
});

test("TC-E2E-NAV-013: stop on disconnect or context change without resuming", async ({
  nav,
  page,
  request,
  apiURL,
}) => {
  test.setTimeout(120000);
  const cloneName = "Navigation E2E Clone";
  const clone = await request.post(`${nav.root}/clone`, { data: { newName: cloneName } });
  expect(clone.status()).toBe(201);
  const { id } = await clone.json();
  try {
    for (const tunnel of [false, true]) {
      for (const action of ["disconnect", "reload", "switch", "socket"]) {
        await test.step(`${tunnel ? "tunnel" : "direct"}: ${action}`, async () => {
          if (action === "switch") await openSolutionInWorkspace(page, cloneName);
          await nav.on("hold", tunnel);
          await nav.run();
          const old = await nav.status();
          const socket = nav.socket;
          const tasks = nav.count("tasks");
          if (action === "disconnect") {
            await nav.rv("disconnect").click();
            await expect(nav.rv("status")).toContainText("IDLE");
            await nav.rv("connect").click();
          } else if (action === "reload") {
            await page.reload({ waitUntil: "domcontentloaded" });
            await openSolutionInWorkspace(page, "Navigation E2E");
            await clickSidebarTab(page, "Robots");
            await nav.rv(`button-${nav.robot}`).click();
          } else if (action === "switch") {
            await page.getByRole("button", { name: "Switch solution" }).click();
            await page.getByRole("dialog", { name: "Switch Solution" }).getByText(cloneName, { exact: true }).click();
            await nav.rv(`button-${nav.robot}`).click();
          } else {
            socket.pose = false;
            await socket.route.close({ code: 1011, reason: "Mock disconnect" });
          }
          await expect.poll(() => nav.sockets.indexOf(nav.socket)).toBeGreaterThan(nav.sockets.indexOf(socket));
          await nav.connected();
          await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
          const calls = await nav.calls();
          expect(calls.find((c) => c.type === "cancel")?.behaviorId).toBe(
            calls.find((c) => c.type === "send")!.behaviorId,
          );
          await expect(nav.id("toggle")).toHaveAttribute("aria-checked", "false");
          await nav.id("toggle").click();
          await expect(nav.row("A")).toBeVisible();
          expect(await page.evaluate((data) => (window as any).lateStatus(data), JSON.stringify(old))).toBeGreaterThan(
            0,
          );
          await expect(nav.id("status")).not.toContainText(/Running|Starting/);
          await expect(nav.id("stage-stop")).toBeHidden();
          expect(nav.count("tasks")).toBe(tasks);
          expect(await nav.targets()).toEqual(["A"]);
          await nav.rv("back").click();
          await expect(nav.rv("page")).toHaveCount(0);
        });
      }
    }
  } finally {
    await request.delete(`${apiURL}/api/solutions/${id}`);
  }
});

test("TC-E2E-NAV-014: reject unknown or mismatched active maps", async ({ nav, page }) => {
  await nav.open();
  for (const mismatch of [{ vectorId: "M1" }, { mapRevision: null }]) {
    await page.route(
      /\/navigation\/points(?:\?|$)/,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), ...mismatch } });
      },
      { times: 1 },
    );
    await nav.id("toggle").click();
    await expect(nav.id("panel").getByRole("alert")).toContainText(/map/i);
    await expect(nav.id("map-layer")).toHaveCount(0);
    await expect(nav.id("start")).toBeDisabled();
    await nav.noMotion();
    await nav.id("toggle").click();
  }
  await nav.id("toggle").click();
  await nav.run();
  await nav.simulate("map", { vectorId: "M1", mapRevision: "v8" });
  await expect(nav.id("panel")).toContainText(/map.*changed/i);
  await expect(nav.id("map-layer")).toHaveCount(0);
  await expect(nav.id("start")).toBeDisabled();
  await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
  expect((await nav.calls()).filter((c) => c.type === "cancel")).toHaveLength(1);
  expect(await nav.targets()).toEqual(["A"]);
});

test("TC-E2E-NAV-015: show read-only points only for the current localization sketch", async ({ nav, page }) => {
  const first = "0123456789abcdef0123456789abcdef01234567";
  nav.sketchId = first;
  await page.route(/\/navigation\/status(?:\?|$)/, async (route) => {
    expect(route.request().method()).toBe("GET");
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        canControl: false,
        vectorId: null,
        mapRevision: null,
      },
    });
  });
  await page.route(/\/navigation\/points(?:\?|$)/, async (route) => {
    expect(route.request().method()).toBe("GET");
    const sketchId = await route.request().headerValue("X-Navigation-Sketch-Id");
    expect(sketchId).toBe(nav.sketchId);
    const vectorId = sketchId === first ? "M2" : "M3";
    await route.fulfill({
      json: {
        vectorId,
        sketchId,
        mapRevision: `rev-${vectorId}`,
        frame: "map",
        unit: "m",
        pointsVersion: `points-${vectorId}`,
        warnings: [],
        canControl: false,
        reason: "MOTION_DISABLED",
        points: sketchId === first ? [{ id: "M2:A", name: "A", x: 1.25, y: -2.5 }] : [],
      },
    });
  });

  await nav.on();
  expect(nav.count("status")).toBeGreaterThan(0);
  await expect(nav.row("A")).toContainText("1.25, -2.50");
  await expect(nav.label("A")).toBeVisible();
  await nav.label("A").click();
  await expect(nav.id("draft-target")).toHaveText("Selected: A");
  await expect(nav.id("panel")).toContainText("Read only. Reconnect to a registered robot");
  await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
  await expect(nav.id("start")).toBeDisabled();

  nav.sketchId = "fedcba9876543210fedcba9876543210fedcba98";
  nav.publishPose();
  await expect(nav.row("A")).toHaveCount(0);
  await expect(nav.label("A")).toHaveCount(0);
  await expect(nav.id("start")).toBeDisabled();
  await nav.noMotion();
});

test("TC-E2E-NAV-016: continuous loop, progress and terminal failure are independent of draft edits", async ({
  nav,
  page,
}, info) => {
  await nav.on();
  await nav.id("mode-loop").click();
  await nav.check("A").check();
  await nav.check("C").check();
  for (const value of ["", "-1", "0.5"]) {
    await nav.id("rounds").fill(value);
    await expect(nav.id("start")).toBeDisabled();
  }
  await nav.id("rounds").fill("1");
  await page.getByRole("button", { name: "Increase rounds" }).click();
  await expect(nav.id("rounds")).toHaveValue("2");
  const decrease = page.getByRole("button", { name: "Decrease rounds" });
  await decrease.click();
  await decrease.click();
  await expect(decrease).toBeDisabled();
  await expect(nav.id("rounds")).toHaveValue("0");
  await nav.noMotion();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  await expect(nav.id("status")).not.toContainText("m remaining");
  await nav.simulate("feedback", { distanceRemaining: 8.4 });
  await expect(nav.id("status")).toContainText("8.40 m remaining");
  await expect(nav.id("status")).toContainText("Round 1 (Continuous)");
  await expect(nav.id("panel")).toContainText("Simulation");
  await info.attach("continuous-navigation", { body: await page.screenshot(), contentType: "image/png" });
  await nav.simulate("feedback", { distanceRemaining: 0 });
  await expect(nav.id("status")).toContainText("0.00 m remaining");
  expect(await nav.targets()).toEqual(["A"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect.poll(() => nav.targets()).toEqual(["A", "C"]);
  await nav.label("B").click();
  await expect(nav.id("draft-target")).toHaveText("Selected: B");
  await nav.simulate("result", { errorCode: 9003 });
  await expect(nav.id("status")).toContainText("Failed");
  await expect(nav.id("status")).toContainText("Loop / C / Point 2 of 2");
  await expect(nav.id("status")).toContainText("Error 9003");
  const status = await nav.status();
  await expect
    .poll(() => nav.snapshots.at(-1))
    .toMatchObject({
      state: "Failed",
      target: { name: "C" },
      taskId: status.taskId,
      revision: status.revision,
    });
  expect(nav.tasks).toMatchObject([{ mode: "loop", rounds: 0 }]);
  expect(await nav.targets()).toEqual(["A", "C"]);
});

test("TC-E2E-NAV-017: selecting a clustered name never submits and Stop discards a replacement", async ({ nav }) => {
  await nav.on("overlap");
  await nav.id("map-cluster").click();
  await expect(nav.id("map-cluster")).toHaveAttribute("aria-expanded", "true");
  await expect(nav.id("draft-target")).toHaveCount(0);
  const long = "Overlapping_long_point_name_0123456789";
  await nav.label(long).click();
  await expect(nav.row(long)).toHaveAttribute("aria-pressed", "true");
  await nav.noMotion();
  await nav.rv("back").click();
  await expect(nav.rv("page")).toHaveCount(0);
  await nav.on("delayed-stop");
  await nav.run();
  await nav.row("B").click();
  await nav.id("start").click();
  await expect(nav.id("cancel")).toHaveText("Stop and cancel replacement");
  await expect(nav.id("start")).toBeDisabled();
  await nav.id("stage-stop").click();
  await expect.poll(async () => (await nav.status()).pendingTaskId).toBeNull();
  await nav.simulate("confirm-stop");
  await expect(nav.id("status")).toContainText("Stopped");
  await expect(nav.row("B")).toHaveAttribute("aria-pressed", "true");
  expect((await nav.calls()).filter((c) => c.type === "cancel")).toHaveLength(1);
  expect(await nav.targets()).toEqual(["A"]);
});

test("TC-E2E-NAV-018: live motion requires an explicit check for each submitted draft", async ({ nav, page }, info) => {
  nav.sketchId = "floor-1";
  let visual = "";
  let status: Record<string, unknown> = {};
  await page.route(/\/navigation\/status$/, async (route) => {
    const response = await route.fetch();
    status = { ...(await response.json()), live: true, canControl: false, vectorId: null, mapRevision: null };
    await route.fulfill({ json: status });
  });
  await page.route(/\/navigation\/points$/, async (route) => {
    visual = (await route.request().headerValue("X-Visualization-Page")) ?? "";
    expect(visual).toMatch(/^[a-f0-9-]{36}$/);
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), simulated: false, sketchId: nav.sketchId } });
  });
  await page.route(/\/navigation\/tasks$/, async (route) => {
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ confirmLiveMotion: true, visualizationPageInstanceId: visual, pointIds: ["M2:B"] });
    status = {
      ...status,
      state: "Running",
      revision: Number(status.revision) + 1,
      taskId: "owned",
      vectorId: "M2",
      mapRevision: "v7",
      canControl: true,
    };
    await route.fulfill({ status: 202, json: { ...status, leaseToken: "test", controlEpoch: 1 } });
  });
  await page.route(/\/navigation\/stop$/, async (route) => {
    expect(route.request().postDataJSON().taskId).toBe("owned");
    await route.fulfill({ json: { ...status, state: "Stopped", revision: Number(status.revision) + 1 } });
  });
  await nav.on();
  await nav.label("A").click();
  await expect(nav.id("panel")).toContainText("Live robot");
  const confirm = nav.id("confirm-live");
  await expect(nav.id("start")).toBeDisabled();
  await confirm.check();
  await expect(nav.id("start")).toBeEnabled();
  await nav.row("B").click();
  await expect(confirm).not.toBeChecked();
  await nav.noMotion();
  await confirm.check();
  await info.attach("live-confirmation", { body: await page.screenshot(), contentType: "image/png" });
  await nav.id("start").click();
  await expect(nav.id("status")).toContainText("Running");
  await expect(confirm).not.toBeChecked();
  await nav.id("cancel").click();
  await expect(nav.id("status")).toContainText("Stopped");
  expect(nav.count("tasks")).toBe(1);
  expect(await nav.targets()).toEqual([]);
});
