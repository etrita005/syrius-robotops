import type { Page, WebSocketRoute } from "@playwright/test";
import { expectedSensors, instanceIds } from "../../frontend/src/components/robots/robotDiagnostics.js";
import {
  addRobotViaAPI, clickSidebarTab, createSolutionViaAPI, deleteSolutionViaAPI, expect, openSolutionInWorkspace, test,
} from "../fixtures/test-fixture.js";

const solutionName = "Robot Diagnostics Mock";
const robotName = "AGV-01";
const host = "192.0.2.10";
const sonar = "sensors_sonar";
const laser = "sensors_laser";
const lineLaser = "sensors_line_laser";
const time = 1_800_000_000;

async function mockSocket(page: Page) {
  const connections: { route: WebSocketRoute; commands: unknown[]; closed: boolean }[] = [];
  await page.routeWebSocket((url) => url.protocol === "ws:" && url.hostname === host && url.port === "10081", (route) => {
    const connection = { route, commands: [] as unknown[], closed: false };
    connections.push(connection);
    route.onMessage((data) => connection.commands.push(JSON.parse(String(data))));
    route.onClose(() => { connection.closed = true; });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  return connections;
}

function send(route: WebSocketRoute, topic: string, id: number, timestamp: number, ranges: unknown[], intensities: number[] = []) {
  const body = topic === sonar ? { timstammp: timestamp, range: ranges[0] }
    : { timestamp, laser_points: ranges.map((range, index) => ({ range, intensity: intensities[index] })) };
  route.send(JSON.stringify({ op: "publish", topic, msg: { id: { instance_id: id, device_id: 0 }, ...body } }));
}

async function openDiagnostics(page: Page) {
  await openSolutionInWorkspace(page, solutionName);
  await clickSidebarTab(page, "Robots");
  await page.getByRole("button", { name: "Diagnostics", exact: true }).click();
  return page.getByRole("dialog", { name: /^Diagnostics/ });
}

test("TC-DIAG-002: each model has zero-based configured instance IDs", () => {
  const models = [
    [["MLLBA0200", "MLLBA0201", "MLLBA0210", "MLLBA0211", "LLLBA0100", "LLLBA0101"], [2, 8, 8]],
    [["MLLBX01", "MMLLF01", "MMLSP01"], [2, 0, 6]],
    [["OSCRI0100"], [1, 4, 8]],
    [["LMLDI0201", "LMLDI0203", "LMLDI0601", "LMLDI0603"], [1, 3, 2]],
    [["LSLBR0200", "LSLBR0201"], [1, 0, 0]],
    [["OTHER", "...", ""], [1, 0, 2]],
  ] as const;
  for (const [names, counts] of models) {
    for (const model of names) {
      const expected = expectedSensors(model);
      expect([expected[laser], expected[lineLaser], expected[sonar]], model).toEqual(counts);
      for (const count of Object.values(expected)) {
        expect(instanceIds(count, [])).toEqual(Array.from({ length: count }, (_, id) => id));
      }
    }
  }
});

test.describe("Robot diagnostics with Mock WebSocket", () => {
  let solutionId: string;
  test.beforeAll(async ({ apiURL }) => {
    ({ id: solutionId } = await createSolutionViaAPI(apiURL, solutionName));
    const response = await addRobotViaAPI(apiURL, solutionId, host);
    const update = await fetch(`${apiURL}/api/solutions/${solutionId}/robots/${response.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alias: robotName, port: 2222 }),
    });
    expect(update.ok).toBeTruthy();
  });

  test.afterAll(async ({ apiURL }) => {
    if (solutionId) await deleteSolutionViaAPI(apiURL, solutionId);
  });

  test("TC-DIAG-001: grid and list entry points, optional ThingId and fixed tab", async ({ page: appPage }) => {
    const connections = await mockSocket(appPage);
    const dialog = await openDiagnostics(appPage);
    const heading = `Diagnostics · ${robotName} · ${host}`;
    await expect(dialog).toHaveAccessibleName(`${heading} · ThingId: M000000000000`);
    await expect(dialog).not.toContainText(/[\u4e00-\u9fff]/);
    await expect(dialog.getByRole("tab")).toHaveCount(1);
    await expect(dialog.getByRole("tab", { name: "LiDAR / Sonar Obstacle Detection" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("tablist").getByRole("button", { name: /close/i })).toHaveCount(0);
    await appPage.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await appPage.getByLabel("List view").click();
    await expect(appPage.getByRole("columnheader", { name: "ThingId" })).toBeVisible();
    await expect(appPage.getByText(`${host}:2222`)).toBeVisible();
    await appPage.getByRole("button", { name: "Details", exact: true }).click();
    await expect(appPage.getByRole("textbox", { name: "ThingId", exact: true })).toHaveValue("M000000000000");
    await appPage.getByRole("dialog").getByLabel("Close", { exact: true }).click();
    await appPage.getByRole("button", { name: "Diagnostics", exact: true }).click();
    await expect(dialog).toHaveAccessibleName(`${heading} · ThingId: M000000000000`);
    await appPage.keyboard.press("Escape");
    expect(connections).toHaveLength(0);

    await appPage.route(`**/api/solutions/${solutionId}/robots/info`, async (route) => {
      const response = await route.fetch();
      const robots = await response.json();
      await route.fulfill({ json: robots.map((robot: { id: string }) => ({ ...robot, id: `offline-${robot.id}`, basicInfo: null })) });
    });
    await appPage.reload();
    const withoutThingId = await openDiagnostics(appPage);
    await expect(withoutThingId).toHaveAccessibleName(heading);
  });

  test("TC-DIAG-003/004/006/007: filtered window aggregation and raw counts", async ({ page: appPage }) => {
    const connections = await mockSocket(appPage);
    const dialog = await openDiagnostics(appPage);
    const start = dialog.getByRole("button", { name: "Start", exact: true });
    const stop = dialog.getByRole("button", { name: "Stop", exact: true });
    const period = dialog.getByRole("spinbutton", { name: "Acquisition period (s)" });
    const latest = dialog.getByText(/^Latest sensor data timestamp/);
    const row = (group: string, id: number) => dialog.getByRole("rowgroup", { name: group, exact: true })
      .getByRole("row").filter({ has: appPage.getByRole("cell", { name: `Instance ${id}`, exact: true }) }).getByRole("cell");

    await expect(period).toHaveValue("1");
    await expect(dialog.getByRole("rowgroup", { name: "Sonar" }).getByRole("cell", { name: /^Instance/ })).toHaveText(
      Array.from({ length: 8 }, (_, id) => `Instance ${id}`),
    );
    await period.fill("0");
    await expect(start).toBeDisabled();
    await period.fill("2.5");
    await appPage.clock.install();
    await appPage.clock.pauseAt(new Date(Date.now() + 1000));
    await start.click();
    await expect.poll(() => connections[0]?.commands).toEqual([
      { op: "subscribe", topic: laser, type: "dds_data::LaserPoints" },
      { op: "subscribe", topic: lineLaser, type: "dds_data::LaserPoints" },
      { op: "subscribe", topic: sonar, type: "dds_data::SinglePointRanging" },
    ]);
    await expect(period).toBeDisabled();
    const first = connections[0].route;
    first.send("{");
    first.send(JSON.stringify({ op: "advertise", topic: sonar }));
    send(first, laser, 0, time, [1, 2, null, "100", -1]);
    send(first, laser, 0, time + 1, [0, 4, 0.15, 0.149, 95, 100], [3, 3, 0, 3, 2, 0]);
    send(first, laser, 1, time + 0.1, [12]);
    send(first, lineLaser, 0, time + 2.25, [0.025, 0.024, 0.4, 0], [0, 3, 2, 3]);
    send(first, lineLaser, 1, time + 2.25, [0, 0.024], [3, -1]);
    send(first, sonar, 0, time + 1.5, [0]);
    send(first, sonar, 0, time + 1.25, [0.2]);
    send(first, sonar, 9, time + 1.75, [0.9]);

    await appPage.clock.runFor(2499);
    await expect(row("LiDAR", 0)).toHaveText(["Instance 0", "—", "—", "0"]);
    await appPage.clock.runFor(1);
    await expect(row("LiDAR", 0)).toHaveText(["Instance 0", "0.15", "100", "11"]);
    await expect(row("LiDAR", 1)).toHaveText(["Instance 1", "12", "12", "1"]);
    await expect(row("Line LiDAR", 0)).toHaveText(["Instance 0", "0.025", "0.4", "4"]);
    await expect(row("Line LiDAR", 1)).toHaveText(["Instance 1", "—", "—", "2"]);
    await expect(row("Sonar", 0)).toHaveText(["Instance 0", "0", "0.2", "2"]);
    await expect(row("Sonar", 7)).toHaveText(["Instance 7", "—", "—", "0"]);
    await expect(row("Sonar", 9)).toHaveText(["Instance 9", "0.9", "0.9", "1"]);
    await expect(latest).toContainText((time + 1.75).toFixed(3));

    await appPage.clock.runFor(2500);
    await expect(row("Sonar", 9)).toHaveText(["Instance 9", "—", "—", "0"]);
    await expect(row("LiDAR", 0)).toHaveText(["Instance 0", "—", "—", "0"]);
    await expect(latest).toContainText("—");
    send(first, sonar, 0, time + 3, [0.5]);
    await appPage.clock.runFor(2500);
    await expect(row("Sonar", 0)).toHaveText(["Instance 0", "0.5", "0.5", "1"]);
    send(first, sonar, 0, time + 4, [0.3]);
    await stop.click();
    await expect.poll(() => connections[0].closed).toBe(true);
    await appPage.clock.runFor(2500);
    await expect(row("Sonar", 0)).toHaveText(["Instance 0", "0.5", "0.5", "1"]);
    await expect(latest).toContainText((time + 3).toFixed(3));
    await start.click();
    await expect(row("Sonar", 0)).toHaveText(["Instance 0", "—", "—", "0"]);
    await expect(row("Sonar", 9)).toHaveCount(0);
    await expect(latest).toContainText("—");
  });

  test("TC-DIAG-008: independent, validated LiDAR filters", async ({ page: appPage }) => {
    const connections = await mockSocket(appPage);
    const dialog = await openDiagnostics(appPage);
    const start = dialog.getByRole("button", { name: "Start", exact: true });
    const group = (name: string) => dialog.getByRole("group", { name: `${name} filters`, exact: true });
    const filter = (groupName: string, field: string) => group(groupName).getByRole("spinbutton", { name: field, exact: true });
    for (const name of ["LiDAR", "Line LiDAR"]) {
      await expect(filter(name, "Min Range (m)")).toHaveValue(name === "LiDAR" ? "0.15" : "0.025");
      await expect(filter(name, "Excluded Intensity Min")).toHaveValue("");
      await expect(filter(name, "Excluded Intensity Max")).toHaveValue("");
    }
    const minRange = filter("LiDAR", "Min Range (m)");
    await minRange.fill("");
    await expect(start).toBeDisabled();
    await minRange.fill("-1");
    await expect(start).toBeDisabled();
    await minRange.fill("4");
    await filter("LiDAR", "Excluded Intensity Max").fill("2");
    await expect(start).toBeDisabled();
    await filter("LiDAR", "Excluded Intensity Min").fill("3");
    await expect(start).toBeDisabled();
    await filter("LiDAR", "Excluded Intensity Max").fill("4");
    await expect(start).toBeEnabled();
    await appPage.clock.install();
    await appPage.clock.pauseAt(new Date(Date.now() + 1000));
    await start.click();
    await expect.poll(() => connections[0]?.commands.length).toBe(3);
    for (const name of ["LiDAR", "Line LiDAR"]) {
      for (const field of ["Min Range (m)", "Excluded Intensity Min", "Excluded Intensity Max"]) {
        await expect(filter(name, field)).toBeDisabled();
      }
    }
    for (const topic of [laser, lineLaser]) send(connections[0].route, topic, 0, time, [1, 4, 6, 7, 8], [5, 5, 2, 3, 4]);
    await appPage.clock.runFor(1000);
    const cells = (name: string) => dialog.getByRole("rowgroup", { name, exact: true }).getByRole("row")
      .filter({ has: appPage.getByRole("cell", { name: "Instance 0", exact: true }) }).getByRole("cell");
    await expect(cells("LiDAR")).toHaveText(["Instance 0", "4", "6", "5"]);
    await expect(cells("Line LiDAR")).toHaveText(["Instance 0", "1", "8", "5"]);
    await dialog.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(minRange).toBeEnabled();
    await expect(cells("LiDAR")).toHaveText(["Instance 0", "4", "6", "5"]);
    await filter("LiDAR", "Excluded Intensity Min").fill("");
    await expect(start).toBeDisabled();
    await filter("LiDAR", "Excluded Intensity Max").fill("");
    await start.click();
    await expect.poll(() => connections[1]?.commands.length).toBe(3);
    send(connections[1].route, laser, 0, time, [4, 8], [3, 4]);
    await appPage.clock.runFor(1000);
    await expect(cells("LiDAR")).toHaveText(["Instance 0", "4", "8", "2"]);
  });

  test("TC-DIAG-005: disconnect retains results, retry and close release the socket", async ({ page: appPage }) => {
    const connections = await mockSocket(appPage);
    const dialog = await openDiagnostics(appPage);
    const start = dialog.getByRole("button", { name: "Start", exact: true });
    await start.click();
    await expect.poll(() => connections[0]?.commands.length).toBe(3);
    send(connections[0].route, sonar, 0, time, [0.32]);
    await expect(dialog.getByText(time.toFixed(3), { exact: false })).toBeVisible();
    await connections[0].route.close({ code: 1011, reason: "Mock disconnect" });
    await expect(dialog.getByRole("alert").filter({ hasText: "WebSocket disconnected" })).toBeVisible();
    await expect(dialog.getByText(time.toFixed(3), { exact: false })).toBeVisible();
    await start.click();
    await expect.poll(() => connections[1]?.commands.length).toBe(3);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => connections[1].closed).toBe(true);
    await appPage.getByRole("button", { name: "Diagnostics", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Not started");
    expect(connections).toHaveLength(2);
  });
});
