import protobuf from 'protobufjs';
import type { VrsProfile } from './vrs.js';

// Minimal wire descriptor for the VRS RPCs used by navigation. Keep it bundled
// with the adapter so installed applications need no external protocol files.
const { root } = protobuf.parse(`
  syntax = "proto3";
  message Time { int64 seconds = 1; int32 nanos = 2; }
  message Payload { string url = 1; bytes data = 2; }
  message Property { string key = 1; string value = 2; }
  message Subscription { Time at = 1; string device = 2; string topic = 3; }
  message Flag { bool value = 1; }
  message Sample { string device = 2; Payload payload = 3; }
  message Localization { double x = 1; double y = 2; double heading = 3; double wall = 5; string crs = 6; }
  message Command {
    Time at = 1; string id = 2; string name = 3; Time notAfter = 4;
    Payload payload = 5; repeated Property properties = 6;
  }
  message Cancel { Time at = 1; string id = 2; }
  message Cancellation { string id = 2; int32 status = 3; }
  message Update { Payload payload = 1; }
  message Status { string id = 2; string name = 3; Update feedback = 4; Update result = 5; }
  message Progress { float distance = 5; }
  message Outcome { uint32 code = 1; string message = 2; }
`);

const service = '/ai.fg.vrs.behavior.VirtualRobotBehaviorService';
const types = 'type.googleapis.com/ai.fg.vrs.behavior.';
const navigate = types + 'NavigateToPoseBehavior';
const name = 'navigate_to_pose';

function encode(type: string, fields: object) {
  const descriptor = root.lookupType(type);
  const error = descriptor.verify(fields);
  if (error) throw new Error('VRS_ENCODING_FAILED');
  return Buffer.from(descriptor.encode(fields).finish());
}

function decode(type: string, data: Uint8Array) {
  const descriptor = root.lookupType(type);
  return descriptor.toObject(descriptor.decode(data));
}

function timestamp() {
  const now = Date.now();
  return { seconds: Math.floor(now / 1000), nanos: (now % 1000) * 1_000_000 };
}

interface Model {
  port?: number;
  crsId?: string;
  wallTimeToMs?: (wallTime: number) => number;
}

// Pivot sends wall time in seconds since the Unix epoch.
function epochMs(wall: number) {
  return Math.floor(wall * 1000);
}

export function protobufProfile({ port = 10066, crsId, wallTimeToMs = epochMs }: Model): VrsProfile {
  if (crsId !== undefined && !crsId.trim()) throw new Error('VRS_UNVERIFIED');
  return {
    port,
    paths: {
      subscribe: '/ai.fg.vrs.pubsub.VirtualRobotPubSubService/SubscribeDeviceEvent',
      send: service + '/SendBehavior',
      cancel: service + '/CancelBehavior',
      get: service + '/GetBehavior',
    },
    subscribe: (device, topic) => encode('Subscription', { at: timestamp(), device, topic }),
    flag(data, expected) {
      const { payload } = decode('Sample', data);
      if (payload?.url !== types + expected) throw new Error('INVALID_DEVICE_EVENT');
      return decode('Flag', payload.data ?? Buffer.alloc(0)).value === true;
    },
    pose(data) {
      const { device, payload } = decode('Sample', data);
      if (device !== 'SlamRobotDevice' || payload?.url !== types + 'SlamRobotDeviceCurrentPose') {
        throw new Error('INVALID_POSE');
      }
      const { x = 0, y = 0, heading = 0, wall, crs } = decode('Localization', payload.data);
      if ((crsId !== undefined && crs !== crsId) || !Number.isFinite(wall) || wall <= 0)
        throw new Error('INVALID_POSE');
      return { x, y, yaw: heading, timestamp: wallTimeToMs(wall), ...(crsId === undefined && { crs: crs ?? '' }) };
    },
    navigate({ behaviorId, behaviorName, parameters }) {
      if (behaviorName !== name) throw new Error('INVALID_NAVIGATION_REQUEST');
      const at = timestamp();
      return encode('Command', {
        at,
        id: behaviorId,
        name,
        notAfter: at,
        payload: { url: navigate },
        properties: [
          { key: 'REFERENCE_ROUTE', value: parameters.REFERENCE_ROUTE },
          // VRS defaults to INSERT_FRONT and cancels the current behavior.
          { key: 'BehaviorRequestExecutionMode', value: 'BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE' },
        ],
      });
    },
    cancel: (id) => encode('Cancel', { at: timestamp(), id }),
    cancellation(data) {
      const { id, status } = decode('Cancellation', data);
      return { behaviorId: id, status: status === 1 ? 'ACCEPTED' : status === 2 ? 'REJECTED' : 'UNKNOWN' };
    },
    get: () => Buffer.alloc(0),
    observe(data) {
      const { id: behaviorId, name: behaviorName, feedback, result } = decode('Status', data);
      if (!behaviorId || behaviorName !== name || !!feedback === !!result) return null;
      if (feedback?.payload?.url === navigate + 'Feedback') {
        const { distance } = decode('Progress', feedback.payload.data ?? Buffer.alloc(0));
        return { type: 'feedback', behaviorId, distanceRemaining: distance ?? null };
      }
      if (result?.payload?.url === navigate + 'Result') {
        // Proto3 omits zero scalars and the bytes of an empty success message.
        // Only a typed result with a matching envelope can use that default.
        const bytes = result.payload.data ?? Buffer.alloc(0);
        const { code, message } = decode('Outcome', bytes);
        if (!code && bytes.length && message !== 'Succeeded' && (message || code === undefined)) return null;
        return { type: 'result', behaviorId, errorCode: code ?? 0 };
      }
      return null;
    },
  };
}
