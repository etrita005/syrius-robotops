import { Hono, type Context } from 'hono';
import { AppError } from '../errors/appErrors.js';
import type { Body } from '../services/navigation/controller.js';
import { NavigationError } from '../services/navigation/points.js';
import type { NavigationService } from '../services/navigation/service.js';
import { Simulator } from '../services/navigation/simulator.js';
import { localOriginOnly } from './robotVisualizationRoutes.js';

const proof = ['pageInstanceId', 'controlEpoch', 'leaseToken'];
const fields = {
  tasks: [
    ...proof,
    'requestId',
    'expectedTaskId',
    'mode',
    'pointIds',
    'pointsVersion',
    'rounds',
    'visualizationPageInstanceId',
    'confirmLiveMotion',
  ],
  stop: [...proof, 'requestId', 'taskId', 'reason'],
  heartbeat: proof,
  revoke: ['pageInstanceId'],
  verify: ['taskId'],
};

async function input(c: Context, keys?: string[]): Promise<Body> {
  const body = await c.req.json().catch(() => null);
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    (keys && Object.keys(body).some((key) => !keys.includes(key)))
  )
    throw new NavigationError(422, 'INVALID_INPUT');
  return body;
}

export function createNavigationRoutes(service: NavigationService, peer?: (context: Context) => string | undefined) {
  const router = new Hono();
  const base = '/api/solutions/:solutionId/robots/:robotId/navigation';
  const scope = (c: Context) => ({ solutionId: c.req.param('solutionId')!, robotId: c.req.param('robotId')! });
  router.use(`${base}/*`, localOriginOnly(peer));
  router.use('/api/navigation/alerts', localOriginOnly(peer));
  router.onError((error, c) => {
    if (error instanceof NavigationError) return c.json({ error: error.code, message: error.message }, error.status);
    if (error instanceof AppError) return c.json({ error: error.code, message: error.message }, error.statusCode);
    return c.json({ error: 'DEVICE_UNAVAILABLE', message: 'Navigation unavailable' }, 503);
  });
  router.get('/api/navigation/alerts', async (c) => c.json(await service.restoreAlerts()));
  router.get(`${base}/status`, async (c) => {
    const controller = await service.resolve(scope(c));
    return c.json(controller.status(scope(c)));
  });
  router.get(`${base}/points`, async (c) => {
    if (new URL(c.req.url).search) throw new NavigationError(422, 'INVALID_INPUT');
    return c.json(
      await service.points(scope(c), c.req.header('X-Navigation-Sketch-Id'), c.req.header('X-Visualization-Page')),
    );
  });
  for (const action of Object.keys(fields) as (keyof typeof fields)[]) {
    router.post(`${base}/${action}`, async (c) => {
      const body = await input(c, fields[action]);
      const alias = scope(c);
      if (action === 'verify') return c.json(service.verify(alias, body.taskId));
      const controller = await service.resolve(alias);
      switch (action) {
        case 'tasks':
          return c.json(service.create(controller, alias, body), 202);
        case 'heartbeat':
          return c.json(controller.heartbeat(alias, body));
        case 'revoke':
          return c.json(controller.revoke(alias, body.pageInstanceId));
        case 'stop':
          return c.json(controller.command(alias, action, body));
      }
    });
  }
  if (service.mock) {
    router.get(`${base}/simulator/calls`, async (c) => {
      const { device } = await service.resolve(scope(c));
      if (!(device instanceof Simulator)) throw new NavigationError(404, 'NOT_FOUND');
      return c.json(device.calls);
    });
    router.post(`${base}/simulator/:action`, async (c) => {
      const body = await input(c);
      return c.json(service.simulate(await service.resolve(scope(c)), scope(c), c.req.param('action'), body));
    });
  }
  return router;
}
