import type { Action, Binding, DeviceEvent, NavigationAdapter, Point, Pose, RawPoint } from './types.js';
import { NavigationError } from './points.js';

export const scenarios = ['default', 'hold', 'delayed-stop', 'lost-stop', 'partial-refresh', 'unverified', 'overlap'];
type Call = {
  type: string;
  at: number;
  behaviorId?: string;
  target?: Point;
  pose?: Pose;
  offset?: number;
  errorCode?: number;
  payload?: string;
  action?: Action;
  route?: string;
};

export class Simulator implements NavigationAdapter {
  readonly calls: Call[] = [];
  readonly vectors = ['M1', 'M2'];
  binding: Binding | null;
  rows: RawPoint[] = [
    { name: 'A', x: 1.25, y: -2.5 },
    { name: 'B', x: 6, y: 4 },
    { name: 'C', x: 14, y: 7 },
  ];
  position = { x: 1.25, y: -2.5 };
  current: string | null = null;
  private ended = new Set<string>();
  private listener?: (event: DeviceEvent) => void;
  private timer?: NodeJS.Timeout;
  private refresh = 0;
  private segments = 0;

  constructor(
    deviceKey: string,
    readonly scenario = 'default',
    readonly random = Math.random,
  ) {
    if (!scenarios.includes(scenario)) throw new NavigationError(422, 'INVALID_SCENARIO');
    this.binding =
      scenario === 'unverified' ? null : { deviceKey, vectorId: 'M2', mapRevision: 'v7', frame: 'map', unit: 'm' };
    if (scenario === 'partial-refresh')
      this.rows = Array.from({ length: 1001 }, (_, i) => ({
        name: `P${i + 1}`,
        x: (i % 40) - 10,
        y: Math.floor(i / 40) - 5,
      }));
    if (scenario === 'overlap') this.rows.push({ ...this.rows[0], name: 'Overlapping_long_point_name_0123456789' });
  }

  async map() {
    return this.binding;
  }
  allowed() {
    return !!this.binding;
  }
  matchesPlan(points: readonly Point[]) {
    const expected = new Map(points.map((p) => [p.name, p]));
    const seen = new Set<string>();
    for (const row of this.rows) {
      const point = typeof row.name === 'string' && expected.get(row.name);
      if (!point) continue;
      if (row.x !== point.x || row.y !== point.y) return false;
      seen.add(point.name);
    }
    return seen.size === expected.size;
  }
  async page(vectorId: string, offset: number, limit: number) {
    this.calls.push({ type: 'fetchPoints', at: Date.now(), offset });
    if (!offset) this.refresh++;
    if (this.scenario === 'partial-refresh' && this.refresh === 2 && offset === 1000)
      throw new NavigationError(503, 'POINTS_REFRESH_FAILED');
    return vectorId === 'M2' ? this.rows.slice(offset, offset + limit) : [];
  }
  async pose() {
    const pose = { ...this.position, timestamp: Date.now(), receivedAt: performance.now() };
    this.calls.push({ type: 'pose', at: Date.now(), pose });
    return pose;
  }
  async plan(vectorId: string, pose: Pose, target: Point) {
    this.calls.push({ type: 'plan', at: Date.now(), pose, target });
    const line = [
      [pose.x, pose.y],
      [target.x - 1, target.y],
      [target.x, target.y],
    ];
    return JSON.stringify({
      vectorId,
      pose,
      target,
      type: 'FeatureCollection',
      status: 'successful',
      features: [
        { properties: { type: 'overview' }, geometry: { type: 'LineString', coordinates: line } },
        ...line.map((coordinates, i) => ({
          properties: {
            type: ['start', 'segment', 'end'][i],
            LocationYamlExporterGenID: i === 2 ? target.name : undefined,
            node: { coordinates },
          },
        })),
      ],
    });
  }
  async active() {
    return this.current;
  }
  async send(behaviorId: string, route: string, target: Point, action?: Action) {
    this.current = behaviorId;
    this.calls.push({ type: action ? 'action' : 'send', at: Date.now(), behaviorId, target, action, route });
    this.segments++;
    if (
      this.scenario === 'hold' ||
      this.scenario === 'partial-refresh' ||
      (this.scenario.endsWith('-stop') && this.segments === 1)
    )
      return;
    this.timer = setTimeout(() => this.result(0, behaviorId), 600);
  }
  async cancel(behaviorId: string): ReturnType<NavigationAdapter['cancel']> {
    this.calls.push({ type: 'cancel', at: Date.now(), behaviorId });
    if (this.scenario === 'lost-stop') return new Promise(() => {});
    if (this.scenario !== 'delayed-stop' && this.current === behaviorId)
      queueMicrotask(() => this.result(1, behaviorId));
    return 'ACCEPTED';
  }
  async query(behaviorId: string): ReturnType<NavigationAdapter['query']> {
    this.calls.push({ type: 'query', at: Date.now(), behaviorId });
    if (this.ended.has(behaviorId)) return 'ENDED';
    return this.current === behaviorId ? 'ACTIVE' : 'UNKNOWN';
  }
  carrierResult: 'accept' | 'reject' | 'unknown' = 'accept';
  async setCarrier(payload: string) {
    this.calls.push({ type: 'setCarrier', at: Date.now(), payload });
    if (this.carrierResult === 'unknown') throw Error('UNKNOWN');
    return {
      successful: this.carrierResult === 'accept',
      reason: this.carrierResult === 'accept' ? 'Success' : 'Rejected by simulator',
    };
  }
  result(errorCode: number, behaviorId = this.current, message?: string) {
    if (!behaviorId) throw new NavigationError(409, 'NO_BEHAVIOR');
    if (behaviorId === this.current) {
      clearTimeout(this.timer);
      this.current = null;
      this.ended.add(behaviorId);
      const call = this.calls.find((c) => c.target && c.behaviorId === behaviorId);
      if (errorCode === 0 && call?.target) {
        // Model the measured offset between the map target and the robot center at the charger.
        if (call.action?.kind === 'dock_to_charger') this.position = { x: call.target.x - 0.84, y: call.target.y };
        else if (call.action?.kind === 'undock_from_charging_station')
          this.position = { ...this.position, x: this.position.x - 1.1 };
        else if (call.action?.kind === 'undock_from_cage') this.position = { ...this.position, x: this.position.x + 1 };
        else if (call.action?.kind !== 'lift') {
          const xy = call.route ? JSON.parse(call.route).features[0].geometry.coordinates.at(-1) : undefined;
          this.position = xy ? { x: xy[0], y: xy[1] } : { x: call.target.x, y: call.target.y };
        }
      }
    }
    this.calls.push({ type: 'result', at: Date.now(), behaviorId, errorCode });
    this.emit({ type: 'result', behaviorId, errorCode, message });
  }
  emit(event: DeviceEvent) {
    this.listener?.(event);
  }
  subscribe(listener: (event: DeviceEvent) => void) {
    this.listener = listener;
    return () => {
      this.listener = undefined;
    };
  }
  close() {
    clearTimeout(this.timer);
    this.listener = undefined;
  }
}
