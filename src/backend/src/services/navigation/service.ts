import { SiteObjects } from './siteObjects.js';
import { LRUCache } from 'lru-cache';
import { join } from 'node:path';
import { SSH_PASSWORD, SSH_USERNAME } from '../../config.js';
import { createLiveNavigationAdapter } from '../../navigation/live.js';
import { NavigationChannels } from '../../navigation/channels.js';
import { MarieHttp } from '../../navigation/marie.js';
import { NavigationController, type Body, type Approval } from './controller.js';
import { PendingStore, type Scope } from './pending.js';
import { NavigationError } from './points.js';
import { Simulator } from './simulator.js';
import type { VisualizationRobotSnapshot } from '../robotVisualizationService.js';
import type { NavigationAdapter } from './types.js';

type Robot = { address: string; port: number };
type Options = {
  mock: boolean;
  directory?: string;
  robots: { get(solutionId: string, robotId: string): Promise<Robot> };
  broadcast: (status: ReturnType<NavigationController['status']> & { alertOnly?: boolean }) => void;
  loopbackPorts?: { marie: number; vrs: number };
  verifyHost?: (address: string, port: number, key: Buffer) => boolean;
};
type Entry = { controller: NavigationController; scopes: Map<string, Scope> };

type Page = Scope & { key: string; identity: string; webSocketUrl: string; generation: number; approval?: Approval };
const endpoint = (address: string, port: number) => JSON.stringify([address.toLowerCase(), port]);
const pageKey = (scope: Scope, page: string) => JSON.stringify([scope.solutionId, scope.robotId, page.toLowerCase()]);

export class NavigationService {
  private readonly pages = new LRUCache<string, Page>({ max: 128 });
  private readonly devices = new Map<string, Entry>();
  private readonly store: PendingStore;
  private readonly closed = new Set<string>();
  private shuttingDown = false;
  readonly catalog: SiteObjects;

  constructor(private readonly options: Options) {
    this.catalog = new SiteObjects(
      options.directory && (options.mock ? join(options.directory, 'navigation-mock') : options.directory),
    );
    this.store = new PendingStore(
      options.directory && join(options.directory, options.mock ? 'navigation-mock' : 'navigation-live'),
    );
    if (options.mock) {
      for (const record of this.store.records.values()) {
        const scope = { solutionId: record.solutionId, robotId: record.robotId };
        const simulator = new Simulator(record.deviceKey);
        // Reconstruct only the unresolved behavior for stop verification.
        simulator.current = record.behaviorId;
        this.install(record.deviceKey, scope, simulator);
      }
    }
  }
  get mock() {
    return this.options.mock;
  }
  private install(key: string, scope: Scope, device: NavigationAdapter) {
    const scopes = this.devices.get(key)?.scopes ?? new Map<string, Scope>();
    scopes.set(JSON.stringify(scope), scope);
    const mock = this.mock && device instanceof Simulator;
    const controller = new NavigationController(
      key,
      device,
      mock ? device.binding : null,
      mock || !!device.begin,
      this.store,
      () => {
        for (const alias of scopes.values()) this.options.broadcast(controller.status(alias));
        const owner = controller.owner;
        if (owner && !scopes.has(JSON.stringify({ solutionId: owner.solutionId, robotId: owner.robotId }))) {
          this.options.broadcast({ ...controller.status(owner), alertOnly: true });
        }
      },
      mock ? device.random : undefined,
      undefined,
      this.devices.get(key)?.controller.status(scope).revision,
      this.catalog,
    );
    this.devices.set(key, { controller, scopes });
    return controller;
  }

  private async connection(scope: Scope) {
    const { solutionId, robotId } = scope;
    if ([solutionId, robotId].some((s) => !s || /[/\\\0]/.test(s) || s === '.' || s === '..'))
      throw new NavigationError(422, 'INVALID_SCOPE');
    const { address, port } = await this.options.robots.get(solutionId, robotId);
    if (this.shuttingDown) throw new NavigationError(503, 'SHUTDOWN');
    if (this.options.loopbackPorts && address !== '127.0.0.1') throw new NavigationError(403, 'INVALID_SCOPE');
    return {
      address,
      port,
      ssh:
        port === 22
          ? undefined
          : { port, username: SSH_USERNAME, password: SSH_PASSWORD, verifyHost: this.options.verifyHost },
    };
  }

  openPage(scope: Scope, id: string, robot: VisualizationRobotSnapshot, webSocketUrl: string) {
    const registration = pageKey(scope, id);
    if (this.mock || this.closed.has(registration) || this.shuttingDown) return;
    const key = endpoint(robot.address, robot.sshPort);
    this.pages.set(registration, { ...scope, key, identity: robot.thingsId || key, webSocketUrl, generation: 0 });
  }

  async points(scope: Scope, sketchId?: string, visual?: string) {
    if (this.mock) {
      const controller = await this.resolve(scope);
      const result = await controller.points();
      return { ...result, ...this.catalog.bound(scope, controller.currentSnapshot!), simulated: true };
    }
    const connection = await this.connection(scope);
    if (!sketchId?.trim() || sketchId.includes(',')) throw new NavigationError(503, 'MAP_UNVERIFIED');
    if (connection.ssh && !connection.ssh.verifyHost) throw new NavigationError(503, 'SSH_HOST_UNVERIFIED');
    const key = endpoint(connection.address, connection.port);
    const registration = visual && pageKey(scope, visual);
    const page = registration ? this.pages.get(registration) : undefined;
    if (visual && (!page || page.key !== key)) throw new NavigationError(409, 'MAP_SESSION_CHANGED');
    const generation = page && ++page.generation;
    if (page) page.approval = undefined;
    const link = new NavigationChannels();
    try {
      const { marie } = await link.open(connection, null, this.options.loopbackPorts?.marie);
      const result = await new MarieHttp(marie, link.signal).sketchPoints(sketchId);
      if (!registration || !page) return result;
      if (this.pages.get(registration) !== page || generation !== page.generation)
        throw new NavigationError(409, 'SUPERSEDED');
      const { vectorId, mapRevision, points, warnings, pointsVersion } = result;
      const snapshot = {
        binding: { deviceKey: key, vectorId, mapRevision, frame: 'map', unit: 'm' as const },
        points,
        warnings,
        pointsVersion,
      };
      page.approval = {
        view: { deviceKey: key, identity: page.identity, webSocketUrl: page.webSocketUrl, sketchId },
        snapshot,
      };
      const controller = this.devices.get(key)?.controller;
      if (controller?.ownsScope(scope)) controller.inspectPoints(snapshot);
      return { ...result, ...this.catalog.bound(scope, snapshot), canControl: true, reason: null };
    } catch (error) {
      if (error instanceof NavigationError) throw error;
      throw new NavigationError(503, 'POINTS_REFRESH_FAILED');
    } finally {
      link.close();
    }
  }

  async resolve(scope: Scope) {
    const { solutionId, robotId } = scope;
    const { address, port, ssh } = await this.connection(scope);
    const key = endpoint(address, port);
    const alias = JSON.stringify(scope);
    for (const [prior, entry] of this.devices) {
      if (prior !== key && entry.scopes.delete(alias)) {
        const owner = entry.controller.owner;
        if (owner?.solutionId === solutionId && owner.robotId === robotId) entry.controller.halt('IDENTITY_CHANGED');
      }
    }
    const entry = this.devices.get(key);
    if (entry) {
      entry.scopes.set(alias, scope);
      return entry.controller;
    }
    const device = this.mock
      ? new Simulator(key)
      : createLiveNavigationAdapter(
          { address, ssh },
          this.store.records.get(key)?.behaviorId,
          this.options.loopbackPorts,
        );
    return this.install(key, scope, device);
  }

  closePage(scope: Scope, page: string) {
    this.pages.delete(pageKey(scope, page));
    this.closed.add(pageKey(scope, page));
  }
  create(controller: NavigationController, scope: Scope, body: Body) {
    if (this.shuttingDown) throw new NavigationError(503, 'SHUTDOWN');
    for (const page of [body.pageInstanceId, body.visualizationPageInstanceId]) {
      if (
        typeof page === 'string' &&
        this.closed.has(JSON.stringify([scope.solutionId, scope.robotId, page.toLowerCase()]))
      )
        throw new NavigationError(409, 'PAGE_CLOSED');
    }
    if (this.mock) return controller.command(scope, 'tasks', body);
    const visual = body.visualizationPageInstanceId;
    if (typeof visual !== 'string') throw new NavigationError(403, 'VISUALIZATION_REQUIRED');
    const page = this.pages.get(pageKey(scope, visual));
    if (!page || page.key !== controller.key) throw new NavigationError(403, 'VISUALIZATION_REQUIRED');
    if (!page.approval) throw new NavigationError(409, 'POINTS_STALE');
    return controller.command(scope, 'tasks', body, page.approval);
  }
  private objectInUse(id: string) {
    return [...this.devices.values()].some((entry) => entry.controller.uses(id));
  }
  updateObject(id: string, body: Body) {
    return this.catalog.update(id, body, this.objectInUse(id));
  }
  removeObject(id: string, revision: string | undefined) {
    this.catalog.remove(id, revision, this.objectInUse(id));
  }
  private registered(scope: Scope, controller: NavigationController, body: Body) {
    if (this.mock) return;
    const visual = body.visualizationPageInstanceId;
    const page = typeof visual === 'string' ? this.pages.get(pageKey(scope, visual)) : undefined;
    if (!page || page.key !== controller.key || this.shuttingDown)
      throw new NavigationError(403, 'VISUALIZATION_REQUIRED');
    return page;
  }
  async bind(scope: Scope, id: string, body: Body) {
    const controller = await this.resolve(scope);
    const page = this.registered(scope, controller, body);
    const snapshot = this.mock ? controller.currentSnapshot : page?.approval?.snapshot;
    if (!snapshot) throw new NavigationError(409, 'POINTS_STALE');
    return this.catalog.bind(scope, snapshot, id, body);
  }
  async carrier(scope: Scope, body: Body) {
    const controller = await this.resolve(scope);
    const page = this.registered(scope, controller, body);
    return controller.manualCarrier(
      scope,
      body,
      page?.identity,
      () => !this.shuttingDown && this.registered(scope, controller, body) === page,
    );
  }
  verify(scope: Scope, taskId: unknown) {
    // A removed/reassigned robot must never redirect a stop to its new address.
    for (const { controller } of this.devices.values()) {
      const owner = controller.owner;
      if (
        owner?.solutionId !== scope.solutionId ||
        owner.robotId !== scope.robotId ||
        controller.status(scope).taskId !== taskId
      )
        continue;
      controller.verify(taskId);
      return controller.status(scope);
    }
    throw new NavigationError(409, 'TASK_CONFLICT');
  }
  detachSolution(solutionId: string, robotId?: string) {
    for (const [key, page] of this.pages) {
      if (page.solutionId === solutionId && (!robotId || page.robotId === robotId)) this.pages.delete(key);
    }
  }
  closeSolution(solutionId: string, robotId?: string) {
    this.detachSolution(solutionId, robotId);
    for (const { controller } of this.devices.values()) {
      const owner = controller.owner;
      if (owner?.solutionId === solutionId && (!robotId || owner.robotId === robotId))
        controller.halt(robotId ? 'IDENTITY_CHANGED' : 'SOLUTION_CLOSED');
    }
  }
  async shutdown() {
    this.shuttingDown = true;
    await Promise.all([...this.devices.values()].map(({ controller }) => controller.shutdown()));
  }
  async restoreAlerts() {
    if (!this.mock) {
      for (const record of this.store.records.values()) {
        if (this.devices.has(record.deviceKey)) continue;
        const { solutionId, robotId } = record;
        try {
          const robot = await this.connection({ solutionId, robotId });
          if (endpoint(robot.address, robot.port) === record.deviceKey) await this.resolve({ solutionId, robotId });
        } catch {
          // Missing registrations cannot be used to contact the original device.
        }
      }
    }
    return this.alerts();
  }
  alerts() {
    return [...this.devices.values()].flatMap(({ controller }) => {
      if (!controller.owner) return [];
      const status = controller.status(controller.owner);
      return status.state === 'Unconfirmed' ? [status] : [];
    });
  }
  simulate(controller: NavigationController, scope: Scope, action: string, body: Body) {
    const device = controller.device;
    if (!this.mock || !(device instanceof Simulator)) throw new NavigationError(404, 'NOT_FOUND');
    if (action === 'reset') {
      const { scenario = 'default', random } = body;
      if (
        typeof scenario !== 'string' ||
        (random !== undefined && (typeof random !== 'number' || !(random >= 0 && random < 1)))
      )
        throw new NavigationError(422, 'INVALID_SCENARIO');
      const simulator = new Simulator(controller.key, scenario, random === undefined ? Math.random : () => random);
      controller.dispose();
      this.store.clear(controller.key);
      this.catalog.resetDevice(controller.key);
      controller = this.install(controller.key, scope, simulator);
      this.options.broadcast(controller.status(scope));
    } else if (action === 'map') {
      const { vectorId, mapRevision } = body;
      device.binding =
        typeof vectorId === 'string' && vectorId && typeof mapRevision === 'string' && mapRevision
          ? { deviceKey: controller.key, vectorId, mapRevision, frame: 'map', unit: 'm' }
          : null;
      controller.changeMap(device.binding);
    } else if (action === 'feedback') {
      const distance = body.distanceRemaining;
      if (!device.current || !(typeof distance === 'number' && Number.isFinite(distance) && distance >= 0))
        throw new NavigationError(422, 'INVALID_FEEDBACK');
      device.emit({ type: 'feedback', behaviorId: device.current, distanceRemaining: distance });
    } else if (action === 'confirm-stop' || action === 'result') {
      const code = action === 'confirm-stop' ? 1 : body.errorCode;
      if (typeof code !== 'number' || !Number.isInteger(code)) throw new NavigationError(422, 'INVALID_RESULT');
      device.result(
        code,
        typeof body.behaviorId === 'string' ? body.behaviorId : device.current,
        typeof body.message === 'string' ? body.message : undefined,
      );
    } else if (
      action === 'carrier' &&
      (body.outcome === 'accept' || body.outcome === 'reject' || body.outcome === 'unknown')
    ) {
      device.carrierResult = body.outcome;
    } else throw new NavigationError(404, 'NOT_FOUND');
    return controller.status(scope);
  }
}
