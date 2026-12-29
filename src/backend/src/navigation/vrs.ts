import { NavigationError } from '../services/navigation/points.js';
import { Client, credentials, status, type ClientReadableStream, type ServiceError } from '@grpc/grpc-js';
import type { Action, DeviceEvent, Pose, ReceivedPose } from '../services/navigation/types.js';

type Observation = Exclude<DeviceEvent, { type: 'disconnect' }>;
type CancelResult = 'ACCEPTED' | 'REJECTED' | 'UNKNOWN';

// Only the model-specific codec knows field tags, RPC paths, Any URLs and clock units.
// This firmware returns an empty GetBehavior even while executing a behavior.
export interface VrsProfile {
  port: number;
  paths: Record<'subscribe' | 'send' | 'cancel' | 'get', string>;
  storage?(payload: string): Buffer;
  storageResult?(data: Buffer): { successful: boolean; reason: string };
  subscribe(device: string, topic: string): Buffer;
  flag(data: Buffer, expected: string): boolean;
  pose(data: Buffer): Pose;
  auxiliary?(id: string, action: Action): Buffer;
  navigate(input: { behaviorId: string; behaviorName: string; parameters: { REFERENCE_ROUTE: string } }): Buffer;
  cancel(behaviorId: string): Buffer;
  cancellation(data: Buffer): { behaviorId: string; status: CancelResult };
  get(): Buffer;
  observe(data: Buffer, expectedName?: string): Observation | null;
}

const bytes = (data: Buffer) => data;

export class VrsGrpc {
  private readonly client: Client;
  private readonly streams = new Set<ClientReadableStream<Buffer>>();

  constructor(
    target: string,
    private readonly profile: VrsProfile,
    private readonly emit: (event: DeviceEvent) => void,
    private readonly timeout = 3000,
  ) {
    this.client = new Client(target, credentials.createInsecure(), {
      'grpc.enable_retries': 0,
      'grpc.enable_http_proxy': 0,
      'grpc.use_local_subchannel_pool': 1,
    });
  }

  close() {
    for (const stream of this.streams) stream.cancel();
    this.client.close();
  }

  private unary(path: string, request: Buffer) {
    return new Promise<Buffer>((resolve, reject) => {
      this.client.makeUnaryRequest(
        path,
        bytes,
        bytes,
        request,
        { deadline: Date.now() + this.timeout },
        (error, data) => {
          if (error || !data) reject(new Error('VRS_UNAVAILABLE'));
          else resolve(data);
        },
      );
    });
  }

  watchSafety(localized: () => void, fail: (code: string) => void) {
    const watches = [
      ['SlamRobotDevice', '/localization/status', 'SlamRobotDeviceLocalization', 'LOCALIZATION_LOST'],
      ['EmergencyButtonRobotDevice', '/emergencyButton/status', 'EmergencyButtonRobotDevicePressed', 'EMERGENCY_STOP'],
      ['SoftTakeoverRobotDevice', '/softTakeover/status', 'SoftTakeoverRobotDeviceTrigger', 'MANUAL_TAKEOVER'],
    ];
    const calls = watches.map(([device, topic, type, reason]) => {
      const request = this.profile.subscribe(device, topic);
      const stream = this.client.makeServerStreamRequest(this.profile.paths.subscribe, bytes, bytes, request);
      this.streams.add(stream);
      const lost = () => {
        if (this.streams.delete(stream)) fail('SAFETY_STREAM_LOST');
      };
      stream
        .on('error', lost)
        .once('end', lost)
        .on('data', (data: Buffer) => {
          if (!this.streams.has(stream)) return;
          try {
            const set = this.profile.flag(data, type);
            if (topic === '/localization/status') {
              if (set) localized();
              else fail(reason);
            } else if (set) fail(reason);
          } catch {
            fail('INVALID_DEVICE_EVENT');
          }
        });
      return stream;
    });
    return () => {
      for (const stream of calls) {
        this.streams.delete(stream);
        stream.cancel();
      }
    };
  }

  async pose(): Promise<ReceivedPose> {
    const request = this.profile.subscribe('SlamRobotDevice', '/localization/current_pose');
    const stream = this.client.makeServerStreamRequest(this.profile.paths.subscribe, bytes, bytes, request, {
      // The robot publishes current_pose at most once every five seconds.
      deadline: Date.now() + 7000,
    });
    this.streams.add(stream);
    try {
      return await new Promise<ReceivedPose>((resolve, reject) => {
        const invalid = () => reject(new Error('INVALID_POSE'));
        stream
          .on('error', invalid)
          .once('end', invalid)
          .on('data', (data: Buffer) => {
            try {
              const receivedAt = performance.now();
              const pose = this.profile.pose(data);
              if (![pose.x, pose.y, pose.timestamp, pose.yaw ?? 0].every(Number.isFinite) || pose.timestamp <= 0)
                return invalid();
              resolve({ ...pose, receivedAt });
            } catch {
              invalid();
            }
          });
      });
    } finally {
      this.streams.delete(stream);
      stream.cancel();
    }
  }

  private async current() {
    const data = await this.unary(this.profile.paths.get, this.profile.get());
    if (data.length === 0) return null;
    const event = this.profile.observe(data);
    if (!event?.behaviorId || (event.type !== 'feedback' && !Number.isInteger(event.errorCode))) {
      throw new Error('BEHAVIOR_UNKNOWN');
    }
    return event;
  }

  async setCarrier(payload: string) {
    if (!this.profile.storage || !this.profile.storageResult) throw Error('UNSUPPORTED_DEVICE');
    return this.profile.storageResult(
      await this.unary(
        '/ai.fg.vrs.parameter.VirtualRobotParameterService/SetDeviceParameters',
        this.profile.storage(payload),
      ),
    );
  }

  async active() {
    const event = await this.current();
    return event?.type === 'feedback' ? event.behaviorId : null;
  }

  async query(id: string): Promise<'ACTIVE' | 'ENDED' | 'UNKNOWN' | 'EMPTY'> {
    try {
      const event = await this.current();
      if (!event) return 'EMPTY';
      if (event.behaviorId !== id) return 'UNKNOWN';
      return event.type === 'result' ? 'ENDED' : 'ACTIVE';
    } catch {
      return 'UNKNOWN';
    }
  }

  async cancel(id: string): Promise<CancelResult> {
    if (!id) return 'UNKNOWN';
    try {
      const data = await this.unary(this.profile.paths.cancel, this.profile.cancel(id));
      const response = this.profile.cancellation(data);
      if (response.behaviorId === id && ['ACCEPTED', 'REJECTED'].includes(response.status)) return response.status;
    } catch {
      /* Unknown outcome, keep the stream open for a late terminal result. */
    }
    return 'UNKNOWN';
  }

  async send(behaviorId: string, route: string, action?: Action): Promise<void> {
    if (!behaviorId || (!action && !route.trim()) || (action && !this.profile.auxiliary))
      throw new Error('INVALID_NAVIGATION_REQUEST');
    const request = action
      ? this.profile.auxiliary!(behaviorId, action)
      : this.profile.navigate({
          behaviorId,
          behaviorName: 'navigate_to_pose',
          parameters: { REFERENCE_ROUTE: route },
        });
    const stream = this.client.makeServerStreamRequest(this.profile.paths.send, bytes, bytes, request);
    this.streams.add(stream);
    return new Promise<void>((resolve, reject) => {
      // A first-response timeout must not impose a deadline on the whole journey.
      const timer = setTimeout(() => reject(new Error('SEND_UNCONFIRMED')), action ? 60000 : this.timeout);
      let received = false;
      const disconnected = (error?: ServiceError) => {
        if (!this.streams.delete(stream)) return;
        clearTimeout(timer);
        if (!received && error?.code === status.FAILED_PRECONDITION) {
          reject(new NavigationError(409, 'VRS_NOT_READY'));
          return;
        }
        reject(new Error('SEND_UNCONFIRMED'));
        this.emit({ type: 'disconnect', behaviorId });
        stream.cancel();
      };
      stream
        .on('error', disconnected)
        .once('end', disconnected)
        .on('data', (data: Buffer) => {
          if (!this.streams.has(stream)) return;
          received = true;
          let event;
          try {
            event = this.profile.observe(data, action?.kind ?? 'navigate_to_pose');
          } catch {
            return disconnected();
          }
          if (!event || event.behaviorId !== behaviorId) return disconnected();
          if (event.type === 'result') {
            if (!Number.isInteger(event.errorCode)) return disconnected();
            this.streams.delete(stream);
            stream.cancel();
          } else if (event.type === 'feedback') {
            const distance = event.distanceRemaining;
            if (distance !== null && (!Number.isFinite(distance) || distance < 0))
              event = { ...event, distanceRemaining: null };
          } else return disconnected();
          clearTimeout(timer);
          resolve();
          this.emit(event);
        });
    });
  }
}
