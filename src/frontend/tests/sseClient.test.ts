import { afterEach, beforeEach, expect, it, vi } from "vitest";

const streams: Stream[] = [];
class Stream extends EventTarget {
  static OPEN = 1;
  static CLOSED = 2;
  readyState = 0;
  constructor() {
    super();
    streams.push(this);
  }
  send(type: string, data: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
  connect(instanceId: string, heartbeatMs = 5000) {
    this.readyState = Stream.OPEN;
    this.dispatchEvent(new Event("open"));
    this.send("connected", { instanceId, heartbeatMs, clientId: streams.length });
  }
  fail(state = Stream.CLOSED) {
    this.readyState = state;
    this.dispatchEvent(new Event("error"));
  }
  close() {
    this.readyState = Stream.CLOSED;
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", Stream);
});

afterEach(() => {
  streams.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("TC-SSE-048 replaces a silent stream once for all subscribers and ignores stale events", async () => {
  const { subscribeNavigation, subscribeMemStoreKey, subscribeSseEvents } =
    await import("../src/api/sseClient");
  const offline = vi.fn(),
    restart = vi.fn(),
    onRobot = vi.fn(),
    onFlow = vi.fn(),
    onNav = vi.fn();
  const sync = vi.fn();
  const release = subscribeNavigation(onNav, sync, offline, restart);
  const releaseRobot = subscribeMemStoreKey("R", onRobot);
  const first = streams[0];
  first.connect("one");
  for (let i = 0; i < 4; i++) {
    vi.advanceTimersByTime(5000);
    first.send("ping", { type: "ping" });
  }
  vi.advanceTimersByTime(14999);
  expect(first.readyState).toBe(Stream.OPEN);
  vi.advanceTimersByTime(1);
  expect(offline).toHaveBeenCalledTimes(1);
  expect(first.readyState).toBe(Stream.CLOSED);
  const releaseFlow = subscribeSseEvents(onFlow);
  expect(streams).toHaveLength(1);
  vi.advanceTimersByTime(1000);
  expect(streams).toHaveLength(2);
  const second = streams[1];
  second.dispatchEvent(new Event("open"));
  expect(sync).toHaveBeenCalledTimes(1);
  second.connect("one");
  second.send("connected", { instanceId: " " });
  second.send("connected", {});
  expect(restart).not.toHaveBeenCalled();
  second.connect("two");
  second.send("connected", { instanceId: "two" });
  first.send("connected", { instanceId: "one" });
  first.send("navigation.status", { revision: 99 });
  expect(restart).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalledTimes(3);
  expect(restart.mock.invocationCallOrder[0]).toBeLessThan(sync.mock.invocationCallOrder[2]);
  expect(onNav).not.toHaveBeenCalled();
  second.send("navigation.status", { revision: 0 });
  second.send("mapping.status", { id: 1 });
  second.send("memstore/entry-current", { key: "R", value: 2 });
  expect(onNav).toHaveBeenCalledWith("navigation.status", { revision: 0 });
  expect(onFlow).toHaveBeenCalledWith("mapping.status", { id: 1 });
  expect(onRobot).toHaveBeenCalledWith(expect.objectContaining({ value: 2 }));
  release();
  releaseRobot();
  expect(second.readyState).toBe(Stream.OPEN);
  releaseFlow();
  expect(second.readyState).toBe(Stream.CLOSED);
  expect(vi.getTimerCount()).toBe(0);
});

it("TC-SSE-048 caps retries for closed streams and cancels the last pending retry", async () => {
  const { subscribeNavigation } = await import("../src/api/sseClient");
  const restart = vi.fn();
  const release = subscribeNavigation(vi.fn(), vi.fn(), vi.fn(), restart);
  streams[0].connect("one");
  for (const delay of [1000, 2000, 4000, 8000, 10000, 10000]) {
    const count = streams.length;
    streams[count - 1].fail();
    vi.advanceTimersByTime(delay - 1);
    expect(streams).toHaveLength(count);
    vi.advanceTimersByTime(1);
    expect(streams).toHaveLength(count + 1);
  }
  expect(restart).not.toHaveBeenCalled();
  streams.at(-1)!.connect("two");
  expect(restart).toHaveBeenCalledTimes(1);
  streams.at(-1)!.fail();
  vi.advanceTimersByTime(1000);
  expect(streams).toHaveLength(8);
  streams.at(-1)!.fail();
  release();
  vi.advanceTimersByTime(60000);
  expect(streams).toHaveLength(8);
  expect(vi.getTimerCount()).toBe(0);
});

it("TC-SSE-048 leaves native reconnects alone, supports legacy pings and bounds a missing handshake", async () => {
  const { subscribeNavigation } = await import("../src/api/sseClient");
  const restart = vi.fn();
  const release = subscribeNavigation(vi.fn(), vi.fn(), vi.fn(), restart);
  const first = streams[0];
  first.connect("one");
  first.fail(0);
  vi.advanceTimersByTime(3000);
  expect(streams).toHaveLength(1);
  first.send("connected", { instanceId: "one" });
  vi.advanceTimersByTime(30000);
  first.send("ping", { type: "ping" });
  vi.advanceTimersByTime(89999);
  expect(streams).toHaveLength(1);
  vi.advanceTimersByTime(1001);
  expect(streams).toHaveLength(2);
  streams[1].send("connected", { instanceId: "" });
  streams[1].send("ping", { type: "ping" });
  vi.advanceTimersByTime(15000);
  expect(streams[1].readyState).toBe(Stream.CLOSED);
  expect(restart).not.toHaveBeenCalled();
  release();
});

it("TC-SSE-049 isolates task consumers and blocks navigation updates before a valid handshake", async () => {
  const { subscribeNavigation, subscribeMemStoreKey, subscribeSseEvents } =
    await import("../src/api/sseClient");
  const { subscribeTaskEvents } = await import("../src/api/taskApi");
  const nav = vi.fn(),
    restart = vi.fn(),
    task = vi.fn(),
    robot = vi.fn(),
    mapping = vi.fn();
  const releaseNav = subscribeNavigation(nav, vi.fn(), vi.fn(), restart);
  const releaseTask = subscribeTaskEvents(task);
  const releaseRobot = subscribeMemStoreKey("R", robot);
  const releaseMapping = subscribeSseEvents((type, data) => {
    if (type === "mapping.status") mapping(data);
  });
  const first = streams[0];
  first.connect("one");
  first.fail(0);
  first.send("navigation.status", { state: "Stopped", revision: 99 });
  first.send("connected", { instanceId: " one " });
  expect(restart).not.toHaveBeenCalled();
  expect(nav).not.toHaveBeenCalled();
  first.connect("one");
  first.fail();
  vi.advanceTimersByTime(1000);
  const second = streams[1];
  second.connect("two");
  for (const source of [first, second]) {
    source.send("task-flow-engine/flow-current", { id: "F" });
    source.send("mapping.status", { id: "M" });
    source.send("navigation.status", { state: "Running", revision: 1 });
    source.send("memstore/entry-current", { key: "R", value: "current" });
  }
  expect(restart).toHaveBeenCalledTimes(1);
  expect(task.mock.calls).toEqual([["task-flow-engine/flow-current", { id: "F" }]]);
  expect(nav.mock.calls).toEqual([["navigation.status", { state: "Running", revision: 1 }]]);
  expect(mapping).toHaveBeenCalledTimes(1);
  expect(robot).toHaveBeenCalledTimes(1);
  releaseRobot();
  releaseNav();
  releaseTask();
  releaseMapping();
  expect(vi.getTimerCount()).toBe(0);
});

it("TC-SSE-050 protects other consumers when a callback throws or a subscription is released twice", async () => {
  const { subscribeNavigation, subscribeMemStoreKey, subscribeSseEvents } =
    await import("../src/api/sseClient");
  const report = vi.fn();
  vi.stubGlobal("reportError", report);
  const fail = () => {
    throw new Error("subscriber failure");
  };
  const bad = subscribeMemStoreKey("R", fail, fail);
  const robot = vi.fn();
  const releaseRobot = subscribeMemStoreKey("R", robot);
  const removeOne = subscribeMemStoreKey("R", robot);
  const sync = vi.fn();
  const releaseNav = subscribeNavigation(vi.fn(), sync, vi.fn(), vi.fn());
  const first = streams[0];
  first.connect("one");
  expect(sync).toHaveBeenCalledTimes(1);
  removeOne();
  removeOne();
  first.send("memstore/entry-current", { key: "R", value: 1 });
  expect(robot).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledTimes(2);
  bad();
  releaseRobot();
  const releaseExtra = subscribeSseEvents(vi.fn());
  first.fail();
  releaseExtra();
  releaseExtra();
  vi.advanceTimersByTime(1000);
  expect(streams).toHaveLength(2);
  streams[1].connect("one");
  expect(sync).toHaveBeenCalledTimes(2);
  releaseNav();
  expect(vi.getTimerCount()).toBe(0);
});
