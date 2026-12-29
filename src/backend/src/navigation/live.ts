import type { Binding, DeviceEvent, NavigationAdapter } from '../services/navigation/types.js';
import { NavigationChannels, type NavigationConnection } from './channels.js';
import { protobufProfile } from './protobuf.js';
import { LiveMonitor } from './liveView.js';
import { NavigationError } from '../services/navigation/points.js';
import { MarieHttp } from './marie.js';
import { VrsGrpc, type VrsProfile } from './vrs.js';

export interface LiveOptions extends NavigationConnection {
  profile?: VrsProfile;
  monitor?: boolean;
  binding?: (marie: MarieHttp, vrs?: VrsGrpc, monitorUrl?: string) => Promise<Binding | null>;
  pendingId?: string;
}

export function createLiveNavigationAdapter(
  options: NavigationConnection,
  pendingId?: string,
  ports?: { marie: number; vrs: number },
): NavigationAdapter {
  if (ports && options.address !== '127.0.0.1') throw new Error('LOOPBACK_REQUIRED');
  let monitor: LiveMonitor | undefined;
  const adapter = bindNavigation(
    {
      ...options,
      pendingId,
      profile: protobufProfile({ port: ports?.vrs }),
      monitor: true,
      async binding(marie, vrs, monitorUrl) {
        const session = monitor;
        if (!session || !vrs) return null;
        await session.wait(vrs, monitorUrl);
        const { deviceKey, sketchId } = session.view;
        const vector = await marie.vectorForSketch(sketchId);
        if (session !== monitor || !session.fresh) throw new NavigationError(503, 'LOCALIZATION_LOST');
        return { deviceKey, ...vector, frame: 'map', unit: 'm' };
      },
    },
    () => !!monitor?.fresh,
    ports?.marie ?? 10039,
  );
  function end() {
    monitor?.close();
    monitor = undefined;
    adapter.disconnect();
  }
  return {
    ...adapter,
    begin(view, lost) {
      end();
      monitor = new LiveMonitor(view, lost);
    },
    end,
    async map() {
      return monitor ? adapter.map() : null;
    },
    async pose() {
      const session = monitor;
      if (!session) throw new Error('VRS_UNVERIFIED');
      try {
        return session.verify(await adapter.pose());
      } catch (error) {
        if (error instanceof NavigationError) throw error;
        throw new NavigationError(503, 'POSE_INVALID');
      }
    },
    async active() {
      try {
        return await adapter.active();
      } catch {
        throw new NavigationError(503, 'BEHAVIOR_UNKNOWN');
      }
    },
    async query(id) {
      if (!monitor && id !== pendingId) return 'UNKNOWN';
      return adapter.query(id);
    },
    close() {
      end();
      adapter.close();
    },
  };
}

export function bindLoopback(options: LiveOptions, fence: () => boolean, mariePort = 10039): NavigationAdapter {
  if (options.address !== '127.0.0.1') throw new Error('LOOPBACK_REQUIRED');
  return bindNavigation({ ...options, address: '127.0.0.1' }, fence, mariePort);
}

function bindNavigation(
  options: LiveOptions,
  fence: () => boolean,
  mariePort: number,
): NavigationAdapter & { disconnect(): void } {
  const listeners = new Set<(event: DeviceEvent) => void>();
  let channels: NavigationChannels | undefined;
  let connecting: Promise<{ marie: MarieHttp; vrs?: VrsGrpc; monitorUrl?: string }> | undefined;
  let connectedClient: VrsGrpc | undefined;
  let owned = options.pendingId;
  let closed = false;
  const { profile, binding } = options;

  async function connect() {
    const link = (channels = new NavigationChannels());
    try {
      const endpoints = await link.open(options, profile?.port ?? null, mariePort, options.monitor);
      link.signal.throwIfAborted();
      const vrs =
        endpoints.vrs && profile
          ? new VrsGrpc(endpoints.vrs, profile, (event) => {
              if (event.type === 'result' && event.behaviorId === owned) owned = undefined;
              for (const listener of listeners) listener(event);
            })
          : undefined;
      link.signal.addEventListener(
        'abort',
        () => {
          connectedClient = undefined;
          connecting = undefined;
          vrs?.close();
        },
        { once: true },
      );
      connectedClient = vrs;
      return { marie: new MarieHttp(endpoints.marie, link.signal), vrs, monitorUrl: endpoints.monitorUrl };
    } catch (error) {
      link.close();
      connecting = undefined;
      throw error;
    }
  }

  function ready() {
    if (closed) throw new Error('NAVIGATION_CLOSED');
    return (connecting ??= connect());
  }
  async function grpc() {
    if (!profile) throw new Error('VRS_UNVERIFIED');
    const { vrs } = await ready();
    if (!vrs) throw new Error('VRS_UNAVAILABLE');
    return vrs;
  }
  const allowed = () => !closed && !!binding && !!profile && fence() === true;
  const check = () => {
    if (!allowed()) throw new Error('MOTION_DISABLED');
  };
  return {
    allowed,
    disconnect() {
      channels?.close();
    },
    async map() {
      if (closed || !binding) return null;
      const { marie, vrs, monitorUrl } = await ready();
      return binding(marie, vrs, monitorUrl);
    },
    async page(vectorId, offset, limit) {
      return (await ready()).marie.page(vectorId, offset, limit);
    },
    async pose() {
      return (await grpc()).pose();
    },
    async active() {
      return (await grpc()).active();
    },
    async plan(vectorId, pose, target) {
      check();
      const { marie } = await ready();
      check();
      return marie.plan(vectorId, pose, target);
    },
    setCarrier(payload) {
      if (!connectedClient || owned) throw new NavigationError(409, 'VRS_NOT_READY');
      return connectedClient.setCarrier(payload);
    },
    async send(id, route, _target, action) {
      check();
      // Dispatch on the channel just checked by active(). Never resume a send
      // after an asynchronous reconnect or after a simultaneous stop.
      if (!connectedClient) throw new Error('VRS_UNAVAILABLE');
      if (owned) throw new Error('BEHAVIOR_UNRESOLVED');
      owned = id;
      try {
        await connectedClient.send(id, route, action);
      } catch (error) {
        if (error instanceof NavigationError && error.code === 'VRS_NOT_READY' && owned === id) owned = undefined;
        throw error;
      }
    },
    async cancel(id) {
      // Losing the start fence must not prevent stopping our own pending send.
      if (!id || id !== owned) return 'UNKNOWN';
      try {
        return await (await grpc()).cancel(id);
      } catch {
        return 'UNKNOWN';
      }
    },
    async query(id) {
      try {
        const result = await (await grpc()).query(id);
        if (result === 'ENDED' && owned === id) owned = undefined;
        return result;
      } catch {
        return 'UNKNOWN';
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      closed = true;
      listeners.clear();
      channels?.close();
    },
  };
}
