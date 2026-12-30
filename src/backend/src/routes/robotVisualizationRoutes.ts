import { Hono, type Context } from "hono";
import { AppError } from "../errors/appErrors.js";
import type { RobotVisualizationService } from "../services/robotVisualizationService.js";

function errorResponse(c: Context, error: unknown) {
  if (error instanceof AppError) {
    return c.json({ error: error.code, message: error.message }, error.statusCode);
  }
  throw error;
}

async function readPageInstanceId(c: Context): Promise<unknown> {
  const body: unknown = await c.req.json().catch(() => null);
  return body && typeof body === "object" && "pageInstanceId" in body ? body.pageInstanceId : undefined;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isVisualizationSessionPath(path: string): boolean {
  return /^\/api\/solutions\/[^/]+\/robots\/[^/]+\/visualization\/session(?:\/|$)/.test(path);
}

export function localOriginOnly(peerAddress?: (context: Context) => string | undefined) {
  return async (c: Context, next: () => Promise<void>) => {
    const url = new URL(c.req.url);
    const origin = c.req.header("Origin");
    const fetchSite = c.req.header("Sec-Fetch-Site");
    const peer = peerAddress?.(c)?.replace(/^::ffff:/, "");
    c.header("Cache-Control", "no-store");
    if ((peerAddress && peer !== "127.0.0.1" && peer !== "::1") ||
      !LOOPBACK_HOSTS.has(url.hostname) || (origin && origin !== url.origin) ||
      (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none")) {
      return c.json({ error: "VISUALIZATION_LOCAL_ORIGIN_REQUIRED", message: "Open RobotOps from its local workstation address." }, 403);
    }
    await next();
  };
}

export function createRobotVisualizationRoutes(
  service: RobotVisualizationService,
  peerAddress?: (context: Context) => string | undefined,
  purpose: "visualization" | "mapping" = "visualization",
): Hono {
  const router = new Hono();

  router.use(`/:robotId/${purpose}/session/*`, localOriginOnly(peerAddress));

  router.post(`/:robotId/${purpose}/session`, async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    try {
      const result = await service.createSession(solutionId, robotId, await readPageInstanceId(c));
      return c.json(result, result.transport === "SSH_TUNNEL" ? 201 : 200);
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  router.post(`/:robotId/${purpose}/session/:sessionId/heartbeat`, async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    const sessionId = c.req.param("sessionId")!;
    try {
      return c.json(await service.heartbeat(solutionId, robotId, sessionId, await readPageInstanceId(c)));
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  router.post(`/:robotId/${purpose}/session/close-page`, async (c) => {
    try {
      await service.closePage(c.req.param("solutionId")!, c.req.param("robotId"), await readPageInstanceId(c));
      return c.body(null, 204);
    } catch (error) {
      return errorResponse(c, error);
    }
  });

  return router;
}
