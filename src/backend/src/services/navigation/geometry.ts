// A bounded, two-dimensional WKT subset shared by the preview and device validation.
type XY = [number, number];
type Ring = XY[];
export type Geometry = { type: string; paths: Ring[] };
const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1];
const side = (a: XY, b: XY, c: XY) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

function intersects(a: XY, b: XY, c: XY, d: XY) {
  for (const i of [0, 1]) {
    if (Math.max(a[i], b[i]) < Math.min(c[i], d[i]) || Math.max(c[i], d[i]) < Math.min(a[i], b[i])) return false;
  }
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}
function inside(point: XY, ring: Ring) {
  let odd = false;
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = ring[i - 1],
      [u, v] = ring[i];
    if (y > point[1] !== v > point[1] && point[0] < x + ((u - x) * (point[1] - y)) / (v - y)) odd = !odd;
  }
  return odd;
}
function validateRings(paths: Ring[]) {
  for (let i = 0; i < paths.length; i++) {
    const ring = paths[i];
    if (ring.length < 4 || !same(ring[0], ring[ring.length - 1]))
      throw Error(`Ring ${i + 1} must be closed with at least three corners.`);
    let area = 0;
    for (let j = 1; j < ring.length; j++) {
      const a = ring[j - 1],
        b = ring[j];
      area += a[0] * b[1] - b[0] * a[1];
      if (same(a, b)) throw Error('Duplicate polygon corner.');
      for (let k = 1; k < j - 1; k++) {
        if (k === 1 && j === ring.length - 1) continue;
        if (intersects(a, b, ring[k - 1], ring[k])) throw Error('Self-intersecting polygon.');
      }
      for (let n = 0; n < i; n++) {
        const prev = paths[n];
        for (let k = 1; k < prev.length; k++)
          if (intersects(a, b, prev[k - 1], prev[k])) throw Error('Intersecting polygons.');
      }
    }
    if (!Number.isFinite(area) || Math.abs(area) < 1e-12) throw Error('Degenerate polygon.');
    for (let n = 0; n < i; n++)
      if (inside(ring[0], paths[n]) || inside(paths[n][0], ring)) throw Error('Overlapping polygons.');
  }
}

export function parseGeometry(raw: string): Geometry {
  if (Buffer.byteLength(raw) > 65536) throw Error('WKT exceeds 64 KiB.');
  const input = raw.trim();
  const type = /^[A-Za-z]+/.exec(input)?.[0].toUpperCase() ?? '';
  let pos = type.length,
    count = 0;
  const fail = (): never => {
    throw Error(`Invalid 2D WKT at character ${pos + 1}.`);
  };
  const whitespace = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++;
  };
  const take = (c: string) => {
    whitespace();
    if (input[pos] !== c) return false;
    pos++;
    return true;
  };
  const numeric = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[Ee][-+]?\d+)?/y;
  function number() {
    numeric.lastIndex = pos;
    const m = numeric.exec(input);
    if (!m || !Number.isFinite(Number(m[0])) || Math.abs(Number(m[0])) > 1e6) return fail();
    pos = numeric.lastIndex;
    return Number(m[0]);
  }
  function point(): XY {
    if (++count > 4096) throw Error('Too many points.');
    whitespace();
    const x = number();
    if (!/\s/.test(input[pos])) return fail();
    whitespace();
    return [x, number()];
  }
  function group<T>(parse: () => T): T {
    if (!take('(')) return fail();
    const value = parse();
    if (!take(')')) return fail();
    return value;
  }
  function list<T>(parse: () => T): T[] {
    const values = [parse()];
    while (take(',')) values.push(parse());
    return values;
  }
  const line = () => group(() => list(point));
  const polygon = () => group(line);
  let paths: Ring[];
  switch (type) {
    case 'POINT':
      paths = [[group(point)]];
      break;
    case 'MULTIPOINT':
      paths = group(() =>
        list(() => {
          whitespace();
          return [input[pos] === '(' ? group(point) : point()];
        }),
      );
      break;
    case 'LINESTRING':
      paths = [line()];
      break;
    case 'MULTILINESTRING':
      paths = group(() => list(line));
      break;
    case 'POLYGON':
      paths = [polygon()];
      break;
    case 'MULTIPOLYGON':
      paths = group(() => list(polygon));
      break;
    default:
      throw Error('Use POINT, LINESTRING, POLYGON or their MULTI forms.');
  }
  whitespace();
  if (pos !== input.length) fail();
  if (type.endsWith('POLYGON')) validateRings(paths);
  if (type.endsWith('LINESTRING') && paths.some((line) => line.every((p) => same(p, line[0]))))
    throw Error('Line needs two distinct points.');
  return { type, paths };
}

export function preview(input: unknown) {
  if (typeof input !== 'string') return { error: 'Expected WKT text.' };
  if (!input.trim()) return {};
  try {
    return { geometry: parseGeometry(input) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid WKT.' };
  }
}
