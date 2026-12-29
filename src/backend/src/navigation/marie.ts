import type { Point, Pose, RawPoint } from '../services/navigation/types.js';
import { digest, NavigationError, readPointPages, safeTarget } from '../services/navigation/points.js';

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

function vectorPath(id: string) {
  if (!id || id === '.' || id === '..' || /[\\/\x00-\x1f]/.test(id)) throw new Error('INVALID_VECTOR');
  return `/vectors/${encodeURIComponent(id)}`;
}

export class MarieHttp {
  constructor(
    private readonly origin: string,
    private readonly signal: AbortSignal,
    private readonly timeout = 3000,
  ) {}

  private async request(path: string, body?: object) {
    this.signal.throwIfAborted();
    const abort = new AbortController();
    const cancel = () => abort.abort();
    this.signal.addEventListener('abort', cancel);
    const timer = setTimeout(cancel, this.timeout);
    try {
      const response = await fetch(this.origin + path, {
        signal: abort.signal,
        redirect: 'error',
        ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (body && [502, 503, 504].includes(response.status)) throw new NavigationError(503, 'ROUTE_UNAVAILABLE');
      if (response.status !== 200 || !response.body) throw new Error();
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 8 * 1024 * 1024) throw new Error();
        chunks.push(value);
      }
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      return { raw, data: JSON.parse(raw) as unknown };
    } catch (error) {
      if (error instanceof NavigationError) throw error;
      if (body && abort.signal.aborted && !this.signal.aborted) throw new NavigationError(503, 'ROUTE_TIMEOUT');
      if (!body) throw new Error('MARIE_REQUEST_FAILED');
      throw new NavigationError(503, 'MARIE_REQUEST_FAILED');
    } finally {
      clearTimeout(timer);
      this.signal.removeEventListener('abort', cancel);
      cancel();
    }
  }

  async vectorForSketch(sketchId: string) {
    const vectors = field((await this.request('/vectors')).data, 'vectors');
    const invalid = new NavigationError(503, 'MAP_UNVERIFIED');
    if (!Array.isArray(vectors)) throw invalid;
    let match: string | undefined;
    for (const vector of vectors) {
      const ids = field(vector, 'sketch_ids');
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw invalid;
      if (!ids.includes(sketchId)) continue;
      const id = field(vector, 'id');
      if (match || typeof id !== 'string' || !id.trim()) throw invalid;
      try {
        vectorPath(id);
      } catch {
        throw invalid;
      }
      match = id;
    }
    if (!match || vectors.filter((v) => field(v, 'id') === match).length !== 1) throw invalid;
    const vector = vectors.find((v) => field(v, 'id') === match);
    const mapRevision = digest([
      match,
      sketchId,
      field(vector, 'revision'),
      field(vector, 'version'),
      field(vector, 'sketch_ids'),
      field(vector, 'cell_count'),
      field(vector, 'layer_count'),
      field(vector, 'connection_count'),
    ]);
    return { vectorId: match, mapRevision };
  }

  async sketchPoints(sketchId: string) {
    const { vectorId, mapRevision } = await this.vectorForSketch(sketchId);
    const { points, warnings } = await readPointPages(vectorId, (id, offset, limit) =>
      this.items(vectorPath(id), offset, limit),
    );
    if ((await this.vectorForSketch(sketchId)).mapRevision !== mapRevision)
      throw new NavigationError(503, 'MAP_UNVERIFIED');
    return {
      vectorId,
      sketchId,
      mapRevision,
      frame: 'map',
      unit: 'm',
      points,
      warnings,
      pointsVersion: digest([mapRevision, points]),
      canControl: false,
      reason: 'VISUALIZATION_REQUIRED',
    };
  }

  async page(vectorId: string, offset: number, limit: number): Promise<RawPoint[]> {
    const path = vectorPath(vectorId);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error('INVALID_PAGE');
    }
    if (offset === 0) {
      const { data } = await this.request('/vectors');
      const vectors = Array.isArray(data) ? data : field(data, 'vectors');
      if (!Array.isArray(vectors) || !vectors.some((v) => v === vectorId || field(v, 'id') === vectorId)) {
        throw new Error('VECTOR_NOT_FOUND');
      }
    }
    return this.items(path, offset, limit);
  }

  private async items(path: string, offset: number, limit: number): Promise<RawPoint[]> {
    const query = new URLSearchParams({ filter: 'labels IS NOT NULL', limit: String(limit), offset: String(offset) });
    const { data } = await this.request(`${path}/collections/cell/items?${query}`);
    const items = field(data, 'items') ?? field(data, 'features');
    if (!Array.isArray(items) || items.length > limit) throw new Error('INVALID_POINT_PAGE');
    return items.map((item) => {
      const properties = field(item, 'properties');
      const coordinates = field(field(properties, 'node'), 'coordinates');
      const [x, y] = Array.isArray(coordinates) ? coordinates : [];
      return { name: field(properties, 'LocationYamlExporterGenID'), x, y };
    });
  }

  async plan(vectorId: string, pose: Pose, target: Point): Promise<string> {
    if (!Number.isFinite(pose.x) || !Number.isFinite(pose.y)) throw new Error('INVALID_POSE');
    if (!safeTarget(target.name)) throw new Error('UNSAFE_TARGET');
    const { raw, data } = await this.request(`${vectorPath(vectorId)}/routes?mode=sync`, {
      name: 'RobotOps navigation',
      pois: {
        source_filter: `S_CONTAINS(space, POINT(${pose.x} ${pose.y}))`,
        target_filter: `LocationYamlExporterGenID = '${target.name}'`,
      },
      multi_targets_strategy: 'closest',
      preference: 'fastest',
    });
    const routeError = field(data, 'error');
    if (routeError === 'NO_PATH' || field(routeError, 'code') === 'NO_PATH') throw new NavigationError(503, 'NO_PATH');
    const features = field(data, 'features');
    if (
      field(data, 'error') ||
      field(data, 'status') !== 'successful' ||
      field(data, 'type') !== 'FeatureCollection' ||
      !Array.isArray(features) ||
      features.length < 3 ||
      field(field(features[0], 'properties'), 'type') !== 'overview' ||
      field(field(features[1], 'properties'), 'type') !== 'start'
    )
      throw new NavigationError(503, 'EMPTY_ROUTE');
    const end = field(features.at(-1), 'properties');
    const coords = field(field(end, 'node'), 'coordinates');
    if (
      field(end, 'type') !== 'end' ||
      field(end, 'LocationYamlExporterGenID') !== target.name ||
      !Array.isArray(coords) ||
      coords[0] !== target.x ||
      coords[1] !== target.y
    )
      throw new NavigationError(503, 'ROUTE_TARGET_MISMATCH');
    return raw;
  }
}
