import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { preview } from './geometry.js';
import { digest, NavigationError, type Snapshot } from './points.js';
import type { Scope } from './pending.js';
import type { Point } from './types.js';

const kinds = ['carrier', 'charger', 'gate', 'elevator', 'other'] as const;
type Kind = (typeof kinds)[number];
export type SiteObject = {
  id: string;
  name: string;
  kind: Kind;
  revision: string;
  source: 'builtin' | 'custom';
  carrierType: string;
  installPointWkt: string;
  perceptionWkt: string;
  footprintWkt: string;
  kinematicsText: string;
};
type Reference = Scope & { deviceKey: string; vectorId: string; mapRevision: string; point: Point; objectId: string };
export type CarrierAction = { objectId: string; name: string; payload: string; type: string };
export type CarrierWrite = {
  operationId: string;
  state: 'sending' | 'accepted' | 'rejected' | 'unknown';
  objectId: string;
  name: string;
  type: string;
  at: number;
  reason?: string;
};
type Database = {
  loaded?: Record<string, string>;
  writes?: Record<string, CarrierWrite>;
  objects: SiteObject[];
  links: Reference[];
};
const key = (name: string) => name.trim().normalize('NFKC').toUpperCase();
const carrierTypes = ['cart', 'cubic', 'trailer'];
const trailerModel = '1dof_uncontraint_trailer';

function preset(name: string, type: string, footprintWkt = '', perceptionWkt = ''): SiteObject {
  const kinematics =
    type === 'trailer'
      ? { model: trailerModel, pivotal_point: 'POINT(-0.315 0.0)', rear_wheel_center: 'POINT(-1.254 0.0)' }
      : undefined;
  return {
    id: 'builtin:' + name.toLowerCase(),
    name,
    kind: type === 'charger' ? 'charger' : 'carrier',
    source: 'builtin',
    revision: '1',
    footprintWkt,
    perceptionWkt,
    carrierType: footprintWkt ? type : '',
    installPointWkt: footprintWkt ? 'POINT(0.0 0.0)' : '',
    kinematicsText: kinematics ? JSON.stringify(kinematics, null, 2) : '',
  };
}
function rectangle(front: number, back: number, y: number) {
  return `POLYGON((${front} ${y},${front} -${y},${back} -${y},${back} ${y},${front} ${y}))`;
}
function cart(name: string, x: number, y: number, l: number, r: number, b: number, t: number) {
  const leg = (a: number, c: number, d: number, e: number) => `((${a} ${d},${a} ${e},${c} ${e},${c} ${d},${a} ${d}))`;
  return preset(
    name,
    'cart',
    rectangle(x, -x, y),
    'MULTIPOLYGON(' + [leg(-r, -l, b, t), leg(l, r, b, t), leg(-r, -l, -t, -b), leg(l, r, -t, -b)].join(',') + ')',
  );
}
// Canonical object blocks in the formal catalog on pages 10 through 14.
// Cart leg coordinates are independent of the footprint bounds.
export const builtins = [
  preset('Empty', 'empty'),
  preset('bbc', 'cubic', rectangle(0, -0.48, 0.385)),
  cart('cart', 0.6, 0.49, 0.555, 0.605, 0.44, 0.49),
  cart('cart1', 0.65, 0.65, 0.625, 0.675, 0.625, 0.675),
  cart('cart2', 0.4, 0.4, 0.35, 0.4, 0.35, 0.4),
  preset('lazada', 'cubic', rectangle(0, -0.66, 0.365)),
  preset('rainbow', 'trailer', rectangle(-0.435, -1.435, 0.385)),
  preset('charger', 'charger', '', 'LINESTRING(0.2 0.3,0.3 0.0,0.2 -0.3)'),
  preset('trailer', 'trailer', rectangle(-0.435, -1.435, 0.425)),
];

// Project old combined records on read. Keep the original text on disk until the user saves an edit.
function splitLegacy(item: SiteObject): SiteObject {
  if (item.carrierType !== undefined || item.installPointWkt !== undefined) return item;
  const result = { ...item, carrierType: '', installPointWkt: '' };
  if (item.kind !== 'carrier' || !item.kinematicsText) return result;
  try {
    const value = JSON.parse(item.kinematicsText);
    if (value && typeof value === 'object' && !Array.isArray(value) && ('type' in value || 'install_point' in value)) {
      if (carrierTypes.includes(value.type)) result.carrierType = value.type;
      if (typeof value.install_point === 'string') result.installPointWkt = value.install_point;
      result.kinematicsText = value.kinematics === undefined ? '' : JSON.stringify(value.kinematics, null, 2);
    }
  } catch {
    // The legacy editor allowed arbitrary text. Leave it visible for manual repair.
  }
  return result;
}

function point(wkt: unknown) {
  const geometry = preview(wkt).geometry;
  return geometry?.type === 'POINT' ? geometry.paths[0][0] : null;
}

function parseKinematics(text: string, carrierType: string) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new NavigationError(422, 'INVALID_KINEMATICS_JSON');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ['name', 'type', 'install_point', 'kinematics', 'properties'].some((key) => key in value)
  )
    throw new NavigationError(422, 'KINEMATICS_OBJECT_REQUIRED');
  if (carrierType !== 'trailer') return;
  const pivot = point(value.pivotal_point),
    rear = point(value.rear_wheel_center);
  if (
    !pivot ||
    !rear ||
    pivot[0] <= rear[0] ||
    (value.model !== undefined && value.model !== trailerModel) ||
    Object.keys(value).some((key) => !['model', 'pivotal_point', 'rear_wheel_center'].includes(key))
  )
    throw new NavigationError(422, 'INVALID_TRAILER_KINEMATICS');
  return { model: trailerModel, pivotal_point: value.pivotal_point, rear_wheel_center: value.rear_wheel_center };
}

function objectFields(body: Record<string, unknown>) {
  function text(field: string) {
    const s = body[field] === undefined ? '' : body[field];
    if (typeof s !== 'string' || Buffer.byteLength(s) > 65536) throw new NavigationError(422, 'INVALID_OBJECT_TEXT');
    return s;
  }
  const carrier = body.kind === 'carrier';
  return {
    carrierType: carrier ? text('carrierType') : '',
    installPointWkt: carrier ? text('installPointWkt') : '',
    footprintWkt: text('footprintWkt'),
    perceptionWkt: text('perceptionWkt'),
    kinematicsText: text('kinematicsText'),
  };
}

export function previewObject(body: Record<string, unknown>) {
  return previewFields(objectFields(body), body.kind === 'carrier');
}

function previewFields(fields: ReturnType<typeof objectFields>, carrier: boolean) {
  const footprint = preview(fields.footprintWkt);
  const installPoint = preview(fields.installPointWkt);
  let kinematicsError: string | undefined;
  if (fields.kinematicsText.trim()) {
    try {
      parseKinematics(fields.kinematicsText, fields.carrierType);
    } catch (error) {
      if (!(error instanceof NavigationError)) throw error;
      kinematicsError = error.code;
    }
  }
  return {
    footprint:
      carrier && footprint.geometry && footprint.geometry.type !== 'POLYGON'
        ? { error: 'Use a POLYGON for the carrier footprint.' }
        : footprint,
    installPoint:
      installPoint.geometry && installPoint.geometry.type !== 'POINT'
        ? { error: 'Use a single POINT (x y) in meters.' }
        : installPoint,
    perception: preview(fields.perceptionWkt),
    kinematicsError,
  };
}

function objectDraft(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const kind = body.kind as Kind;
  if (!name || name.length > 100 || /[\x00-\x1f]/.test(name) || !kinds.includes(kind))
    throw new NavigationError(422, 'INVALID_NAME_OR_TYPE');
  const fields = objectFields(body);
  const check = previewFields(fields, kind === 'carrier');
  if (kind === 'carrier') {
    if (!carrierTypes.includes(fields.carrierType)) throw new NavigationError(422, 'CARRIER_TYPE_REQUIRED');
    if (!check.installPoint.geometry) throw new NavigationError(422, 'INSTALL_POINT_REQUIRED');
    if (!check.footprint.geometry) throw new NavigationError(422, 'POLYGON_FOOTPRINT_REQUIRED');
  }
  if (check.footprint.error || check.perception.error) throw new NavigationError(422, 'INVALID_WKT');
  if (check.kinematicsError) throw new NavigationError(422, check.kinematicsError);
  return { name, kind, ...fields };
}

export function carrierAction(item: SiteObject): CarrierAction {
  if (item.kind !== 'carrier') throw new NavigationError(422, 'NOT_A_CARRIER');
  const info = { objectId: item.id, name: item.name };
  if (item.id === 'builtin:empty')
    return { ...info, type: 'empty', payload: JSON.stringify({ type: 'empty', name: 'empty' }) };
  const { carrierType: type, installPointWkt: install_point } = item;
  if (!carrierTypes.includes(type)) throw new NavigationError(422, 'CARRIER_TYPE_REQUIRED');
  if (!point(install_point)) throw new NavigationError(422, 'INSTALL_POINT_REQUIRED');
  if (preview(item.footprintWkt).geometry?.type !== 'POLYGON')
    throw new NavigationError(422, 'POLYGON_FOOTPRINT_REQUIRED');
  const properties: Record<string, unknown> = { install_point, footprint: item.footprintWkt };
  if (item.perceptionWkt.trim()) {
    const g = preview(item.perceptionWkt).geometry;
    if (g?.type !== 'MULTIPOLYGON' || g.paths.length !== 4)
      throw new NavigationError(422, 'FOUR_LEG_MULTIPOLYGON_REQUIRED');
    properties.perception = { object: 'four_leg_cart', description: item.perceptionWkt };
  }
  if (type === 'trailer') {
    if (!item.kinematicsText.trim()) throw new NavigationError(422, 'TRAILER_KINEMATICS_REQUIRED');
    properties.kinematics = parseKinematics(item.kinematicsText, type);
  }
  const name = item.source === 'builtin' ? item.name : `studio-${item.id}-v${item.revision}`;
  return { ...info, type, payload: JSON.stringify({ name, type, properties }) };
}

export function chargerInfo(item: SiteObject) {
  const geometry = preview(item.perceptionWkt).geometry;
  if (item.kind !== 'charger' || geometry?.type !== 'LINESTRING' || geometry.paths[0].length !== 3)
    throw new NavigationError(422, 'CHARGER_V_SHAPE_REQUIRED');
  const [[x, y], [u, v], [a, b]] = geometry.paths[0];
  if (Math.abs((u - x) * (b - y) - (a - x) * (v - y)) < 1e-12)
    throw new NavigationError(422, 'CHARGER_V_SHAPE_REQUIRED');
  return JSON.stringify({
    type: 'charger',
    name: item.source === 'builtin' ? item.name : 'studio-' + item.id,
    properties: { perception: { object: 'v_shape', description: item.perceptionWkt } },
  });
}

const matches = (link: Reference, scope: Scope) =>
  link.solutionId === scope.solutionId && link.robotId === scope.robotId;
export class SiteObjects {
  private db: Database = { objects: [], links: [] };
  private readonly file?: string;
  constructor(directory?: string) {
    if (directory) {
      const dir = join(directory, '.site-objects');
      mkdirSync(dir, { recursive: true });
      this.file = join(dir, 'v1.json');
    }
  }
  private read() {
    if (this.file && existsSync(this.file)) {
      const db: Database = JSON.parse(readFileSync(this.file, 'utf8'));
      if (
        !Array.isArray(db.links) ||
        !Array.isArray(db.objects) ||
        db.objects.some((o) => o.source !== 'custom' || o.id.startsWith('builtin:'))
      )
        throw new NavigationError(503, 'CATALOG_INVALID');
      this.db = db;
    }
    return this.db;
  }
  // Update the catalog and its references in one atomic data store snapshot.
  private change<T>(edit: (db: Database) => T): T {
    const file = this.file;
    const lock = file && file + '.lock';
    let fd: number | undefined;
    try {
      if (lock) fd = openSync(lock, 'wx', 0o600);
      const db = structuredClone(this.read());
      const result = edit(db);
      if (file) {
        const temp = file + '.' + randomUUID();
        const output = openSync(temp, 'wx', 0o600);
        try {
          try {
            writeFileSync(output, JSON.stringify(db));
            fsyncSync(output);
          } finally {
            closeSync(output);
          }
          renameSync(temp, file);
        } finally {
          if (existsSync(temp)) unlinkSync(temp);
        }
      }
      this.db = db;
      return result;
    } finally {
      if (fd !== undefined && lock) {
        closeSync(fd);
        unlinkSync(lock);
      }
    }
  }
  lastWrite(device: string) {
    return this.read().writes?.[digest(device)];
  }
  loaded(device: string) {
    return this.read().loaded?.[digest(device)];
  }
  resetDevice(device: string) {
    this.change((db) => {
      delete db.writes?.[digest(device)];
      delete db.loaded?.[digest(device)];
    });
  }
  record(device: string, write: CarrierWrite, payload?: string) {
    this.change((db) => {
      const key = digest(device);
      (db.writes ??= {})[key] = write;
      if (write.state === 'accepted') {
        if (payload && write.type !== 'empty' && JSON.parse(payload).properties?.perception)
          (db.loaded ??= {})[key] = payload;
        else delete db.loaded?.[key];
      }
    });
  }
  list() {
    const db = this.read();
    return [...builtins, ...db.objects].map(splitLegacy).map((item) => {
      let issue: string | undefined, deviceName: string | undefined;
      if (item.kind === 'carrier') {
        try {
          deviceName = JSON.parse(carrierAction(item).payload).name;
        } catch (error) {
          issue = error instanceof Error ? error.message : 'Invalid carrier';
        }
      }
      if (item.kind === 'charger') {
        try {
          chargerInfo(item);
        } catch {
          issue = 'CHARGER_V_SHAPE_REQUIRED';
        }
      }
      return { ...item, issue, deviceName, references: db.links.filter((l) => l.objectId === item.id).length };
    });
  }
  add(body: Record<string, unknown>) {
    const item: SiteObject = { ...objectDraft(body), source: 'custom', id: randomUUID(), revision: '1' };
    return this.change((db) => {
      if ([...builtins, ...db.objects].some((o) => key(o.name) === key(item.name)))
        throw new NavigationError(409, 'NAME_ALREADY_EXISTS');
      db.objects.push(item);
      return item;
    });
  }
  update(id: string, body: Record<string, unknown>, inUse: boolean) {
    return this.change((db) => {
      if (id.startsWith('builtin:')) throw new NavigationError(403, 'BUILT_IN_OBJECT');
      const item = db.objects.find((o) => o.id === id);
      if (!item) throw new NavigationError(404, 'OBJECT_NOT_FOUND');
      if (item.revision !== body.revision) throw new NavigationError(409, 'OBJECT_CHANGED');
      if (inUse) throw new NavigationError(409, 'OBJECT_IN_USE');
      const draft = objectDraft(body);
      if ([...builtins, ...db.objects].some((o) => o.id !== id && key(o.name) === key(draft.name)))
        throw new NavigationError(409, 'NAME_ALREADY_EXISTS');
      return Object.assign(item, draft, { revision: String(Number(item.revision) + 1) });
    });
  }
  remove(id: string, revision: string | undefined, inUse: boolean) {
    this.change((db) => {
      if (id.startsWith('builtin:')) throw new NavigationError(403, 'BUILT_IN_OBJECT');
      const item = db.objects.find((o) => o.id === id);
      if (!item) throw new NavigationError(404, 'OBJECT_NOT_FOUND');
      if (item.revision !== revision || inUse || db.links.some((l) => l.objectId === id))
        throw new NavigationError(409, 'OBJECT_CHANGED_OR_IN_USE');
      db.objects = db.objects.filter((o) => o !== item);
    });
  }
  cleanup(solutionId: string, robotId?: string) {
    const keep = (l: Reference) => l.solutionId !== solutionId || (!!robotId && robotId !== l.robotId);
    if (this.read().links.some((l) => !keep(l)))
      this.change((db) => {
        db.links = db.links.filter(keep);
      });
  }
  private bindings(db: Database, scope: Scope, snapshot: Snapshot) {
    const { deviceKey, vectorId, mapRevision } = snapshot.binding;
    const links = db.links.filter((l) => matches(l, scope) && l.deviceKey === deviceKey && l.vectorId === vectorId);
    const byId = new Map(links.map((l) => [l.point.id, l]));
    const points = snapshot.points.map((p) => {
      const l = byId.get(p.id);
      if (!l) return p;
      const stale = l.mapRevision !== mapRevision || p.x !== l.point.x || p.y !== l.point.y;
      return { ...p, objectId: l.objectId, bindingInvalid: stale };
    });
    const ids = new Set(snapshot.points.map((p) => p.id));
    const orphanBindings = links
      .filter((l) => !ids.has(l.point.id))
      .map((l) => ({ pointId: l.point.id, pointName: l.point.name, objectId: l.objectId }));
    const revisions = new Map(db.objects.map((o) => [o.id, o.revision]));
    const bindingsVersion = digest(links.map((l) => [l, revisions.get(l.objectId)]));
    return { points, bindingsVersion, orphanBindings };
  }
  bound(scope: Scope, snapshot: Snapshot) {
    return this.bindings(this.read(), scope, snapshot);
  }
  bind(scope: Scope, snapshot: Snapshot, id: string, body: Record<string, unknown>) {
    return this.change((db) => {
      if (
        body.pointsVersion !== snapshot.pointsVersion ||
        body.bindingsVersion !== this.bindings(db, scope, snapshot).bindingsVersion
      )
        throw new NavigationError(409, 'POINTS_STALE');
      const point = snapshot.points.find((p) => p.id === id);
      const objectId = body.objectId;
      if (
        objectId !== null &&
        (!point || typeof objectId !== 'string' || ![...builtins, ...db.objects].some((o) => o.id === objectId))
      )
        throw new NavigationError(422, 'INVALID_BINDING');
      const { deviceKey, vectorId, mapRevision } = snapshot.binding;
      db.links = db.links.filter(
        (l) => !(matches(l, scope) && l.deviceKey === deviceKey && l.vectorId === vectorId && l.point.id === id),
      );
      if (point && objectId !== null) db.links.push({ ...scope, deviceKey, vectorId, mapRevision, point, objectId });
      return this.bindings(db, scope, snapshot);
    });
  }
  freeze(scope: Scope, snapshot: Snapshot, points: Point[], version: unknown) {
    const db = this.read();
    const bound = this.bindings(db, scope, snapshot);
    const selected = new Set(points.map((p) => p.id));
    if (version !== undefined && version !== bound.bindingsVersion) throw new NavigationError(409, 'BINDINGS_CHANGED');
    const links = new Map<string, SiteObject>();
    for (const p of bound.points) {
      if (!('objectId' in p)) continue;
      const record = [...builtins, ...db.objects].find((o) => o.id === p.objectId);
      const item = record && splitLegacy(record);
      if (!selected.has(p.id) && item?.kind !== 'charger') continue;
      if (!item || p.bindingInvalid) throw new NavigationError(409, 'STALE_OBJECT_BINDING');
      if (item.kind === 'carrier') carrierAction(item);
      if (item.kind === 'charger' && selected.has(p.id)) chargerInfo(item);
      links.set(p.id, item);
    }
    if (links.size && version === undefined) throw new NavigationError(409, 'BINDINGS_CHANGED');
    return links;
  }
  manual(body: Record<string, unknown>) {
    if (body.action === 'clear') return carrierAction(builtins[0]);
    const item = [...builtins, ...this.read().objects].find((o) => o.id === body.objectId);
    if (!item || item.id === 'builtin:empty' || body.action !== 'set' || body.revision !== item.revision)
      throw new NavigationError(422, 'INVALID_CARRIER');
    return carrierAction(splitLegacy(item));
  }
}
