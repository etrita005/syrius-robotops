import { createHash } from 'node:crypto';
import type { Binding, NavigationAdapter, Point } from './types.js';

export class NavigationError extends Error {
  constructor(
    readonly status: 403 | 404 | 409 | 422 | 503,
    readonly code: string,
  ) {
    super(code.replaceAll('_', ' '));
  }
}

export function digest(data: unknown) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function safeTarget(name: string) {
  return name.trim() === name && /^[\p{L}\p{N}_. -]+$/u.test(name);
}

export function sameMap(a?: Binding | null, b?: Binding | null) {
  return (
    !!a &&
    !!b &&
    a.deviceKey === b.deviceKey &&
    a.vectorId === b.vectorId &&
    a.mapRevision === b.mapRevision &&
    a.frame === b.frame &&
    a.unit === b.unit
  );
}

async function currentMap(device: NavigationAdapter) {
  try {
    return await device.map();
  } catch (error) {
    if (error instanceof NavigationError) throw error;
    throw new NavigationError(503, 'MAP_UNVERIFIED');
  }
}

export async function readPoints(device: NavigationAdapter, deviceKey: string, onBinding?: (binding: Binding) => void) {
  const binding = await currentMap(device);
  if (
    !binding?.vectorId ||
    !binding.mapRevision ||
    !binding.frame ||
    binding.unit !== 'm' ||
    binding.deviceKey !== deviceKey
  )
    throw new NavigationError(503, 'MAP_UNVERIFIED');
  onBinding?.(binding);
  const { points, warnings } = await readPointPages(binding.vectorId, device.page.bind(device));
  if (!sameMap(binding, await currentMap(device))) throw new NavigationError(503, 'MAP_UNVERIFIED');
  return { binding, points, warnings, pointsVersion: digest([binding, points]) };
}

export async function readPointPages(vectorId: string, fetchPage: NavigationAdapter['page']) {
  const pages = new Set<string>();
  const names = new Map<string, Point>();
  const conflicts = new Set<string>();
  let invalid = 0;
  for (let offset = 0; ; offset += 1000) {
    const page = await fetchPage(vectorId, offset, 1000);
    if (!Array.isArray(page) || page.length > 1000) throw new NavigationError(503, 'INVALID_PAGE');
    const signature = digest(page);
    if (pages.has(signature)) throw new NavigationError(503, 'REPEATED_PAGE');
    pages.add(signature);
    const previous = names.size + conflicts.size;
    for (const row of page) {
      const { name, x, y } = row ?? {};
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        typeof x !== 'number' ||
        typeof y !== 'number' ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        invalid++;
        continue;
      }
      const prior = names.get(name);
      if (prior && (prior.x !== x || prior.y !== y)) conflicts.add(name);
      if (!prior) names.set(name, { id: `${encodeURIComponent(vectorId)}:${encodeURIComponent(name)}`, name, x, y });
    }
    if (page.length < 1000) break;
    if (offset && previous === names.size + conflicts.size) throw new NavigationError(503, 'NO_PROGRESS');
  }
  const points = [...names.values()].filter((point) => !conflicts.has(point.name));
  const warnings: string[] = [];
  if (invalid) warnings.push(`Invalid records: ${invalid}`);
  if (conflicts.size) warnings.push(`Conflicting names: ${conflicts.size}`);
  return { points, warnings };
}

export type Snapshot = Awaited<ReturnType<typeof readPoints>>;
