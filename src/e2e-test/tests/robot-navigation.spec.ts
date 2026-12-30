import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Locator, type Route } from "@playwright/test";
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

test("TC-E2E-NAV-037: navigate and stop through a session with SSH and WS ports both set to 10081", async ({ nav }) => {
  await nav.setTunnelPort(10081);
  const session = await nav.open("hold", true);
  expect(session.tunnel).toMatchObject({ remoteHost: "127.0.0.1", remotePort: 10081 });
  await nav.id("toggle").click();
  await expect(nav.row("A")).toBeVisible();
  await nav.noMotion();
  await nav.run();
  await nav.id("stage-stop").click();
  await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
  const calls = await nav.calls();
  expect(calls.filter((c) => c.type === "cancel").map((c) => c.behaviorId)).toEqual([
    calls.find((c) => c.type === "send")!.behaviorId,
  ]);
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
  const all = nav.check("all");
  const visibility = nav.id("map-points-toggle");
  expect(Math.abs((await center(all)).y - (await center(visibility)).y)).toBeLessThan(3);
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.click({ modifiers: ["Shift"] });
  await selection("BC");
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.click();
  await selection("ABC");
  await expect(all).toBeChecked();
  await all.press("Space");
  await selection("");
  await expect(all).not.toBeChecked();
  await expect(all).toHaveJSProperty("indeterminate", false);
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
  await nav.check("all").click();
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

test("TC-E2E-NAV-038: clear old navigation and stop alerts only after reconnecting to a restarted backend", async ({
  nav,
  page,
}) => {
  await nav.on("lost-stop");
  await nav.run();
  await nav.id("stage-stop").click();
  await expect(nav.id("stage-retry")).toBeEnabled();
  const old = await nav.status();
  expect(old.state).toBe("Unconfirmed");
  const calls = await nav.calls();
  const requests = nav.requests.filter((entry) => entry.startsWith("POST "));

  const reconnected = page.waitForResponse((response) => response.url().endsWith("/navigation/alerts"));
  await page.evaluate(() => (window as any).reconnectNavigation());
  await reconnected;
  await expect(nav.id("stage-retry")).toBeEnabled();

  await page.route("**/navigation/alerts", (route) => route.fulfill({ json: [] }));
  await page.route("**/navigation/status", (route) =>
    route.fulfill({
      json: {
        ...old,
        state: "Idle",
        revision: old.revision - 1,
        taskId: null,
        target: null,
        reason: null,
        errorCode: null,
      },
    }),
  );
  await page.evaluate((instanceId) => (window as any).reconnectNavigation(instanceId), randomUUID());
  await expect(nav.id("status")).toContainText("No active task");
  await expect(nav.id("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry stop" })).toHaveCount(0);
  expect(nav.requests.filter((entry) => entry.startsWith("POST "))).toEqual(requests);
  expect((await nav.calls()).filter((call) => call.type === "send" || call.type === "cancel")).toEqual(
    calls.filter((call) => call.type === "send" || call.type === "cancel"),
  );
});

test("TC-E2E-NAV-039: recover the global alert stream after a silent proxy and a failed reconnect", async ({
  nav,
  page,
}) => {
  await nav.on("lost-stop");
  await nav.run();
  await nav.id("stage-stop").click();
  await expect(nav.id("stage-retry")).toBeEnabled();
  await nav.rv("back").click();
  const alert = nav.id("alert").filter({ hasText: nav.robot });
  await expect(alert).toBeVisible();
  const writes = () => nav.requests.filter((entry) => entry.startsWith("POST "));
  const before = writes();

  await page.route("**/navigation/alerts", (route) => route.fulfill({ json: [] }));
  const instanceId = randomUUID();
  let attempts = 0;
  await page.route("**/api/sse", (route) => {
    if (++attempts === 1) return route.fulfill({ status: 500 });
    return route.fulfill({
      contentType: "text/event-stream",
      body: `event: connected\ndata: ${JSON.stringify({ instanceId, heartbeatMs: 5000 })}\n\n`,
    });
  });
  const failed = page.waitForResponse((response) => response.url().endsWith("/api/sse") && response.status() === 500, {
    timeout: 25_000,
  });
  await page.evaluate(() => {
    (window as any).dropNavigationPings = true;
  });
  await failed;
  await expect(alert).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(nav.id("retry")).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(writes()).toEqual(before);
});

test("TC-E2E-NAV-040: discard a stop response after page exit and backend restart", async ({ nav, page }) => {
  await nav.on();
  await nav.run();
  const old = await nav.status();
  let capture!: (route: Route) => void;
  const pending = new Promise<Route>((resolve) => {
    capture = resolve;
  });
  await page.route("**/navigation/stop", capture);
  await nav.id("stage-stop").click();
  const stop = await pending;
  await nav.rv("back").click();
  await expect(nav.rv(`button-${nav.robot}`)).toBeVisible();

  await page.route("**/navigation/alerts", (route) => route.fulfill({ json: [] }));
  const reconnected = page.waitForResponse("**/navigation/alerts");
  await page.evaluate((id) => (window as any).reconnectNavigation(id), randomUUID());
  await reconnected;
  const delivered = page.waitForResponse("**/navigation/stop");
  await stop.fulfill({ json: { ...old, state: "Unconfirmed", revision: old.revision + 1 } });
  await (await delivered).finished();
  const fresh = { ...old, taskId: randomUUID(), state: "Unconfirmed", revision: 1 };
  await page.evaluate((data) => (window as any).lateStatus(data), JSON.stringify(fresh));
  await expect(nav.id("alert").filter({ hasText: nav.robot })).toHaveCount(1);
  await page.evaluate(
    (data) => (window as any).lateStatus(data),
    JSON.stringify({ ...fresh, state: "Stopped", revision: 2 }),
  );
  await expect(nav.id("alert")).toHaveCount(0);
  expect(nav.count("stop")).toBe(1);
  expect(nav.count("verify")).toBe(0);
});

test("TC-E2E-NAV-041: retain a lost revoke through repeated reconnects until the matching task ends", async ({
  nav,
  page,
}) => {
  await nav.on();
  await nav.row("A").click();
  let capture!: (route: Route) => void;
  const pending = new Promise<Route>((resolve) => {
    capture = resolve;
  });
  await page.route("**/navigation/tasks", capture);
  await page.route("**/navigation/revoke", (route) => route.abort());
  await nav.id("start").click();
  const submission = await pending;
  const { requestId } = submission.request().postDataJSON();
  await nav.id("toggle").click();
  const alert = nav.id("alert").filter({ hasText: nav.robot });
  await expect(alert).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const reconnected = page.waitForResponse("**/navigation/alerts");
    await page.evaluate(() => (window as any).reconnectNavigation());
    await (await reconnected).finished();
    await expect(alert).toBeVisible();
  }
  await submission.continue();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  expect((await nav.status()).taskRequestId).toBe(requestId);
  await expect(alert).toBeVisible();
  await nav.simulate("result", { errorCode: 0 });
  await expect(alert).toHaveCount(0);
  expect(nav.count("tasks")).toBe(1);
  expect(nav.count("revoke")).toBe(1);
  expect(nav.count("verify")).toBe(0);
  expect(nav.count("stop")).toBe(0);
});

test("TC-E2E-NAV-008: retain a complete 1001-point snapshot when refresh fails", async ({ nav }) => {
  await nav.on("partial-refresh");
  const list = nav.id("list");
  await expect(list).toHaveCSS("height", "200px");
  await expect(list.getByRole("checkbox")).toHaveCount(1001);
  await nav.check("all").check();
  await expect(nav.check("P1001")).toBeChecked();
  await nav.check("all").uncheck();
  await expect(nav.check("P1001")).not.toBeChecked();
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
    // Measure the positioned box independently of the name button's font metrics.
    const labelBox = nav.id("map-label-M2:A");
    const before = await center(labelBox);
    const mid = await center(canvas);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 48, mid.y - 60, { steps: 4 });
    await page.mouse.up();
    await aligned();
    const panned = await center(labelBox);
    expect(Math.hypot(before.x - panned.x, before.y - panned.y)).toBeGreaterThan(30);
    await nav.check("B").check();
    await aligned();
    expect(await center(labelBox)).toEqual(panned);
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

test("TC-E2E-NAV-042: hide map point markers and labels without changing the navigation task", async ({
  nav,
  page,
}, info) => {
  await nav.on();
  await nav.run();
  await nav.check("B").check();
  await expect(nav.label("A")).toBeVisible();
  const settings = page.getByRole("switch", { name: "Show points on map" });
  await expect(settings).toHaveAttribute("aria-checked", "true");
  const { taskId } = await nav.status();
  const pointReads = nav.count("points");
  const writes = () => nav.requests.filter((entry) => entry.startsWith("POST "));
  const before = writes();

  await settings.press("Space");
  await expect(settings).toHaveAttribute("aria-checked", "false");
  await expect(nav.id("map-layer")).toHaveCount(0);
  await expect(nav.label("A")).toHaveCount(0);
  await expect(nav.row("A")).toHaveAttribute("aria-pressed", "true");
  await expect(nav.check("B")).toBeChecked();
  await nav.check("all").click();
  await expect(nav.check("C")).toBeChecked();
  await expect(settings).toHaveAttribute("aria-checked", "false");
  await expect(nav.id("map-layer")).toHaveCount(0);
  await expect(nav.id("stage-stop")).toBeEnabled();
  await expect(nav.id("start")).toBeEnabled();
  await expect(page.locator("#layer-robot")).toBeChecked();
  await expect(page.locator("#layer-global_map")).toBeChecked();
  expect(await nav.status()).toMatchObject({ taskId, state: "Running" });
  await info.attach("map-points-off", { body: await page.screenshot(), contentType: "image/png" });

  await settings.click();
  await expect(settings).toHaveAttribute("aria-checked", "true");
  await expect(nav.label("A")).toBeVisible();
  await expect(nav.check("B")).toBeChecked();
  await info.attach("map-points-on", { body: await page.screenshot(), contentType: "image/png" });
  expect(nav.count("points")).toBe(pointReads);
  expect(writes()).toEqual(before);
  expect(await nav.status()).toMatchObject({ taskId, state: "Running" });
  await nav.id("stage-stop").click();
  await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
});

test("TC-E2E-NAV-043: remove clustered points from the preserved WebGL frame and downloaded PNG", async ({
  nav,
  page,
}, info) => {
  await nav.open("overlap");
  const canvas = page.getByTestId("scene-canvas");
  const frame = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const screenshot = async (name: string) => {
    const download = page.waitForEvent("download");
    await nav.tool("Screenshot").click();
    const data = await readFile(await (await download).path());
    await info.attach(name, { body: data, contentType: "image/png" });
    return data;
  };

  // The simulator holds the pose and map fixed, so the same browser produces identical PNGs.
  const reference = await screenshot("before-navigation");
  const background = await frame();
  await nav.id("toggle").click();
  await nav.check("B").check();
  await nav.row("C").click();
  await nav.id("map-cluster").click();
  await expect(nav.id("map-cluster")).toHaveAttribute("aria-expanded", "true");
  expect((await screenshot("with-cluster")).equals(reference)).toBe(false);
  expect((await frame()) === background).toBe(false);

  // Sample immediately after the React commit, before any animation frame or export can repaint.
  const hiddenFrame = await nav.id("map-points-toggle").evaluate(async (toggle: HTMLButtonElement) => {
    toggle.click();
    await Promise.resolve();
    return document.querySelector<HTMLCanvasElement>('[data-testid="scene-canvas"]')!.toDataURL();
  });
  await expect(nav.id("map-layer")).toHaveCount(0);
  expect((await screenshot("hidden-points")).equals(reference)).toBe(true);
  expect(hiddenFrame === background).toBe(true);
  const refresh = page.waitForResponse((response) => response.url().endsWith("/navigation/points"));
  await nav.id("refresh").click();
  await refresh;
  await expect(nav.id("map-points-toggle")).toHaveAttribute("aria-checked", "false");
  await expect(nav.id("map-layer")).toHaveCount(0);
  await nav.id("map-points-toggle").click();
  await expect(nav.id("map-cluster")).toHaveAttribute("aria-expanded", "false");
  await nav.noMotion();
});

test("TC-E2E-NAV-044: advance a loop and stop the current target while map points are hidden", async ({ nav }) => {
  await nav.on();
  await nav.id("mode-loop").click();
  await nav.check("A").check();
  await nav.check("C").check();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  const { taskId } = await nav.status();
  const toggle = nav.id("map-points-toggle");
  await toggle.click();
  await nav.simulate("result", { errorCode: 0 });
  await expect.poll(() => nav.targets()).toEqual(["A", "C"]);
  await expect(nav.id("status")).toContainText("Loop / C / Point 2 of 2");
  await expect(nav.id("map-layer")).toHaveCount(0);
  await toggle.click();
  await expect(nav.id("map-label-M2:C").locator(".target")).toBeVisible();
  await toggle.click();
  expect(await nav.status()).toMatchObject({ taskId, state: "Running" });
  expect(nav.count("tasks")).toBe(1);
  expect((await nav.calls()).filter((call) => call.type === "cancel")).toHaveLength(0);
  await nav.id("stage-stop").click();
  await expect(nav.id("status")).toContainText("Stopped");
  await expect(nav.id("map-layer")).toHaveCount(0);
  const calls = await nav.calls();
  expect(calls.filter((call) => call.type === "cancel").map((call) => call.behaviorId)).toEqual([
    calls.filter((call) => call.type === "send")[1].behaviorId,
  ]);
});

test("TC-E2E-NAV-013: retain the same task across disconnect and context changes", async ({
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
          expect(await nav.status()).toMatchObject({ state: "Running", taskId: old.taskId });
          expect((await nav.calls()).filter((c) => c.type === "cancel")).toHaveLength(0);
          if (action === "switch") {
            await expect(nav.id("stage-stop")).toBeDisabled();
            await page.getByRole("button", { name: "Switch solution" }).click();
            await page
              .getByRole("dialog", { name: "Switch Solution" })
              .getByText("Navigation E2E", { exact: true })
              .click();
            await nav.rv(`button-${nav.robot}`).click();
            await nav.connected();
          }
          await expect(nav.id("toggle")).toHaveAttribute("aria-checked", "false");
          await expect(nav.id("stage-stop")).toBeEnabled();
          expect(nav.count("revoke")).toBe(0);
          await nav.id("stage-stop").click();
          await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
          const calls = await nav.calls();
          expect(calls.filter((c) => c.type === "cancel").map((c) => c.behaviorId)).toEqual([
            calls.find((c) => c.type === "send")!.behaviorId,
          ]);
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
  await nav.id("retries").fill("0");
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

test("TC-E2E-NAV-018: live motion requires a registered session and a manual start only", async ({
  nav,
  page,
}, info) => {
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
    expect(body).not.toHaveProperty("confirmLiveMotion");
    expect(body).toMatchObject({ retryCount: 3, visualizationPageInstanceId: visual, pointIds: ["M2:B"] });
    status = {
      ...status,
      state: "Running",
      revision: Number(status.revision) + 1,
      taskId: "owned",
      vectorId: "M2",
      mapRevision: "v7",
      canControl: true,
    };
    await route.fulfill({ status: 202, json: status });
  });
  await page.route(/\/navigation\/stop$/, async (route) => {
    expect(route.request().postDataJSON().taskId).toBe("owned");
    await route.fulfill({ json: { ...status, state: "Stopped", revision: Number(status.revision) + 1 } });
  });
  await nav.on();
  await nav.label("A").click();
  await expect(nav.id("panel")).toContainText("Live robot");
  await expect(nav.id("confirm-live")).toHaveCount(0);
  await expect(nav.id("start")).toBeEnabled();
  await nav.row("B").click();
  await nav.noMotion();
  await info.attach("live-start", { body: await page.screenshot(), contentType: "image/png" });
  await nav.id("start").click();
  await expect(nav.id("status")).toContainText("Running");
  await expect(nav.id("confirm-live")).toHaveCount(0);
  await nav.id("cancel").click();
  await expect(nav.id("status")).toContainText("Stopped");
  expect(nav.count("tasks")).toBe(1);
  expect(await nav.targets()).toEqual([]);
});

test("TC-E2E-NAV-031: advance loop and random tasks while away and stop from the reopened page", async ({
  nav,
  page,
}) => {
  for (const mode of ["loop", "random"]) {
    await nav.on();
    await nav.id("mode-" + mode).click();
    await nav.check("A").check();
    await nav.check("B").check();
    await nav.id("start").click();
    await expect(nav.id("status")).toContainText("Running");
    const old = await nav.status();
    expect(old).toMatchObject({ mode, count: 2, index: 1 });
    const count = nav.count("tasks");
    await nav.rv("back").click();
    await expect(nav.rv("page")).toHaveCount(0);
    if (mode === "loop") await page.waitForTimeout(8500);
    expect(await nav.status()).toMatchObject({ taskId: old.taskId, state: "Running", index: 1 });
    await nav.simulate("result", { errorCode: 0 });
    await expect
      .poll(async () => {
        const { state, index, reason } = await nav.status();
        return { state, index, reason };
      })
      .toEqual({ state: "Running", index: 2, reason: null });
    expect(await nav.targets()).toHaveLength(2);
    const next = await nav.status();
    expect(next).toMatchObject({ taskId: old.taskId, state: "Running", index: 2 });
    await nav.rv(`button-${nav.robot}`).click();
    await expect(page.locator(".nav-stage")).toContainText("Point 2 of 2");
    await expect(page.locator(".nav-stage")).toContainText(next.target.name);
    await expect(nav.id("stage-stop")).toBeEnabled();
    expect(nav.count("tasks")).toBe(count);
    expect(nav.count("heartbeat")).toBe(0);
    expect(nav.count("revoke")).toBe(0);
    if (mode === "loop") await nav.id("stage-stop").click();
    else {
      await nav.connected();
      await nav.id("toggle").click();
      await expect(nav.id("status")).toContainText("Running");
      await nav.id("toggle").click();
    }
    await expect.poll(async () => (await nav.status()).state).toBe("Stopped");
    expect((await nav.calls()).filter((c) => c.type === "cancel")).toHaveLength(1);
    await nav.rv("back").click();
  }
});

const retryable = { errorCode: 9000, message: "Timed out waiting for global CSpace" };
const library = (page: import("@playwright/test").Page) => page.getByTestId("site-objects");
const arrival = (page: import("@playwright/test").Page, point: string) =>
  page.getByLabel("On arrival at " + point, { exact: true });

test("TC-E2E-NAV-019: bound retries and preserve the final failure", async ({ nav, page }) => {
  await nav.on();
  await nav.row("A").click();
  const retries = nav.id("retries");
  await expect(retries).toHaveValue("3");
  for (const invalid of ["", "-1", "0.5", "11"]) {
    await retries.fill(invalid);
    await expect(nav.id("start")).toBeDisabled();
  }
  for (const valid of ["10", "0", "3"]) {
    await retries.fill(valid);
    await expect(nav.id("start")).toBeEnabled();
  }
  await nav.id("start").click();
  for (let i = 1; i <= 4; i++) {
    await expect.poll(async () => (await nav.targets()).length).toBe(i);
    await nav.simulate("result", { ...retryable, message: "cannot found path, route index: " + i });
    if (i < 4) await expect(nav.id("status")).toContainText(`Retry ${i} of 3`);
  }
  await expect(nav.id("status")).toContainText("Attempt 4 of 4");
  await expect(page.locator(".nav-stage")).toContainText("route index: 4");
  await nav.id("status").locator("summary").click();
  await expect(nav.id("status").locator("details")).toContainText("route index: 1");
  expect(await nav.targets()).toEqual(["A", "A", "A", "A"]);
});

test("TC-E2E-NAV-020: each loop visit has its own retry budget and arrival action", async ({ nav, page }) => {
  await nav.on();
  await arrival(page, "B").selectOption("builtin:bbc");
  await nav.id("mode-loop").click();
  await nav.id("rounds").fill("2");
  await nav.check("all").check();
  await nav.id("start").click();
  await nav.id("retries").fill("0");
  const order = "ABBCABBBB";
  for (let i = 0; i < order.length; i++) {
    await expect.poll(async () => (await nav.targets()).length).toBe(i + 1);
    await nav.simulate("result", i === 1 || i >= 5 ? retryable : { errorCode: 0 });
  }
  await expect(nav.id("status")).toContainText("Round 2 of 2");
  await expect(nav.id("status")).toContainText("Failed");
  expect(await nav.targets()).toEqual([...order]);
  expect((await nav.calls()).filter((c) => c.type === "setCarrier")).toHaveLength(1);
});

test("TC-E2E-NAV-021: random retries keep order and Stop cancels the timer", async ({ nav }) => {
  await nav.on();
  await nav.id("mode-random").click();
  await nav.check("all").check();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["C"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect.poll(() => nav.targets()).toEqual(["C", "A"]);
  await nav.simulate("result", retryable);
  await expect.poll(() => nav.targets()).toEqual(["C", "A", "A"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect.poll(() => nav.targets()).toEqual(["C", "A", "A", "B"]);
  await nav.simulate("result", retryable);
  await expect(nav.id("status")).toContainText("Retrying");
  await nav.id("stage-stop").click();
  await expect(nav.id("status")).toContainText("Stopped");
  await new Promise((resolve) => setTimeout(resolve, 1200));
  expect(await nav.targets()).toHaveLength(4);
});

test("TC-E2E-NAV-022: failed prechecks and redacted errors never restart", async ({ nav }) => {
  await nav.on();
  await nav.run();
  await nav.simulate("result", { errorCode: 9000, message: "ASSISTED_TELEOPS_ACTIVE" });
  await expect(nav.id("status")).toContainText("Assisted teleoperation is active");
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toHaveLength(2);
  await nav.simulate("result", { errorCode: 9000, message: "<script>token=private</script>" });
  await expect(nav.id("status")).toContainText("Device did not provide");
  await expect(nav.id("status")).not.toContainText("private");
  await expect(nav.id("status")).toContainText("Failed");
});

test("TC-E2E-NAV-023: independent arrow panel, keyboard, filters and responsive sheet", async ({ nav, page }, info) => {
  await nav.open();
  const panel = library(page),
    toggle = panel.getByRole("button", { name: "Carriers & facilities" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.press("Enter");
  await expect(panel.getByRole("switch")).toHaveCount(0);
  await expect(panel.getByRole("img", { name: "Built-in" })).toHaveCount(9);
  const builtins = panel.locator(".object-row").filter({ has: page.getByRole("img", { name: "Built-in" }) });
  await expect(builtins.getByRole("button", { name: /^View details for / })).toHaveCount(9);
  await expect(builtins.getByRole("button", { name: /^Delete / })).toHaveCount(0);
  await expect(builtins.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await panel.locator('.object-select[title="bbc"]').click();
  const view = panel.getByRole("button", { name: "View details for cart", exact: true });
  await view.press("Enter");
  const details = page.getByRole("dialog", { name: "Object details" });
  await expect(details).toContainText("Carrier · Built-in");
  await expect(details.locator("dt")).toHaveText([
    "Perception · WKT",
    "Footprint · WKT",
    "Type name",
    "Install point · WKT",
    "Kinematics · JSON",
  ]);
  await expect(details.locator("dd").nth(0)).toContainText("MULTIPOLYGON");
  await expect(details.locator("dd").nth(1)).toContainText("POLYGON");
  await expect(details.locator("dd").nth(2)).toHaveText("cart");
  await expect(details.locator("dd").nth(3)).toHaveText("POINT(0.0 0.0)");
  await expect(details.locator("dd").nth(4)).toHaveText("Not provided");
  await expect(details.locator("[data-layer=install-point]")).toHaveCount(1);
  await expect(details.locator("[data-layer=perception]")).toHaveCount(4);
  await expect(details.locator("[data-layer=footprint]")).toHaveCount(1);
  await expect(details.locator("input, textarea, select, button[type=submit]")).toHaveCount(0);
  await details.screenshot({ path: info.outputPath("builtin-details.png") });
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await expect(panel.locator('.object-select[title="bbc"]')).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "View details for Empty" }).click();
  await expect(details.locator("dd")).toHaveText(["Not provided", "Not provided", "Not provided"]);
  await expect(details).toContainText("No geometry provided");
  await details.getByRole("button", { name: "Done" }).click();
  for (const kind of ["charger", "carrier", "gate", "elevator", "other"]) {
    await panel.getByLabel("Filter objects").selectOption(kind);
    await expect(panel.getByRole("img", { name: "Built-in" })).toHaveCount(
      kind === "charger" ? 1 : kind === "carrier" ? 8 : 0,
    );
  }
  expect(nav.count("points")).toBe(0);
  await toggle.press("Space");
  await nav.id("toggle").click();
  await toggle.click();
  await expect(nav.row("A")).toBeVisible();
  await nav.noMotion();
  await page.setViewportSize({ width: 320, height: 800 });
  await nav.rv("panels").click();
  await page.getByRole("button", { name: /Inspector/ }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await panel.getByLabel("Filter objects").selectOption("charger");
  await panel.getByRole("button", { name: "View details for charger" }).click();
  await expect(details.locator("[data-layer=perception]")).toHaveCount(1);
  await expect(details.locator("dd").nth(0)).toContainText("LINESTRING");
  await expect(details.locator("dd").nth(1)).toHaveText("Not provided");
  expect(await details.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await details.getByRole("button", { name: "Done" }).click();
  await panel.getByText("Add object").click();
  const add = page.getByRole("dialog", { name: "Add object" });
  await add.getByLabel("Type", { exact: true }).selectOption("carrier");
  await add.getByLabel("Type name").selectOption("trailer");
  await add.getByText("Insert template").click();
  await expect(add.getByRole("alert")).toContainText("Pivotal X");
  expect(await add.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await add.getByText("Cancel").click();
  await nav.noMotion();
  expect((await nav.calls()).some((c) => c.type === "setCarrier")).toBe(false);
});

test("TC-E2E-NAV-024: require unique names and a type, preserve optional fields", async ({ nav, page }) => {
  await nav.open();
  const panel = library(page);
  await panel.getByText("Carriers & facilities").click();
  await panel.getByText("Add object").click();
  const dialog = page.getByRole("dialog", { name: "Add object" });
  const save = dialog.getByText("Save object");
  const checkAlignment = async () => {
    const nameBox = (await dialog.getByLabel("Name").boundingBox())!;
    const typeBox = (await dialog.getByLabel("Type").boundingBox())!;
    expect(typeBox.y).toBe(nameBox.y);
    expect(typeBox.height).toBe(nameBox.height);
  };
  await expect(save).toBeDisabled();
  await checkAlignment();
  await dialog.getByLabel("Name").fill(" eMpTy ");
  await dialog.getByLabel("Type").selectOption("gate");
  await expect(dialog.getByRole("alert")).toContainText("already in use");
  await checkAlignment();
  await expect(save).toBeDisabled();
  const name = "Gate-" + randomUUID();
  await dialog.getByLabel("Name").fill(name);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.locator(".object-rows")).toContainText(name);
  await nav.noMotion();
});

test("TC-E2E-NAV-025: render independent WKT layers and invalidate an open ring", async ({ nav, page }, info) => {
  await nav.open();
  await library(page).getByText("Carriers & facilities").click();
  await library(page).getByText("Add object").click();
  const dialog = page.getByRole("dialog", { name: "Add object" });
  const name = "Assembly-" + randomUUID();
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Type").selectOption("carrier");
  const wkt =
    "MULTIPOLYGON (((-0.5 -0.4,-0.4 -0.4,-0.4 -0.3,-0.5 -0.3,-0.5 -0.4)),((0.4 -0.4,0.5 -0.4,0.5 -0.3,0.4 -0.3,0.4 -0.4)),((0.4 0.3,0.5 0.3,0.5 0.4,0.4 0.4,0.4 0.3)),((-0.5 0.3,-0.4 0.3,-0.4 0.4,-0.5 0.4,-0.5 0.3)))";
  await dialog.getByLabel("Footprint").fill("POLYGON ((-0.6 -0.5,0.6 -0.5,0.6 0.5,-0.6 0.5,-0.6 -0.5))");
  await dialog.getByLabel("Perception").fill(wkt);
  await dialog.getByLabel("Type name").selectOption("cart");
  await dialog.getByLabel("Install point").fill("POINT (0 0)");
  await expect(dialog.locator("[data-layer=install-point]")).toHaveCount(1);
  await expect(dialog.getByLabel("Kinematics")).toHaveValue("");
  await expect(dialog.locator("[data-layer=perception]")).toHaveCount(4);
  await expect(dialog).toContainText("Width 1.20 m · Height 1.00 m");
  await info.attach("object-preview", { body: await page.screenshot(), contentType: "image/png" });
  await dialog.screenshot({ path: info.outputPath("add-object.png") });
  await dialog.getByLabel("Perception").fill(wkt.replace("0.3)))", "0.2)))"));
  await expect(dialog.getByRole("alert")).toContainText("Ring 4");
  await expect(dialog.locator("[data-layer=perception]")).toHaveCount(0);
  await expect(dialog.locator("[data-layer=footprint]")).toHaveCount(1);
  await expect(dialog.getByText("Save object")).toBeDisabled();
  await dialog.getByLabel("Perception").fill(wkt);
  await dialog.getByText("Save object").click();
  await expect(dialog).toHaveCount(0);
  await expect(library(page).getByText("Set carrier", { exact: true })).toBeEnabled();
  const view = library(page).getByRole("button", { name: "View details for " + name });
  await view.click();
  const details = page.getByRole("dialog", { name: "Object details" });
  await expect(details).toContainText("Carrier · Custom");
  await expect(details.locator("dd").first()).toHaveText(wkt);
  await expect(details.locator("[data-layer=footprint]")).toHaveCount(1);
  await details.getByRole("button", { name: "Done" }).click();
  await nav.noMotion();
});

test("TC-E2E-NAV-026: built-in and linked objects survive deletion attempts", async ({ nav, page }, info) => {
  await nav.on();
  const panel = library(page);
  await panel.getByText("Carriers & facilities").click();
  await panel.locator(".object-rows button").filter({ hasText: "Empty" }).click();
  await expect(panel.getByRole("button", { name: "Delete Empty" })).toHaveCount(0);
  await panel.getByText("Add object").click();
  const dialog = page.getByRole("dialog", { name: "Add object" });
  const name = "Lift-" + randomUUID();
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Type").selectOption("elevator");
  await dialog.getByText("Save object").click();
  await arrival(page, "A").selectOption({ label: name + " · elevator" });
  const del = panel.getByRole("button", { name: "Delete " + name });
  await expect(
    panel.locator(".object-row").filter({ hasText: name }).getByRole("img", { name: "Custom" }),
  ).toBeVisible();
  await expect(del).toBeDisabled();
  await arrival(page, "A").selectOption("");
  await expect(del).toBeEnabled();
  await panel.locator('.object-select[title="cart"]').click();
  await del.scrollIntoViewIfNeeded();
  await panel.locator(".object-rows").screenshot({ path: info.outputPath("object-rows.png") });
  await del.click();
  await expect(panel.getByRole("alert")).toContainText(name);
  await panel.getByText("Cancel", { exact: true }).click();
  await expect(panel.locator('.object-select[title="cart"]')).toHaveAttribute("aria-pressed", "true");
  await del.click();
  await panel.getByText("Delete object", { exact: true }).click();
  await expect(panel).not.toContainText(name);
  await nav.noMotion();
});

test("TC-E2E-NAV-027: manual set and clear report acceptance separately", async ({ nav, page }) => {
  await nav.open();
  const panel = library(page);
  await panel.getByText("Carriers & facilities").click();
  await panel.locator(".object-rows button").filter({ hasText: "charger" }).click();
  await expect(panel.getByText("Set carrier", { exact: true })).toBeDisabled();
  await panel.locator(".object-rows button").filter({ hasText: "bbc" }).click();
  await panel.getByText("Set carrier", { exact: true }).click();
  await expect(panel).toContainText("Set bbc · accepted");
  await panel.getByText("Clear carrier", { exact: true }).click();
  await expect(panel).toContainText("Clear carrier · accepted");
  await expect(panel).toContainText("Observed shape · Unknown");
  const writes = (await nav.calls()).filter((c) => c.type === "setCarrier");
  expect(writes.map((c) => JSON.parse(c.payload!).type)).toEqual(["cubic", "empty"]);
  expect(nav.count("points")).toBe(0);
});

test("TC-E2E-NAV-028: changing a binding does not select, navigate or write", async ({ nav, page }) => {
  await nav.on();
  await nav.row("B").click();
  const a = arrival(page, "A");
  for (const id of ["builtin:charger", "builtin:empty", "builtin:trailer", ""]) {
    await a.selectOption(id);
    await expect(a).toHaveValue(id);
    await expect(a).toBeEnabled();
    await nav.id("refresh").click();
    await expect(a).toBeEnabled();
    await expect(a).toHaveValue(id);
  }
  await expect(nav.row("B")).toHaveAttribute("aria-pressed", "true");
  await expect(nav.check("A")).not.toBeChecked();
  await nav.noMotion();
  expect((await nav.calls()).some((c) => c.type === "setCarrier")).toBe(false);
});

test("TC-E2E-NAV-029: apply on arrival only and clear after the final point", async ({ nav, page }) => {
  await nav.on();
  for (const [point, id] of [
    ["A", "bbc"],
    ["C", "empty"],
  ]) {
    await arrival(page, point).selectOption("builtin:" + id);
    await expect(arrival(page, point)).toHaveValue("builtin:" + id);
  }
  await nav.check("all").check();
  await nav.id("mode-loop").click();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  await nav.simulate("result", retryable);
  await expect.poll(() => nav.targets()).toEqual(["A", "A"]);
  for (let length = 2; length <= 4; length++) {
    await expect.poll(() => nav.targets()).toHaveLength(length);
    await nav.simulate("result", { errorCode: 0 });
  }
  await expect(nav.id("status")).toContainText("Completed");
  await expect(nav.id("status")).toContainText("Empty accepted");
  const actions = (await nav.calls()).flatMap((c) =>
    c.type === "send" ? [c.target!.name] : c.type === "setCarrier" ? [JSON.parse(c.payload!).name] : [],
  );
  expect(actions).toEqual(["A", "A", "bbc", "B", "C", "empty"]);
});

test("TC-E2E-NAV-030: rejected and uncertain writes do not repeat navigation", async ({ nav, page }) => {
  await nav.on();
  await arrival(page, "A").selectOption("builtin:lazada");
  await nav.simulate("carrier", { outcome: "reject" });
  await nav.run();
  await arrival(page, "A").selectOption("builtin:empty");
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("Rejected by simulator");
  expect(JSON.parse((await nav.calls()).find((c) => c.type === "setCarrier")!.payload!).name).toBe("lazada");
  await nav.simulate("carrier", { outcome: "unknown" });
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toHaveLength(2);
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("unconfirmed");
  await expect(nav.id("start")).toBeDisabled();
  expect(await nav.targets()).toEqual(["A", "A"]);
});

test("TC-E2E-NAV-032: pick up a cart, retry only docking, then lower and detach", async ({ nav, page }) => {
  await nav.on();
  await arrival(page, "A").selectOption("builtin:cart");
  await arrival(page, "B").selectOption("builtin:empty");
  await nav.check("A").check();
  await nav.check("B").check();
  await nav.id("mode-loop").click();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("Dock");
  await nav.simulate("result", { errorCode: 5, message: "Failed to detect dock" });
  await expect(nav.id("status")).toContainText("Retry 1 of 3");
  await expect.poll(async () => (await nav.calls()).filter((c) => c.type === "action")).toHaveLength(2);
  const attempts = (await nav.calls()).filter((c) => c.action?.kind === "dock_to_cage");
  expect(attempts[1].action!.referenceRoute).toBe(attempts[0].action!.referenceRoute);
  const dock = JSON.parse(attempts[0].action!.referenceRoute!).features;
  expect(dock[0].geometry.coordinates).toEqual([
    [0.25, -2.5],
    [1.25, -2.5],
  ]);
  expect(dock.at(-1).properties.LocationYamlExporterGenID).toBe("A");
  for (const phase of ["Dock", "Lift", "Navigate", "Unlift", "Undock"]) {
    await expect.poll(async () => (await nav.status()).phase).toBe(phase);
    await expect.poll(async () => (await nav.status()).state).toBe("Running");
    await nav.simulate("result", { errorCode: 0 });
  }
  await expect(nav.id("status")).toContainText("Completed");
  const sequence = (await nav.calls()).flatMap((c) =>
    c.action
      ? [c.action.direction ?? c.action.kind]
      : c.type === "send"
        ? [c.target!.name]
        : c.type === "setCarrier"
          ? [JSON.parse(c.payload!).name]
          : [],
  );
  expect(sequence).toEqual([
    "A",
    "dock_to_cage",
    "dock_to_cage",
    "TOP",
    "cart",
    "B",
    "BOTTOM",
    "empty",
    "undock_from_cage",
  ]);
});

test("TC-E2E-NAV-033: dock to charge and verify departure before navigating", async ({ nav, page }) => {
  await nav.on();
  await arrival(page, "B").selectOption("builtin:charger");
  await nav.check("B").check();
  await nav.check("C").check();
  await nav.id("mode-loop").click();
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["B"]);
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("Dock to charge");
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("Undock from charge");
  expect(await nav.targets()).toEqual(["B"]);
  const calls = await nav.calls();
  const navigation = JSON.parse(calls.find((c) => c.type === "send")!.route!).features;
  const charge = calls.find((c) => c.action?.kind === "dock_to_charger")!.action!;
  const dock = JSON.parse(charge.referenceRoute!).features;
  expect(navigation[0].geometry.coordinates.at(-1)).toEqual([5, 4]);
  expect(dock[0].geometry.coordinates).toEqual([
    [5, 4],
    [6, 4],
  ]);
  expect(dock.at(-1).properties.LocationYamlExporterGenID).toBe("B");
  expect(calls.at(-1)!.action?.referenceRoute).toBeUndefined();
  expect(6 - calls.filter((c) => c.type === "pose").at(-1)!.pose!.x).toBeCloseTo(0.84);
  const beforeDepartureResult = calls.length;
  await nav.simulate("result", { errorCode: 0 });
  await expect.poll(() => nav.targets()).toEqual(["B", "C"]);
  const afterDeparture = (await nav.calls()).slice(beforeDepartureResult);
  expect(afterDeparture.map((call) => call.type)).toEqual(["result", "pose", "pose", "plan", "send"]);
  expect(6 - afterDeparture[1].pose!.x).toBeCloseTo(1.94);
  await nav.id("stage-stop").click();
  await expect(nav.id("status")).toContainText("Stopped");
  expect((await nav.calls()).filter((c) => c.type === "setCarrier")).toHaveLength(0);
});

test("TC-E2E-NAV-034: docking has three independent retries and keeps the last failure", async ({ nav, page }) => {
  await nav.on();
  await arrival(page, "A").selectOption("builtin:cart2");
  await nav.id("retries").fill("0");
  await nav.run();
  await nav.simulate("result", { errorCode: 0 });
  for (let i = 1; i <= 4; i++) {
    await expect
      .poll(async () => (await nav.calls()).filter((c) => c.type === "action"), { timeout: 8000 })
      .toHaveLength(i);
    await nav.simulate("result", { errorCode: 5, message: "Dock detection failure " + i });
  }
  await expect(nav.id("status")).toContainText("Failed");
  await expect(nav.id("status")).toContainText("Dock detection failure 4");
  await expect(nav.id("status")).toContainText("Attempt 4 of 4");
  expect(await nav.targets()).toEqual(["A"]);
  expect((await nav.calls()).some((c) => c.type === "setCarrier" || c.action?.kind === "lift")).toBe(false);
});

const trailerOutline = "POLYGON((-0.435 0.385,-0.435 -0.385,-1.435 -0.385,-1.435 0.385,-0.435 0.385))";
const trailerModel = {
  model: "1dof_uncontraint_trailer",
  pivotal_point: "POINT(-0.315 0.0)",
  rear_wheel_center: "POINT(-1.254 0.0)",
};

test("TC-E2E-NAV-035: conditional required fields, independent WKT and optional kinematics", async ({ nav, page }) => {
  await nav.on();
  const panel = library(page);
  await panel.getByText("Carriers & facilities").click();
  await panel.getByText("Add object").click();
  const dialog = page.getByRole("dialog", { name: "Add object" });
  const type = dialog.getByLabel("Type", { exact: true });
  const subtype = dialog.getByLabel("Type name");
  const install = dialog.getByLabel("Install point");
  const footprint = dialog.getByLabel("Footprint");
  const kinematics = dialog.getByLabel("Kinematics");
  const save = dialog.getByText("Save object");
  const name = "Trailer-" + randomUUID();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await type.selectOption("carrier");
  for (const control of [subtype, install, footprint]) await expect(control).toHaveAttribute("required", "");
  await expect(dialog.getByLabel("Perception")).not.toHaveAttribute("required", "");
  await expect(kinematics).not.toHaveAttribute("required", "");
  await expect(save).toBeDisabled();
  await type.selectOption("charger");
  await expect(subtype).toHaveCount(0);
  await expect(install).toHaveCount(0);
  await expect(save).toBeEnabled();
  await type.selectOption("carrier");
  await footprint.fill("POINT (1 2)");
  await expect(dialog.getByRole("alert")).toContainText("POLYGON");
  await footprint.fill(trailerOutline);
  await expect(save).toBeDisabled();
  await install.fill("LINESTRING(0 0, 1 2)");
  await expect(dialog.getByRole("alert")).toContainText("POINT");
  await expect(dialog.locator("[data-layer=footprint]")).toHaveCount(1);
  await install.fill("POINT (0 0)");
  await expect(dialog.locator("[data-layer=install-point]")).toHaveCount(1);
  await expect(save).toBeDisabled();
  await subtype.selectOption("trailer");
  await expect(save).toBeEnabled();
  await install.clear();
  await expect(save).toBeDisabled();
  await install.fill("POINT (0 0)");
  await footprint.clear();
  await expect(save).toBeDisabled();
  await footprint.fill(trailerOutline);
  for (const input of ["[1]", '{"type":"trailer"}', JSON.stringify({ kinematics: trailerModel })]) {
    await kinematics.fill(input);
    await expect(dialog.getByRole("alert")).toContainText("inner JSON object");
    await expect(save).toBeDisabled();
  }
  await kinematics.fill("broken");
  await expect(dialog.getByRole("alert")).toContainText("valid JSON");
  await kinematics.clear();
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByText("Set carrier", { exact: true })).toBeDisabled();
  await arrival(page, "A").selectOption({ label: name + " · TRAILER KINEMATICS REQUIRED" });
  await nav.row("A").click();
  await expect(nav.id("start")).toBeDisabled();
  await expect(page.locator("#navigation-start-hint")).toContainText("TRAILER KINEMATICS REQUIRED");
  await nav.noMotion();
});

test("TC-E2E-NAV-036: edit a linked custom trailer, reuse the link and protect a running task", async ({
  nav,
  page,
}, info) => {
  await nav.on();
  const panel = library(page);
  await panel.getByText("Carriers & facilities").click();
  await panel.getByText("Add object").click();
  const add = page.getByRole("dialog", { name: "Add object" });
  const name = "Bay-" + randomUUID(),
    renamed = "T-" + randomUUID();
  await add.getByLabel("Name", { exact: true }).fill(name);
  await add.getByLabel("Type", { exact: true }).selectOption("carrier");
  await add.getByLabel("Type name").selectOption("trailer");
  await add.getByLabel("Install point").fill("POINT (0 0)");
  await add.getByLabel("Footprint").fill(trailerOutline);
  await add.getByText("Save object").click();
  const link = arrival(page, "A");
  await link.selectOption({ label: name + " · TRAILER KINEMATICS REQUIRED" });
  await expect(link).toHaveValue(/^[0-9a-f-]{36}$/);
  const id = await link.inputValue();
  await nav.row("A").click();
  const pencil = panel.getByRole("button", { name: "Edit " + name });
  const edit = page.getByRole("dialog", { name: "Edit object" });
  const save = edit.getByText("Save changes");
  await pencil.click();
  await expect(edit.getByLabel("Install point")).toHaveValue("POINT (0 0)");
  await expect(edit.getByLabel("Footprint")).toHaveValue(trailerOutline);
  await expect(edit.getByLabel("Type name")).toHaveValue("trailer");
  await edit.getByLabel("Name", { exact: true }).fill(" Empty ");
  await expect(save).toBeDisabled();
  await edit.getByText("Cancel").click();
  await expect(pencil).toBeFocused();
  await pencil.click();
  await expect(edit.getByLabel("Name", { exact: true })).toHaveValue(name);
  await edit.getByLabel("Name", { exact: true }).fill(renamed);
  await edit.getByLabel("Install point").fill("POINT(0.1 0)");
  await edit.getByText("Insert template").click();
  const json = edit.getByLabel("Kinematics");
  expect(JSON.parse(await json.inputValue())).toEqual({ ...trailerModel, pivotal_point: "", rear_wheel_center: "" });
  await expect(edit.getByRole("alert")).toContainText("Pivotal X");
  await json.fill(JSON.stringify(trailerModel, null, 2));
  await expect(save).toBeEnabled();
  await edit.screenshot({ path: info.outputPath("edit-trailer.png") });
  await save.click();
  await expect(edit).toHaveCount(0);
  await expect(link).toHaveValue(id);
  await expect(link.locator("option:checked")).toHaveText(renamed + " · Set carrier");
  await expect(nav.id("start")).toBeEnabled();
  await panel.getByRole("button", { name: "View details for " + renamed }).click();
  const details = page.getByRole("dialog", { name: "Object details" });
  expect(JSON.parse(await details.locator("dd").last().innerText())).toEqual(trailerModel);
  await details.getByText("Done").click();
  await nav.noMotion();
  expect((await nav.calls()).some((c) => c.type === "setCarrier")).toBe(false);
  await panel.getByRole("button", { name: "Set carrier", exact: true }).click();
  await expect(panel).toContainText("accepted");
  const payload = JSON.parse((await nav.calls()).find((c) => c.type === "setCarrier")!.payload!);
  expect(payload).toEqual({
    name: "studio-" + id + "-v2",
    type: "trailer",
    properties: {
      install_point: "POINT(0.1 0)",
      footprint: trailerOutline,
      kinematics: trailerModel,
    },
  });
  await nav.id("start").click();
  await expect.poll(() => nav.targets()).toEqual(["A"]);
  const busyEdit = panel.getByRole("button", { name: "Edit " + renamed });
  await expect(busyEdit).toBeDisabled();
  await expect(busyEdit).toHaveAttribute("title", /In use/);
  await expect(link.locator("option:checked")).toHaveText(renamed + " · Set carrier");
  await nav.simulate("result", { errorCode: 0 });
  await expect(nav.id("status")).toContainText("Completed");
  await expect(busyEdit).toBeEnabled();
  const writes = (await nav.calls()).filter((c) => c.type === "setCarrier");
  expect(writes).toHaveLength(2);
  expect(JSON.parse(writes[1].payload!)).toEqual(payload);
});
