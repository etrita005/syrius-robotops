import { afterEach, describe, expect, it, vi } from "vitest";
import { TOPICS_BY_WS } from "../../src/components/robots/robot-visualization/config/topics";
import { ConnectionManager, type SocketPort } from "../../src/components/robots/robot-visualization/state/connectionManager";
import { LatestDataStore } from "../../src/components/robots/robot-visualization/state/latestDataStore";
import { StatsStore } from "../../src/components/robots/robot-visualization/state/statsStore";

class FakeSocket implements SocketPort {
  static instances: FakeSocket[] = [];
  readyState = 0;
  binaryType: BinaryType = "blob";
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor() {
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }

  message(data: string | ArrayBuffer): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  remoteClose(): void {
    this.readyState = 3;
    this.onclose?.(new Event("close") as unknown as CloseEvent);
  }
}

function makeManager(autoReconnect = false): {
  manager: ConnectionManager;
  store: LatestDataStore;
  stats: StatsStore;
} {
  FakeSocket.instances = [];
  const store = new LatestDataStore();
  const stats = new StatsStore();
  const manager = new ConnectionManager({
    socketFactory: () => new FakeSocket(),
    store,
    stats,
    autoReconnect,
    reconnectBaseMs: 10,
    reconnectMaxMs: 20,
  });
  return { manager, store, stats };
}

function makeMediaFrame(topic: string): ArrayBuffer {
  const header = new TextEncoder().encode(
    JSON.stringify({
      topic,
      codec: "jpeg",
      width: 1,
      height: 1,
      stride: 1,
      timestamp: 4,
      data_size: 1,
    }),
  );
  const buffer = new ArrayBuffer(12 + header.length + 1);
  const bytes = new Uint8Array(buffer);
  bytes.set([73, 83, 66, 49]);
  const view = new DataView(buffer);
  view.setUint32(4, header.length, true);
  view.setUint32(8, 1, true);
  bytes.set(header, 12);
  bytes[12 + header.length] = 7;
  return buffer;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("[TC-CONN / TC-PROTO] Connection manager", () => {
  it("subscribes once and only emits read-only operations", () => {
    const { manager } = makeManager();
    const pose = TOPICS_BY_WS.get("slam_pose")!;
    manager.setDesiredTopics([pose]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    expect(socket.binaryType).toBe("arraybuffer");
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0])).toMatchObject({
      op: "subscribe",
      topic: "slam_pose",
      type: "dds_data::Pose2f",
    });

    manager.setDesiredTopics([pose]);
    expect(socket.sent).toHaveLength(1);

    manager.setDesiredTopics([]);
    expect(socket.sent).toHaveLength(2);
    expect(JSON.parse(socket.sent[1])).toEqual({ op: "unsubscribe", topic: "slam_pose" });
    expect(socket.sent.every((message) => ["subscribe", "unsubscribe"].includes(JSON.parse(message).op))).toBe(true);
    manager.dispose();
  });

  it("[TC-PATH-009] decodes published JSON and marks topics waiting on unsubscribe", () => {
    const { manager, store, stats } = makeManager();
    const pose = TOPICS_BY_WS.get("slam_pose")!;
    manager.setDesiredTopics([pose]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    socket.message(
      JSON.stringify({
        op: "publish",
        topic: "slam_pose",
        msg: { timestamp: 1, x: 2, y: 3, theta: 0.5 },
      }),
    );
    expect(store.get("slam_pose")?.value).toEqual({
      timestamp: 1,
      x: 2,
      y: 3,
      theta: 0.5,
    });
    expect(stats.snapshot()[0].decoded).toBe(1);
    manager.setDesiredTopics([]);
    expect(store.getStatus("slam_pose")).toBe("waiting");
    expect(store.get("slam_pose")?.value).toBeUndefined();
    manager.dispose();
  });

  it("[TC-MEDIA-003] stores valid media frames and rejects malformed frames", () => {
    const { manager, store, stats } = makeManager();
    const camera = TOPICS_BY_WS.get("sensors_camera_image")!;
    manager.setDesiredTopics([camera]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    const subscribe = JSON.parse(socket.sent[0]);
    expect(subscribe.media).toEqual({ codec: "jpeg" });
    socket.message(makeMediaFrame("sensors_camera_image"));
    expect(store.get("sensors_camera_image")?.value).toMatchObject({
      header: { topic: "sensors_camera_image", width: 1 },
    });
    socket.message(new ArrayBuffer(2));
    const snapshot = stats.snapshot();
    expect(snapshot.find((entry) => entry.topic === "__protocol__")?.decodeErrors).toBe(1);
    manager.dispose();
  });

  it("[TC-CONN-004/005] ignores old socket events and marks data stale on close", () => {
    const { manager, store } = makeManager();
    const pose = TOPICS_BY_WS.get("slam_pose")!;
    manager.setDesiredTopics([pose]);
    manager.connect("ws://robot:10081");
    const first = FakeSocket.instances[0];
    first.open();
    first.message(
      JSON.stringify({ op: "publish", topic: "slam_pose", msg: { x: 1, y: 1, theta: 0 } }),
    );
    expect(store.get("slam_pose")?.status).toBe("valid");
    const oldOnMessage = first.onmessage;

    manager.connect("ws://robot-b:10081");
    const second = FakeSocket.instances[1];
    second.open();
    second.message(
      JSON.stringify({ op: "publish", topic: "slam_pose", msg: { x: 2, y: 2, theta: 0 } }),
    );
    oldOnMessage?.(new MessageEvent("message", { data: JSON.stringify({ op: "publish", topic: "slam_pose", msg: { x: 9, y: 9, theta: 0 } }) }));
    expect(store.get("slam_pose")?.value).toMatchObject({ x: 2, y: 2 });
    second.remoteClose();
    expect(store.get("slam_pose")?.status).toBe("stale");
    manager.dispose();
  });

  it("[TC-PATH-008/009] drops out-of-order paths and preserves empty invalidation", () => {
    const { manager, store } = makeManager();
    const route = TOPICS_BY_WS.get("nav_route_path")!;
    manager.setDesiredTopics([route]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    const publish = (sequence: number, poses: unknown[]) =>
      socket.message(
        JSON.stringify({
          op: "publish",
          topic: "nav_route_path",
          msg: { sequence_number: sequence, path: { poses }, goal: { x: 0, y: 0, theta: 0 } },
        }),
      );
    publish(2, [{ pose: { x: 2, y: 0, theta: 0 } }]);
    publish(1, [{ pose: { x: 1, y: 0, theta: 0 } }]);
    expect((store.get("nav_route_path")?.value as { poses: unknown[] }).poses).toHaveLength(1);
    publish(3, []);
    expect((store.get("nav_route_path")?.value as { empty: boolean }).empty).toBe(true);
    publish(2, [{ pose: { x: 2, y: 0, theta: 0 } }]);
    expect((store.get("nav_route_path")?.value as { empty: boolean }).empty).toBe(true);
    manager.dispose();
  });

  it("[TC-PATH-008] recovers from a bounded publisher clock rollback after a quiet period", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const { manager, store } = makeManager();
    const route = TOPICS_BY_WS.get("nav_route_path")!;
    manager.setDesiredTopics([route]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    const publish = (sequence: number, x: number) =>
      socket.message(
        JSON.stringify({
          op: "publish",
          topic: "nav_route_path",
          msg: { sequence_number: sequence, path: { poses: [{ pose: { x, y: 0, theta: 0 } }] } },
        }),
      );
    publish(2_000_000, 2);
    vi.setSystemTime(1_006_000);
    publish(1_000_000, 1);
    expect((store.get("nav_route_path")?.value as { poses: Array<{ x: number }> }).poses[0].x).toBe(1);
    manager.dispose();
  });

  it("drops unsolicited topics", () => {
    const { manager, store } = makeManager();
    const pose = TOPICS_BY_WS.get("slam_pose")!;
    manager.setDesiredTopics([pose]);
    manager.connect("ws://robot:10081");
    const socket = FakeSocket.instances[0];
    socket.open();
    socket.message(
      JSON.stringify({ op: "publish", topic: "nav_route_path", msg: { path: { poses: [] } } }),
    );
    expect(store.get("nav_route_path")).toBeUndefined();
    manager.dispose();
  });

  it("waits for verification before opening and never subscribes if the open check rejects", async () => {
    const { manager } = makeManager();
    let allowConnect!: () => void;
    let rejectOpen!: (error: Error) => void;
    const beforeConnect = new Promise<void>((resolve) => { allowConnect = resolve; });
    const afterOpen = new Promise<void>((_, reject) => { rejectOpen = reject; });
    const verify = vi.fn<() => Promise<void>>()
      .mockReturnValueOnce(beforeConnect)
      .mockReturnValueOnce(afterOpen);

    try {
      manager.setDesiredTopics([TOPICS_BY_WS.get("slam_pose")!]);
      manager.connect("ws://robot:10081", false, verify);
      expect(verify).toHaveBeenCalledTimes(1);
      await Promise.resolve();
      expect(FakeSocket.instances).toHaveLength(0);
      allowConnect();
      await beforeConnect;

      expect(FakeSocket.instances).toHaveLength(1);
      const socket = FakeSocket.instances[0];
      socket.open();
      expect(verify).toHaveBeenCalledTimes(2);
      await Promise.resolve();
      expect(manager.getStatus().state).toBe("connecting");
      expect(socket.sent).toHaveLength(0);

      rejectOpen(new Error("Visualization session expired"));
      await afterOpen.catch(() => {});
      expect(manager.getStatus()).toMatchObject({ state: "error", error: "Visualization session expired" });
      expect(socket.readyState).toBe(3);
      expect(socket.sent).toHaveLength(0);
    } finally {
      manager.dispose();
    }
  });

  it("verifies again before reconnecting and restoring desired subscriptions", async () => {
    vi.useFakeTimers();
    const { manager } = makeManager(true);
    const pose = TOPICS_BY_WS.get("slam_pose")!;
    const verify = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    manager.setDesiredTopics([pose]);
    manager.connect("ws://robot:10081", false, verify);
    await Promise.resolve();
    const first = FakeSocket.instances[0];
    first.open();
    await Promise.resolve();
    expect(verify).toHaveBeenCalledTimes(2);
    expect(first.sent).toHaveLength(1);

    first.remoteClose();
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(20);
    expect(verify).toHaveBeenCalledTimes(3);
    expect(FakeSocket.instances).toHaveLength(1);
    await Promise.resolve();
    expect(FakeSocket.instances).toHaveLength(2);

    const second = FakeSocket.instances[1];
    second.open();
    expect(verify).toHaveBeenCalledTimes(4);
    expect(second.sent).toHaveLength(0);
    await Promise.resolve();
    expect(second.sent).toHaveLength(1);
    expect(JSON.parse(second.sent[0])).toMatchObject({ op: "subscribe", topic: "slam_pose" });
    manager.dispose();
  });
});
