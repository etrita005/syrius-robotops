export type Point = { id: string; name: string; x: number; y: number };
export type RawPoint = { name?: unknown; x?: unknown; y?: unknown };
export type Binding = { deviceKey: string; vectorId: string; mapRevision: string; frame: string; unit: 'm' };
export type Pose = { x: number; y: number; timestamp: number; yaw?: number; crs?: string };
export type DeviceEvent =
  | { type: 'feedback'; behaviorId: string; distanceRemaining: number | null }
  | { type: 'result'; behaviorId: string; errorCode: number }
  | { type: 'disconnect'; behaviorId: string };

export type LiveView = { deviceKey: string; sketchId: string; webSocketUrl: string; identity: string };

export interface NavigationAdapter {
  begin?(view: LiveView, lost: (reason: string) => void): void;
  end?(): void;
  map(): Promise<Binding | null>;
  page(vectorId: string, offset: number, limit: number): Promise<RawPoint[]>;
  matchesPlan?(points: readonly Point[]): boolean;
  pose(): Promise<Pose>;
  plan(vectorId: string, pose: Pose, target: Point): Promise<string>;
  active(): Promise<string | null>;
  allowed(): boolean;
  send(behaviorId: string, route: string, target: Point): Promise<void>;
  cancel(behaviorId: string): Promise<'ACCEPTED' | 'REJECTED' | 'UNKNOWN'>;
  query(behaviorId: string): Promise<'ENDED' | 'ACTIVE' | 'UNKNOWN' | 'EMPTY' | 'VERIFIED_IDLE'>;
  subscribe(listener: (event: DeviceEvent) => void): () => void;
  close(): void;
}
