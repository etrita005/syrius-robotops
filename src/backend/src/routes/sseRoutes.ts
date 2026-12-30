import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { SseManager } from "../services/sseManager.js";
import { createLogger } from "../logger/index.js";

const log = createLogger("SseRoute");

export function createSseRoutes(sseManager: SseManager): Hono {
  const app = new Hono();
  const instanceId = randomUUID();

  app.get("/", (c) => {
    let clientId = "";
    const controller = new AbortController();
    const stream = new ReadableStream({
      start(ctrl) {
        clientId = randomUUID();
        sseManager.addClient({ id: clientId, controller: ctrl });
        log.info({ clientId }, 'SSE connection established');
        const encoder = new TextEncoder();
        ctrl.enqueue(encoder.encode(`event: connected\ndata: ${JSON.stringify({ clientId, instanceId })}\n\n`));

        const pingInterval = setInterval(() => {
          try {
            ctrl.enqueue(encoder.encode(`event: ping\ndata: ${JSON.stringify({ type: "ping" })}\n\n`));
          } catch {
            clearInterval(pingInterval);
            controller.abort();
          }
        }, 30000);

        controller.signal.addEventListener("abort", () => {
          clearInterval(pingInterval);
        });
      },
      cancel() {
        sseManager.removeClient(clientId);
        controller.abort();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  });

  return app;
}
