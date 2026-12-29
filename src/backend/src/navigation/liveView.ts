import { createServer } from 'node:net';
import type { VrsGrpc } from './vrs.js';
import WebSocket from 'ws';
import { digest, NavigationError } from '../services/navigation/points.js';
import type { LiveView, ReceivedPose } from '../services/navigation/types.js';

export function deviceLockPort(identity: string) {
  return 20000 + (parseInt(digest(identity).slice(0, 8), 16) % 12000);
}

// Hold the workstation lock across all legs and replacements. The server has no
// protocol and never accepts commands. A collision safely refuses the task.
export class LiveMonitor {
  private readonly lock = createServer((socket) => socket.destroy());
  private socket?: WebSocket;
  private last?: { x: number; y: number; at: number };
  private localizedAt = 0;
  private unwatch?: () => void;
  private abort?: () => void;
  private crs?: string;
  private timer?: NodeJS.Timeout;
  private closed = false;
  private ready?: Promise<void>;

  constructor(
    readonly view: LiveView,
    private readonly lost: (reason: string) => void,
  ) {}

  get fresh() {
    return (
      !this.closed &&
      this.lock.listening &&
      Date.now() - this.localizedAt <= 3000 &&
      !!this.last &&
      Date.now() - this.last.at <= 3000
    );
  }

  wait(vrs: VrsGrpc, monitorUrl = this.view.webSocketUrl) {
    return (this.ready ??= new Promise<void>((resolve, reject) => {
      let started = false;
      this.abort = () => reject(new NavigationError(409, 'PAGE_CLOSED'));
      const fail = (code: string) => {
        if (this.closed) return;
        reject(new NavigationError(503, code));
        this.stopWatching();
        if (started) this.lost(code);
      };
      const deadline = Date.now() + 3000;
      const arm = () => {
        if (!started && this.fresh) {
          started = true;
          resolve();
        }
        clearTimeout(this.timer);
        const expires = started ? Math.min(this.last!.at, this.localizedAt) + 3000 : deadline;
        this.timer = setTimeout(() => fail('LOCALIZATION_LOST'), expires - Date.now());
      };
      arm();
      this.lock.on('error', () => fail('DEVICE_BUSY'));
      const port = deviceLockPort(this.view.identity);
      this.lock.listen({ host: '127.0.0.1', port, exclusive: true }, () => {
        if (this.closed) return this.lock.close();
        let socket: WebSocket;
        try {
          this.unwatch = vrs.watchSafety(() => {
            this.localizedAt = Date.now();
            arm();
          }, fail);
          socket = this.socket = new WebSocket(monitorUrl, { maxPayload: 65536, perMessageDeflate: false });
        } catch {
          return fail('LOCALIZATION_LOST');
        }
        socket.on('error', () => fail('LOCALIZATION_LOST')).on('close', () => fail('LOCALIZATION_LOST'));
        socket.once('open', () => {
          if (!this.closed)
            socket.send(JSON.stringify({ op: 'subscribe', topic: 'slam_pose', type: 'dds_data::Pose2f' }));
        });
        socket.on('message', (raw, binary) => {
          if (this.closed || binary) return;
          try {
            const { op, topic, msg } = JSON.parse(raw.toString());
            if (op !== 'publish' || topic !== 'slam_pose') return;
            if (msg?.sketch_id !== this.view.sketchId) return fail('MAP_CHANGED');
            if (![msg.x, msg.y, msg.theta].every(Number.isFinite)) return fail('POSE_INVALID');
            this.last = { x: msg.x, y: msg.y, at: Date.now() };
            arm();
          } catch {
            fail('POSE_INVALID');
          }
        });
      });
    }));
  }

  verify(pose: ReceivedPose) {
    const sample = this.last;
    if (!this.fresh || !sample || Math.hypot(sample.x - pose.x, sample.y - pose.y) > 0.25)
      throw new NavigationError(503, 'POSE_MISMATCH');
    this.crs ??= pose.crs;
    if (this.crs !== pose.crs) throw new NavigationError(503, 'MAP_CHANGED');
    return pose;
  }

  private stopWatching() {
    this.closed = true;
    this.abort?.();
    this.unwatch?.();
    clearTimeout(this.timer);
    this.socket?.terminate();
  }

  close() {
    this.stopWatching();
    this.lock.close();
  }
}
