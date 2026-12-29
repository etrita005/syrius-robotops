import type { Action } from '../services/navigation/types.js';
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
  message Value { string stringValue = 4; }
  message Parameter { string name = 1; Value value = 2; }
  message Parameters { Time stamp = 1; string device = 2; repeated Parameter parameters = 3; }
  message ParameterResult { bool successful = 1; string reason = 2; }
  message Results { Time stamp = 1; repeated ParameterResult result = 2; }
  message Position { float x=1; float y=2; float z=3; }
  message Pose { Position position=2; }
  message Stamped { Pose pose=2; }
  message Dock { Stamped dockPose=3; string dockInfo=4; }
  message Undock { string dockInfo=1; }
  message DockResult { bool success=1; int32 code=2; string message=4; }
  message UndockResult { bool success=1; int32 code=2; string message=3; }
  message LiftResult { bool success=1; int32 code=3; string message=4; }
  message Outcome { uint32 code = 1; string message = 2; }
`);

const service = '/ai.fg.vrs.behavior.VirtualRobotBehaviorService';
const types = 'type.googleapis.com/ai.fg.vrs.behavior.';
const navigate = types + 'NavigateToPoseBehavior';
const name = 'navigate_to_pose';
const messages: Record<Action['kind'], string> = {
  dock_to_cage: 'Dock',
  dock_to_charger: 'Dock',
  undock_from_cage: 'Undock',
  undock_from_charging_station: 'Undock',
  lift: 'Lift',
};
function auxiliary(id: string, action: Action) {
  const message = messages[action.kind];
  const at = timestamp();
  const properties = [{ key: 'BehaviorRequestExecutionMode', value: 'BEHAVIOR_REQUEST_EXECUTION_MODE_ENQUEUE' }];
  let data: Buffer;
  if (action.kind === 'lift') {
    properties.push({ key: 'verticalState', value: action.direction });
    data = Buffer.alloc(0);
  } else if (action.kind === 'dock_to_cage' || action.kind === 'dock_to_charger') {
    if (!action.referenceRoute?.trim()) throw new Error('INVALID_DOCK_ROUTE');
    properties.push({ key: 'REFERENCE_ROUTE', value: action.referenceRoute });
    data = encode('Dock', {
      dockPose: { pose: { position: { x: action.x, y: action.y, z: action.yaw } } },
      dockInfo: action.info,
    });
  } else data = encode('Undock', { dockInfo: action.info });
  return encode('Command', {
    id,
    name: action.kind,
    at,
    notAfter: at,
    payload: { url: types + message + 'Behavior', data },
    properties,
  });
}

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
    storage: (payload) =>
      encode('Parameters', {
        stamp: timestamp(),
        device: 'Navigation',
        parameters: [{ name: 'storage_type', value: { stringValue: payload } }],
      }),
    storageResult(data) {
      const { result } = decode('Results', data);
      if (result?.length !== 1 || (result[0].successful === undefined && !result[0].reason))
        throw Error('INVALID_PARAMETER_RESULT');
      return { successful: result[0].successful === true, reason: result[0].reason ?? '' };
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
    auxiliary,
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
    observe(data, expectedName) {
      const { id: behaviorId, name: behaviorName, feedback, result } = decode('Status', data);
      if (!behaviorId || (expectedName && behaviorName !== expectedName) || !!feedback === !!result) return null;
      if (behaviorName !== name) {
        if (!Object.hasOwn(messages, behaviorName)) return null;
        const kind = messages[behaviorName as Action['kind']];
        const prefix = types + kind + 'Behavior';
        if (feedback?.payload?.url === prefix + 'Feedback')
          return { type: 'feedback', behaviorId, distanceRemaining: null };
        if (result?.payload?.url !== prefix + 'Result') return null;
        const { success = false, code = 0, message } = decode(kind + 'Result', result.payload.data ?? Buffer.alloc(0));
        if (success && code > 1) return null;
        const canceled = (kind === 'Dock' && code === 8) || (kind === 'Undock' && code === 4);
        return { type: 'result', behaviorId, success, errorCode: canceled ? 9004 : code, message };
      }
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
        return { type: 'result', behaviorId, errorCode: code ?? 0, ...(code && message ? { message } : {}) };
      }
      return null;
    },
  };
}
