import { Hono } from "hono";
import { RobotService, buildRobotInfoKey } from "../services/robotService.js";
import { RobotPowerService, type RobotPowerAction } from "../services/robotPowerService.js";
import { RobotCsvService } from "../services/robotCsvService.js";
import { AppError } from "../errors/appErrors.js";
import { createLogger } from "../logger/index.js";

const log = createLogger("RobotRoutes");

function isRobotPowerAction(value: unknown): value is RobotPowerAction {
  return value === "shutdown" || value === "reboot";
}

export function createRobotRoutes(
  robotService: RobotService,
  robotPowerService: RobotPowerService
): Hono {
  const router = new Hono();
  const robotCsvService = new RobotCsvService(robotService);

  router.get("/csv-template", (c) => {
    return new Response(robotCsvService.getTemplate(), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="robot-import-template.csv"',
        "Cache-Control": "no-store",
      },
    });
  });

  router.get("/export", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    try {
      const csv = await robotCsvService.exportCsv(solutionId);
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="robots-${solutionId}-${timestamp}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      log.error({ solutionId, err: (err as Error).message }, "Robot CSV export failed");
      return c.json({ error: "ROBOT_EXPORT_FAILED", message: "Failed to export robots." }, 500);
    }
  });

  router.post("/import", async (c) => {
    const solutionId = c.req.param("solutionId")!;

    let body: Record<string, unknown>;
    try {
      body = (await c.req.parseBody()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "INVALID_INPUT", message: "Failed to parse request body." }, 400);
    }

    const file = body["file"] as
      | { name?: string; arrayBuffer?: () => Promise<ArrayBuffer> }
      | undefined;
    if (!file || typeof file.arrayBuffer !== "function") {
      return c.json({ error: "INVALID_INPUT", message: "CSV file is required as multipart form-data." }, 400);
    }

    const fileName = file.name ?? "";
    if (!fileName.toLowerCase().endsWith(".csv")) {
      return c.json({ error: "UNSUPPORTED_FILE_TYPE", message: "Only .csv files are supported." }, 400);
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (buffer.length === 0) {
        return c.json({ error: "INVALID_INPUT", message: "CSV file is empty." }, 400);
      }

      const result = await robotCsvService.importCsv(solutionId, buffer);
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      log.error({ solutionId, err: (err as Error).message }, "Robot CSV import failed");
      return c.json({
        error: "ROBOT_IMPORT_FAILED",
        message: "Failed to import robots. Check the robot list before retrying because earlier rows may have been imported.",
      }, 500);
    }
  });

  router.get("/info", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    try {
      const robots = await robotService.getRobotInfoList(solutionId);
      return c.json(robots);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.get("/info/:robotId", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    try {
      const robot = await robotService.getRobotInfo(solutionId, robotId);
      return c.json(robot);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.get("/memstore-key/:robotId", (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    return c.json({ key: buildRobotInfoKey(solutionId, robotId) });
  });

  router.get("/", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    try {
      const robots = await robotService.list(solutionId);
      return c.json(robots);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.get("/:robotId", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    try {
      const robot = await robotService.get(solutionId, robotId);
      return c.json(robot);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.post("/", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const input = await c.req.json();
    if (!input.address) {
      return c.json({ error: "INVALID_INPUT", message: "address is required." }, 400);
    }
    try {
      const robot = await robotService.create(solutionId, input);
      return c.json(robot, 201);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.post("/:robotId/power", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "INVALID_INPUT", message: "A JSON body with an action is required." }, 400);
    }

    const action = (body as { action?: unknown } | null)?.action;
    if (!isRobotPowerAction(action)) {
      return c.json({ error: "INVALID_INPUT", message: "action must be 'shutdown' or 'reboot'." }, 400);
    }

    try {
      await robotPowerService.execute(solutionId, robotId, action);
      return c.json({ ok: true, robotId, action });
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      log.error({ robotId, action, err: (err as Error).message }, "Robot power action failed");
      return c.json(
        { error: "POWER_ACTION_FAILED", message: (err as Error).message },
        502
      );
    }
  });

  router.put("/:robotId", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    const patch = await c.req.json();
    try {
      const robot = await robotService.update(solutionId, robotId, patch);
      return c.json(robot);
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.delete("/:robotId", async (c) => {
    const solutionId = c.req.param("solutionId")!;
    const robotId = c.req.param("robotId")!;
    try {
      await robotService.remove(solutionId, robotId);
      return c.json({ ok: true });
    } catch (err) {
      if (err instanceof AppError) {
        return c.json({ error: err.code, message: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  return router;
}
