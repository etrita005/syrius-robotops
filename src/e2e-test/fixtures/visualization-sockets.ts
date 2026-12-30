import type { Page, WebSocketRoute } from "@playwright/test";

export interface MockConnection {
  url: string;
  commands: Array<{ op?: string; topic?: string }>;
  closed: boolean;
  route: WebSocketRoute;
}

export async function captureVisualizationSockets(
  page: Page,
  hosts: string[],
  reload = true,
): Promise<MockConnection[]> {
  const connections: MockConnection[] = [];
  await page.routeWebSocket(
    (url) => {
      if (url.protocol !== "ws:") return false;
      if (hosts.includes(url.hostname)) return true;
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
    },
  );
  if (reload) {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("header", { timeout: 15000 });
  }
  return connections;
}
