import type { Page, Response, WebSocketRoute } from "@playwright/test";
import {
  addRobotViaAPI,
  clickSidebarTab,
  createSolutionViaAPI,
  deleteSolutionViaAPI,
  expect,
  openSolutionInWorkspace,
  test,
} from "../fixtures/test-fixture.js";

const solutionName = "Robot Visualization E2E";
const directHost = "192.0.2.21";
const directAlias = "VIS-Direct";
const tunnelHost = "192.0.2.22";
const tunnelAlias = "VIS-Tunnel";

interface MockConnection {
  url: string;
  commands: Array<{ op?: string; topic?: string }>;
  closed: boolean;
  route: WebSocketRoute;
}

async function captureSockets(page: Page, reload = true): Promise<MockConnection[]> {
  const connections: MockConnection[] = [];
  await page.routeWebSocket(
    (url) => {
      if (url.protocol !== "ws:") return false;
      if (url.hostname === directHost || url.hostname === tunnelHost) return true;
      const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
      const port = Number(url.port);
      return loopback && (port === 10081 || port >= 49152);
    },
    (route) => {
      const connection: MockConnection = {
        url: route.url().replace(/\/$/, ""),
        commands: [],
        closed: false,
        route,
      };
      connections.push(connection);
      route.onMessage((data) => {
        try {
          connection.commands.push(JSON.parse(String(data)));
        } catch {
          connection.commands.push({ op: "invalid" });
        }
      });
      route.onClose(() => {
        connection.closed = true;
      });
    }
  );
  if (reload) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("header", { timeout: 15000 });
  }
  return connections;
}

async function openVisualization(page: Page, robotId: string, view: "grid" | "list"): Promise<void> {
  await openSolutionInWorkspace(page, solutionName);
  await clickSidebarTab(page, "Robots");
  if (view === "list") {
    await page.getByLabel("List view").click();
  }
  await page.getByTestId(`robot-visualization-button-${robotId}`).click();
  await expect(page.getByTestId("robot-visualization-page")).toBeVisible();
}

function sessionCreateResponse(page: Page) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "POST" &&
      url.pathname.endsWith("/visualization/session")
    );
  });
}

function pageIdOf(response: Response): string {
  return response.request().postDataJSON().pageInstanceId;
}

function pageCloseResponse(page: Page, pageInstanceId: string) {
  return page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    response.url().endsWith("/visualization/session/close-page") &&
    response.request().postDataJSON().pageInstanceId === pageInstanceId
  );
}

async function heartbeatStatus(endpoint: string, sessionId: string, pageInstanceId: string): Promise<number> {
  const response = await fetch(`${endpoint}/${sessionId}/heartbeat`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pageInstanceId }),
  });
  await response.text();
  return response.status;
}

test.describe("robot_visualization with mock backend and WebSocket", () => {
  let solutionId: string;
  let directRobotId: string;
  let tunnelRobotId: string;
  const tunnelEndpoint = (apiURL: string) =>
    `${apiURL}/api/solutions/${solutionId}/robots/${tunnelRobotId}/visualization/session`;

  test.beforeAll(async ({ apiURL }) => {
    ({ id: solutionId } = await createSolutionViaAPI(apiURL, solutionName));
    const direct = await addRobotViaAPI(apiURL, solutionId, directHost, directAlias);
    directRobotId = direct.id;
    const tunnel = await addRobotViaAPI(apiURL, solutionId, tunnelHost, tunnelAlias);
    tunnelRobotId = tunnel.id;
    const update = await fetch(`${apiURL}/api/solutions/${solutionId}/robots/${tunnelRobotId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port: 10053 }),
    });
    expect(update.ok).toBeTruthy();
  });

  test.afterAll(async ({ apiURL }) => {
    if (solutionId) await deleteSolutionViaAPI(apiURL, solutionId);
  });

  test("TC-E2E-RV-001: Diagnostics and visualization are adjacent icon buttons", async ({ appPage }) => {
    const connections = await captureSockets(appPage);
    await openSolutionInWorkspace(appPage, solutionName);
    await clickSidebarTab(appPage, "Robots");

    const diagnostics = appPage.getByTestId(`robot-diagnostics-button-${directRobotId}`);
    const visualization = appPage.getByTestId(`robot-visualization-button-${directRobotId}`);
    await expect(diagnostics).toBeVisible();
    await expect(visualization).toBeVisible();
    await expect(diagnostics).toHaveAccessibleName("Diagnostics");
    await expect(visualization).toHaveAccessibleName("Open robot visualization");
    await expect(diagnostics).toHaveText("");
    await expect(visualization).toHaveText("");
    await expect(diagnostics.locator("svg")).toHaveCount(1);
    await expect(visualization.locator("svg")).toHaveCount(1);

    await appPage.getByLabel("List view").click();
    await expect(appPage.getByTestId(`robot-diagnostics-button-${directRobotId}`)).toHaveText("");
    await expect(appPage.getByTestId(`robot-visualization-button-${directRobotId}`)).toHaveText("");

    await diagnostics.click();
    await expect(appPage.getByRole("dialog", { name: /^Diagnostics/ })).toBeVisible();
    await appPage.keyboard.press("Escape");
    await expect(appPage.getByRole("dialog", { name: /^Diagnostics/ })).toBeHidden();
    expect(connections).toHaveLength(0);

    await visualization.click();
    await expect(appPage.getByTestId("robot-visualization-page")).toBeVisible();
    await expect(appPage.getByRole("dialog")).toHaveCount(0);
  });

  test("TC-E2E-RV-002/004/010/013: direct robot auto-connects, disconnects, reconnects, and stays read-only", async ({ appPage }) => {
    await appPage.evaluate(() => {
      localStorage.setItem("robot_visualization_profiles_v1", "[]");
      localStorage.setItem("robot_visualization_active_profile_v1", "default");
      localStorage.setItem("robot_visualization_layers_v2", "{}");
      localStorage.setItem("robotops_theme", "white");
    });
    const connections = await captureSockets(appPage);
    const createResponse = sessionCreateResponse(appPage);
    await openVisualization(appPage, directRobotId, "grid");
    const created = await createResponse;
    expect(created.status()).toBe(200);
    const payload = await created.json();
    expect(payload.transport).toBe("DIRECT");
    expect(payload.sessionId).toBeNull();
    expect(payload.webSocketUrl).toBe(`ws://${directHost}:10081`);

    await expect(appPage.getByTestId("robot-visualization-title")).toContainText(
      `robot_visualization · ${directAlias} · ${directHost} · SSH: 22 · WS: 10081`
    );
    await expect(appPage.getByLabel("Robot IP Address")).toHaveValue(directHost);
    await expect(appPage.getByLabel("Robot IP Address")).toHaveAttribute("readonly");
    await expect(appPage.getByLabel("WebSocket Port")).toHaveValue("10081");
    await expect(appPage.getByText(/Saved Robots/i)).toHaveCount(0);
    expect(await appPage.evaluate(() => localStorage.getItem("robot_visualization_profiles_v1"))).toBeNull();
    expect(await appPage.evaluate(() => localStorage.getItem("robot_visualization_active_profile_v1"))).toBeNull();
    expect(await appPage.evaluate(() => localStorage.getItem("robot_visualization_layers_v2"))).toBe("{}");
    expect(await appPage.evaluate(() => localStorage.getItem("robotops_theme"))).toBe("white");

    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect(appPage.locator(".main-view canvas")).toBeVisible();
    await expect(appPage.locator(".scene-error")).toHaveCount(0);
    await expect(appPage.locator(".layer-panel")).toBeVisible();
    await expect.poll(() => connections.length).toBe(1);
    expect(connections[0].url).toBe(`ws://${directHost}:10081`);
    await expect.poll(() => connections[0].commands.length).toBeGreaterThan(0);
    const initialTopics = connections[0].commands.map((message) => message.topic);
    expect(initialTopics).not.toContain("sensors_camera_image");
    expect(initialTopics).not.toContain("sensors_top_camera_image");
    expect(initialTopics).not.toContain("sensors_depth_image");
    expect(initialTopics).not.toContain("nav_realtime_map");
    expect(initialTopics).not.toContain("nav_global_cspace");
    expect(initialTopics).not.toContain("nav_local_cspace");
    expect(connections[0].commands.every((message) => message.op === "subscribe" || message.op === "unsubscribe")).toBe(true);

    await appPage.getByTestId("robot-visualization-disconnect").click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("IDLE");
    await expect.poll(() => connections[0].closed).toBe(true);
    await appPage.waitForTimeout(1_300);
    expect(connections).toHaveLength(1);
    await expect(appPage.getByText(/Disconnected\. Use Connect/)).toBeVisible();

    await appPage.getByTestId("robot-visualization-connect").click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect.poll(() => connections.length).toBe(2);
    expect(connections[1].url).toBe(`ws://${directHost}:10081`);
    await expect.poll(() => connections[1].commands.length).toBeGreaterThan(0);
    expect(connections[1].commands.every((message) => message.op === "subscribe" || message.op === "unsubscribe")).toBe(true);

    await appPage.getByTestId("robot-visualization-back").click();
    await expect(appPage.getByText(/^Robots$/).first()).toBeVisible();
    await expect.poll(() => connections[1].closed).toBe(true);
  });

  test("TC-E2E-RV-003/004/005: tunnel robot uses returned local URL and closes tunnel on page exit", async ({ apiURL, appPage }) => {
    const connections = await captureSockets(appPage);
    await appPage.clock.install();
    const createResponse = sessionCreateResponse(appPage);
    await openVisualization(appPage, tunnelRobotId, "list");
    const created = await createResponse;
    expect(created.status()).toBe(201);
    const payload = await created.json();
    expect(payload.transport).toBe("SSH_TUNNEL");
    expect(payload.robot.sshPort).toBe(10053);
    expect(payload.tunnel.localPort === 10081 || payload.tunnel.localPort >= 49152).toBe(true);
    expect(payload.webSocketUrl).toBe(`ws://127.0.0.1:${payload.tunnel.localPort}`);
    const sessionId = payload.sessionId as string;
    const pageInstanceId = pageIdOf(created);

    await expect(appPage.getByTestId("robot-visualization-title")).toContainText(
      `robot_visualization · ${tunnelAlias} · ${tunnelHost} · SSH: 10053 · WS: 10081`
    );
    await expect(appPage.getByTestId("robot-visualization-title")).toContainText(
      "ThingId: M000000000000",
      { timeout: 15_000 }
    );
    await expect(appPage.getByLabel("Transport")).toHaveValue("SSH tunnel");
    await expect(appPage.getByText(`ws://127.0.0.1:${payload.tunnel.localPort}`)).toBeVisible();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect.poll(() => connections.length).toBe(1);
    expect(connections[0].url).toBe(payload.webSocketUrl);
    await expect.poll(() => connections[0].commands.length).toBeGreaterThan(0);
    expect(connections[0].commands.every((message) => message.op === "subscribe" || message.op === "unsubscribe")).toBe(true);

    let closeRequests = 0;
    let browserHeartbeats = 0;
    appPage.on("response", (response) => {
      const request = response.request();
      if (request.method() !== "POST") return;
      if (request.url().endsWith("/visualization/session/close-page")) {
        closeRequests += 1;
      }
      if (response.ok() && request.url().endsWith(`/session/${sessionId}/heartbeat`) &&
        request.postDataJSON().pageInstanceId === pageInstanceId) browserHeartbeats += 1;
    });

    await appPage.getByTestId("robot-visualization-disconnect").click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("IDLE");
    await expect.poll(() => connections[0].closed).toBe(true);
    for (let i = 0; i < 2; i += 1) {
      const before = browserHeartbeats;
      await appPage.clock.fastForward(payload.tunnel.heartbeatIntervalMs + 1);
      await expect.poll(() => browserHeartbeats).toBeGreaterThan(before);
    }
    expect(connections).toHaveLength(1);
    expect(closeRequests).toBe(0);
    await expect(appPage.getByText(/SSH tunnel remains ready/i)).toBeVisible();

    await appPage.getByTestId("robot-visualization-connect").click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect.poll(() => connections.length).toBe(2);
    expect(connections[1].url).toBe(payload.webSocketUrl);

    const closeResponse = pageCloseResponse(appPage, pageInstanceId);
    await appPage.getByTestId("robot-visualization-back").click();
    expect((await closeResponse).status()).toBe(204);
    await expect.poll(() => connections[1].closed).toBe(true);
    expect(await heartbeatStatus(tunnelEndpoint(apiURL), sessionId, pageInstanceId)).toBe(404);
  });

  test("TC-E2E-RV-006/008: page reload closes the old session and Connect rebuilds after failure", async ({ apiURL, appPage }) => {
    const connections = await captureSockets(appPage);
    let attempts = 0;
    await appPage.route("**/visualization/session", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      attempts += 1;
      if (attempts === 1) {
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({
            error: "VISUALIZATION_SSH_FAILED",
            message: "Failed to establish SSH tunnel.",
          }),
        });
      } else {
        await route.continue();
      }
    });
    await openVisualization(appPage, tunnelRobotId, "grid");
    await expect(appPage.getByText("Failed to establish SSH tunnel.").first()).toBeVisible();
    await expect(appPage.getByText("FAILED", { exact: true })).toBeVisible();
    expect(connections).toHaveLength(0);

    const retryResponse = sessionCreateResponse(appPage);
    await appPage.getByTestId("robot-visualization-connect").click();
    const created = await retryResponse;
    expect(created.status()).toBe(201);
    const sessionId = (await created.json()).sessionId as string;

    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect.poll(() => attempts).toBe(2);
    await expect.poll(() => connections.length).toBe(1);

    await appPage.reload({ waitUntil: "domcontentloaded" });
    await expect.poll(() => connections[0].closed).toBe(true);
    await expect(appPage.getByTestId("robot-visualization-page")).toHaveCount(0);
    await expect.poll(() => heartbeatStatus(tunnelEndpoint(apiURL), sessionId, pageIdOf(created))).toBe(404);
    expect(await appPage.evaluate(() => localStorage.getItem("robot_visualization_profiles_v1"))).toBeNull();
  });

  test("TC-E2E-RV-007: concurrent page sessions receive distinct local endpoints and close independently", async ({ apiURL, appPage }) => {
    const secondPage = await appPage.context().newPage();
    try {
      const firstSockets = await captureSockets(appPage);
      const secondSockets = await captureSockets(secondPage, false);
      await secondPage.goto("/", { waitUntil: "domcontentloaded" });
      await secondPage.waitForSelector("header", { timeout: 15000 });

      const firstResponsePromise = sessionCreateResponse(appPage);
      await openVisualization(appPage, tunnelRobotId, "grid");
      const firstResponse = await firstResponsePromise;
      const firstSession = await firstResponse.json();

      const secondResponsePromise = sessionCreateResponse(secondPage);
      await openVisualization(secondPage, tunnelRobotId, "grid");
      const secondResponse = await secondResponsePromise;
      const secondSession = await secondResponse.json();

      expect(firstSession.sessionId).not.toBe(secondSession.sessionId);
      expect(firstSession.tunnel.localPort).not.toBe(secondSession.tunnel.localPort);
      await expect.poll(() => firstSockets.length).toBe(1);
      await expect.poll(() => secondSockets.length).toBe(1);
      expect(firstSockets[0].url).toBe(firstSession.webSocketUrl);
      expect(secondSockets[0].url).toBe(secondSession.webSocketUrl);

      const secondClose = pageCloseResponse(secondPage, pageIdOf(secondResponse));
      await secondPage.getByTestId("robot-visualization-back").click();
      expect((await secondClose).status()).toBe(204);
      await expect.poll(() => secondSockets[0].closed).toBe(true);
      expect(firstSockets[0].closed).toBe(false);
      expect(await heartbeatStatus(tunnelEndpoint(apiURL), firstSession.sessionId, pageIdOf(firstResponse))).toBe(200);

      const firstClose = pageCloseResponse(appPage, pageIdOf(firstResponse));
      await appPage.getByTestId("robot-visualization-back").click();
      expect((await firstClose).status()).toBe(204);
      await expect.poll(() => firstSockets[0].closed).toBe(true);
    } finally {
      await secondPage.close();
    }
  });

  test("TC-E2E-RV-009: a failed post-handshake check prevents subscriptions and allows a fresh session", async ({ apiURL, appPage }) => {
    const connections = await captureSockets(appPage);
    let heartbeats = 0;
    await appPage.route("**/visualization/session/*/heartbeat", async (route) => {
      heartbeats += 1;
      if (heartbeats === 2) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: "VISUALIZATION_SESSION_NOT_FOUND",
            message: "Visualization session is unavailable or expired.",
          }),
        });
      } else {
        await route.continue();
      }
    });
    const firstResponsePromise = sessionCreateResponse(appPage);
    await openVisualization(appPage, tunnelRobotId, "grid");
    const firstResponse = await firstResponsePromise;
    const firstSession = await firstResponse.json();

    await expect(appPage.getByText(/Visualization session is unavailable or expired/i).first()).toBeVisible();
    await expect.poll(() => connections.length).toBe(1);
    await expect.poll(() => connections[0].closed).toBe(true);
    expect(connections[0].commands).toHaveLength(0);
    await expect.poll(() => heartbeatStatus(tunnelEndpoint(apiURL), firstSession.sessionId, pageIdOf(firstResponse))).toBe(404);

    const retryResponsePromise = sessionCreateResponse(appPage);
    await appPage.getByTestId("robot-visualization-connect").click();
    const retryResponse = await retryResponsePromise;
    const retrySession = await retryResponse.json();
    expect(retrySession.sessionId).not.toBe(firstSession.sessionId);
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect.poll(() => connections.some((connection) => !connection.closed)).toBe(true);

    const closeResponse = pageCloseResponse(appPage, pageIdOf(retryResponse));
    await appPage.getByTestId("robot-visualization-back").click();
    expect((await closeResponse).status()).toBe(204);
  });

  test("TC-E2E-RV-005: switching to a clone with the same robot ID closes the old page", async ({ apiURL, appPage }) => {
    const cloneName = "Robot Visualization Switch Clone";
    const cloneResponse = await fetch(`${apiURL}/api/solutions/${solutionId}/clone`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newName: cloneName }),
    });
    expect(cloneResponse.status).toBe(201);
    const { id: cloneId } = await cloneResponse.json();
    try {
      const sameRobot = await fetch(`${apiURL}/api/solutions/${cloneId}/robots/${tunnelRobotId}`);
      expect(sameRobot.status).toBe(200);
      await sameRobot.text();
      const sockets = await captureSockets(appPage);
      await openSolutionInWorkspace(appPage, cloneName);
      const opening = sessionCreateResponse(appPage);
      await openVisualization(appPage, tunnelRobotId, "grid");
      const created = await opening;
      await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
      let wrongSolutionRequests = 0;
      appPage.on("request", (request) => {
        if (request.url().includes(`/solutions/${cloneId}/robots/${tunnelRobotId}/visualization/`)) wrongSolutionRequests += 1;
      });
      await appPage.getByRole("button", { name: "Switch solution" }).click();
      const cloneEntry = appPage.getByRole("dialog", { name: "Switch Solution" }).getByText(cloneName, { exact: true });
      await expect(cloneEntry).toBeVisible();
      const [closed] = await Promise.all([pageCloseResponse(appPage, pageIdOf(created)), cloneEntry.click()]);
      expect(closed.status()).toBe(204);
      await expect(appPage.getByTestId("robot-visualization-page")).toHaveCount(0);
      await expect(appPage.getByTestId(`robot-visualization-button-${tunnelRobotId}`)).toBeVisible();
      await expect.poll(() => sockets[0].closed).toBe(true);
      expect(wrongSolutionRequests).toBe(0);
      expect(sockets).toHaveLength(1);
    } finally {
      await deleteSolutionViaAPI(apiURL, cloneId);
    }
  });

  test("TC-E2E-RV-012/014: camera starts off on re-entry and mobile controls stay reachable", async ({ appPage }) => {
    const sockets = await captureSockets(appPage);
    await openVisualization(appPage, directRobotId, "grid");
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    const camera = appPage.getByRole("button", { name: "Camera stream", exact: true });
    await camera.click();
    await expect.poll(() => sockets[0].commands.some(({ op, topic }) => op === "subscribe" && topic === "sensors_camera_image")).toBe(true);
    await appPage.getByTestId("robot-visualization-back").click();
    await appPage.getByTestId(`robot-visualization-button-${directRobotId}`).click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("CONNECTED");
    await expect(camera).toHaveAttribute("aria-pressed", "false");
    expect(sockets[1].commands.some(({ topic }) => topic === "sensors_camera_image")).toBe(false);

    await appPage.setViewportSize({ width: 320, height: 568 });
    const panels = appPage.getByTestId("robot-visualization-panels");
    await expect(panels).toBeInViewport();
    await expect(appPage.getByTestId("robot-visualization-back")).toBeInViewport();
    await panels.focus();
    await appPage.keyboard.press("Enter");
    await appPage.getByRole("button", { name: /Robot connection/ }).click();
    const disconnect = appPage.getByTestId("robot-visualization-disconnect");
    await disconnect.click();
    await expect(appPage.getByTestId("robot-visualization-status")).toContainText("IDLE");
  });
});
