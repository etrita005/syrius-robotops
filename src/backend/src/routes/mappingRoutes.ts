import { Hono, type Context } from "hono";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { localOriginOnly } from "./robotVisualizationRoutes.js";
import { type RobotService } from "../services/robotService.js";
import { MappingError, type Target } from "../services/mapping/model.js";
import { type MappingService } from "../services/mapping/service.js";

export function mappingRoutes(
  service: MappingService,
  robots: Pick<RobotService, "getRobotInfo">,
  peer?: (c: Context) => string | undefined,
) {
  const app = new Hono();
  const root = "/:robotId/mapping";
  app.use(root + "/*", localOriginOnly(peer));
  async function target(c: Context): Promise<Target> {
    const solutionId = c.req.param("solutionId")!,
      robotId = c.req.param("robotId")!;
    return service.resolveTarget({ solutionId, robotId }, async () => {
      const r = await robots.getRobotInfo(solutionId, robotId);
      const id = r.basicInfo?.thingsId?.trim();
      if (!r.address || !Number.isInteger(r.port) || r.port < 1 || r.port > 65535)
        throw new MappingError("Invalid robot endpoint.", 422);
      return {
        solutionId,
        robotId,
        address: r.address,
        port: r.port,
        identity: id && id !== "..." && id !== "—" && id !== "M000000000000" ? id : undefined,
      };
    });
  }
  app.get(root + "/status", async (c) => c.json(service.snapshot(await target(c))));
  app.post(root + "/inspect", async (c) => {
    const t = await target(c);
    await service.inspect(t);
    return c.json(service.snapshot(t), 202);
  });
  app.post(root + "/operations", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new MappingError("Invalid operation.", 422);
    const t = await target(c);
    await service.ready(t);
    const operationId = service.submit(t, body);
    return c.json({ operationId, snapshot: service.snapshot(t) }, 202);
  });
  app.get(root + "/operations/:id", async (c) =>
    c.json(service.operation(await target(c), c.req.param("id")!)),
  );
  app.get(root + "/runs/:runId/files/:kind", async (c) => {
    const k = c.req.param("kind")!;
    const t = await target(c);
    const run = c.req.param("runId")!;
    const { path, name, hash } = service.file(t, run, k);
    const check = createHash("sha256");
    for await (const chunk of createReadStream(path)) check.update(chunk);
    if (hash !== check.digest("hex") || hash !== service.file(t, run, k).hash)
      throw new MappingError("Cached file changed. Fetch it again.", 410);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Content-Type", k === "png" ? "image/png" : "application/zip");
    c.header("Content-Disposition", k === "png" ? "inline" : `attachment; filename="${name}"`);
    // Pass cancellation directly to the file stream and bound read-ahead to one chunk.
    const body = Readable.toWeb(createReadStream(path), { strategy: { highWaterMark: 1 } });
    return c.body(body as ReadableStream<Uint8Array>);
  });
  app.onError((err, c) => {
    if (err instanceof MappingError)
      return c.json({ error: "MAPPING_ERROR", message: err.message }, err.status);
    throw err;
  });
  return app;
}
