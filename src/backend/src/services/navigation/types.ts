export type Scope = { solutionId: string; robotId: string };
export type Point = { id: string; name: string; x: number; y: number };
export type RawPoint = { name?: unknown; x?: unknown; y?: unknown };
export type Binding = { deviceKey: string; vectorId: string; mapRevision: string; frame: string; unit: 'm' };
export type Pose = { x: number; y: number; timestamp: number; yaw?: number; crs?: string };
// receivedAt is on the backend monotonic clock. timestamp is the device wall time.
export type ReceivedPose = Pose & { receivedAt: number };
export type Action =
  | {
      kind: 'dock_to_cage' | 'dock_to_charger';
      info: string;
      x: number;
      y: number;
      yaw: number;
      referenceRoute: string;
    }
  | { kind: 'undock_from_cage' | 'undock_from_charging_station'; info: string }
  | { kind: 'lift'; direction: 'TOP' | 'BOTTOM' };
export type DeviceEvent =
  | { type: 'feedback'; behaviorId: string; distanceRemaining: number | null }
  | { type: 'result'; behaviorId: string; errorCode: number; success?: boolean; message?: string }
  | { type: 'disconnect'; behaviorId: string };

export type LiveView = { deviceKey: string; sketchId: string; webSocketUrl: string; identity: string };

export interface NavigationAdapter {
  begin?(view: LiveView, lost: (reason: string) => void): void;
  end?(): void;
  map(): Promise<Binding | null>;
  page(vectorId: string, offset: number, limit: number): Promise<RawPoint[]>;
  matchesPlan?(points: readonly Point[]): boolean;
  pose(): Promise<ReceivedPose>;
  plan(vectorId: string, pose: Pose, target: Point): Promise<string>;
  active(): Promise<string | null>;
  allowed(): boolean;
  send(behaviorId: string, route: string, target: Point, action?: Action): Promise<void>;
  setCarrier?(payload: string): Promise<{ successful: boolean; reason: string }>;
  cancel(behaviorId: string): Promise<'ACCEPTED' | 'REJECTED' | 'UNKNOWN'>;
  query(behaviorId: string): Promise<'ENDED' | 'ACTIVE' | 'UNKNOWN' | 'EMPTY' | 'VERIFIED_IDLE'>;
  subscribe(listener: (event: DeviceEvent) => void): () => void;
  close(): void;
}
