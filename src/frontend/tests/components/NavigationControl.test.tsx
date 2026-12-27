import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { NavigationAlerts } from "../../src/components/robots/robot-visualization/state/navigationAlerts";
import { NavigationControlPanel } from "../../src/components/robots/robot-visualization/components/NavigationControlPanel";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useNavigationControl } from "../../src/components/robots/robot-visualization/hooks/useNavigationControl";
import { connectionManager } from "../../src/components/robots/robot-visualization/state/connectionManager";
import { latestDataStore } from "../../src/components/robots/robot-visualization/state/latestDataStore";
import { decodePose } from "../../src/components/robots/robot-visualization/dds/decoders/pose";

const idle = {
  solutionId: "S",
  robotId: "R",
  vectorId: "M2",
  mapRevision: "v7",
  revision: 0,
  state: "Idle",
  canControl: true,
};
const a = { id: "M2:A", name: "A", x: 1.25, y: -2.5 };
const b = { ...a, id: "M2:B", name: "B" };
const snapshot = { ...idle, frame: "map", unit: "m", pointsVersion: "1", points: [a, b], warnings: [] };
const running = { ...idle, revision: 1, state: "Running", taskId: "T", target: a };
const accepted = { ...running, leaseToken: "test", controlEpoch: 1 };
const requests: { action: string; body: Record<string, unknown>; sketchId: string | null }[] = [];
let stream: EventTarget;
const responses = new Map<string, Promise<unknown>>();

function delay(action: string) {
  let resolve!: (value: unknown) => void;
  responses.set(
    action,
    new Promise((done) => {
      resolve = done;
    }),
  );
  return resolve;
}

beforeEach(() => {
  stream = new EventTarget();
  vi.stubGlobal(
    "EventSource",
    class {
      static OPEN = 1;
      readyState = 1;
      addEventListener = stream.addEventListener.bind(stream);
      removeEventListener = stream.removeEventListener.bind(stream);
      close() {}
    },
  );
  latestDataStore.set("nav_global_map", {});
  vi.spyOn(connectionManager, "getStatus").mockReturnValue({ state: "connected" });
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    const action = url.split("/").pop()!;
    const sketchId = new Headers(options.headers).get("X-Navigation-Sketch-Id");
    requests.push({ action, body: JSON.parse(String(options.body ?? "{}")), sketchId });
    const data =
      (await responses.get(action)) ?? (action === "points" ? snapshot : action === "tasks" ? accepted : idle);
    return { ok: data !== mapUnverified, status: data === mapUnverified ? 503 : 200, json: async () => data };
  });
});

afterEach(() => {
  cleanup();
  requests.length = 0;
  responses.clear();
  latestDataStore.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open() {
  const { result } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  expect(requests).toHaveLength(0);
  await act(async () => result.current.control.toggle());
  expect(result.current.map.points).toEqual(snapshot.points);
  return result;
}

const mapUnverified = { error: "MAP_UNVERIFIED" };
const readonlyStatus = { ...idle, vectorId: null, mapRevision: null, canControl: false };
const live = { ...snapshot, sketchId: "floor-1", canControl: false };
function pose(sketch_id: string) {
  latestDataStore.set("slam_pose", decodePose({ x: 0, y: 1, theta: 0, sketch_id }));
}

it("retries on first valid pose and allows only local selection on live points", async () => {
  responses.set("status", Promise.resolve(readonlyStatus));
  responses.set("points", Promise.resolve(mapUnverified));
  function Panel() {
    return <NavigationControlPanel model={useNavigationControl("S", "R", "visual", true)} />;
  }
  render(<Panel />);
  await act(async () => {
    fireEvent.click(screen.getByTestId("navigation-toggle"));
  });
  expect(screen.queryByText("A")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("Map unverified");
  responses.set("points", Promise.resolve(live));
  await act(async () => {
    pose("floor-1");
    pose("floor-1");
  });
  expect(requests.filter((r) => r.action === "points").map((r) => r.sketchId)).toEqual([null, "floor-1"]);
  fireEvent.click(screen.getByText("A"));
  fireEvent.click(screen.getByLabelText("Select B"));
  expect(screen.getByText("A").closest("button")?.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("1 / 2 checked")).toBeTruthy();
  expect(screen.getByText(/Read only/)).toBeTruthy();
  expect(screen.getByTestId("navigation-start").hasAttribute("disabled")).toBe(true);
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
});

it("drops selections and late responses across sketch changes and expires silent poses", async () => {
  vi.useFakeTimers();
  pose("floor-1");
  responses.set("status", Promise.resolve(readonlyStatus));
  responses.set("points", Promise.resolve(live));
  const model = await open();
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
  act(() => model.current.control.edit({ focusedId: a.id, checkedIds: [a.id] }));
  const late = delay("points");
  act(() => {
    void model.current.control.refresh();
  });
  responses.set("points", Promise.resolve({ ...live, sketchId: "floor-2", points: [b] }));
  await act(async () => {
    pose("floor-2");
    expect(model.current.control.read().snapshot).toBeNull();
  });
  await act(async () => late(live));
  expect(model.current.map.points).toEqual([b]);
  expect(model.current.checkedIds).toEqual([]);
  expect(model.current.focusedId).toBeNull();
  act(() => {
    vi.advanceTimersByTime(3001);
  });
  expect(model.current.points).toEqual([]);
  await act(async () => pose("floor-2"));
  expect(model.current.points).toEqual([b]);
  act(() => latestDataStore.markWaiting("slam_pose"));
  expect(model.current.map.points).toEqual([]);
});

it("never substitutes a sketch for strict mock matching or accepts controllable live data", async () => {
  pose("floor-1");
  const { result } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  const disabled = { ...idle, canControl: false };
  for (const [points, status] of [
    [live, idle],
    [{ ...live, canControl: true }, disabled],
    [{ ...live, sketchId: "other" }, disabled],
    [{ ...live, frame: "odom" }, disabled],
    [live, { ...disabled, vectorId: "other" }],
    [{ ...snapshot, canControl: false }, readonlyStatus],
    [snapshot, { ...idle, mapRevision: "other" }],
  ]) {
    responses.set("points", Promise.resolve(points));
    responses.set("status", Promise.resolve(status));
    await act(async () => {
      result.current.control.toggle();
    });
    expect(result.current.points).toEqual([]);
    act(result.current.control.off);
  }
});

it("NAV-INT-02 publishes only the latest refresh and retains exact coordinates", async () => {
  const model = await open();
  const control = model.current.control;
  act(() => control.edit({ checkedIds: [a.id, b.id], focusedId: a.id }));
  const finishOld = delay("points");
  act(() => {
    void control.refresh();
  });
  const moved = { ...snapshot, points: [{ ...a, x: 1.2501 }, b] };
  responses.set("points", Promise.resolve(moved));
  await act(control.refresh);
  await act(async () => finishOld(snapshot));
  expect(model.current.checkedIds).toEqual([b.id]);
  expect(model.current.focusedId).toBeNull();
  expect(model.current.map.points).toEqual(moved.points);
});

it("NAV-INT-11 ignores foreign or old events and revokes on stream loss before resync", async () => {
  const model = await open();
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  const event = (value: unknown) =>
    stream.dispatchEvent(new MessageEvent("navigation.status", { data: JSON.stringify({ payload: value }) }));
  act(() => {
    event(idle);
    event({ ...idle, solutionId: "other", revision: 9 });
  });
  expect(model.current.status?.state).toBe("Running");
  const finishRefresh = delay("points");
  act(() => {
    void model.current.control.refresh();
  });
  await act(async () => {
    stream.dispatchEvent(new Event("error"));
  });
  expect(requests.at(-1)?.action).toBe("revoke");
  const resume = delay("status");
  act(() => {
    stream.dispatchEvent(new Event("open"));
  });
  await act(async () => finishRefresh(snapshot));
  expect(model.current.startReason).toContain("Waiting");
  await act(async () => resume({ ...idle, state: "Stopped", revision: 3 }));
  expect(model.current.startReason).toBe("");
  expect(requests.filter((r) => r.action === "tasks")).toHaveLength(1);
});

it("keeps reconnect locked on foreign or pre-outage status until verified", async () => {
  responses.set("status", Promise.resolve({ ...idle, revision: 3 }));
  const model = await open();
  for (const status of [idle, { ...idle, robotId: "other", revision: 4 }]) {
    responses.set("status", Promise.resolve(status));
    await act(async () => {
      stream.dispatchEvent(new Event("error"));
      stream.dispatchEvent(new Event("open"));
    });
    act(() => model.current.map.onFocus(a.id));
    expect(model.current.startReason).toContain("Waiting");
    await act(() => model.current.control.start());
  }
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
  responses.set("status", Promise.resolve({ ...idle, revision: 4 }));
  await act(model.current.control.refresh);
  expect(model.current.startReason).toBe("");
});

it("NAV-INT-13 revokes the exact pending page and never adopts a late create", async () => {
  const model = await open();
  const control = model.current.control;
  const finish = delay("tasks");
  act(() => {
    model.current.map.onFocus(a.id);
    void control.start();
    control.off();
    control.toggle();
  });
  const create = requests.find((r) => r.action === "tasks")!;
  expect(requests.find((r) => r.action === "revoke")?.body.pageInstanceId).toBe(create.body.pageInstanceId);
  await act(async () => finish(accepted));
  expect(control.canStop).toBe(false);
  expect(model.current.status?.state).toBe("Idle");
});

it("does not renew a stalled stop or queue heartbeats behind a delayed response", async () => {
  vi.useFakeTimers();
  const model = await open();
  const control = model.current.control;
  act(() => model.current.map.onFocus(a.id));
  await act(() => control.start());
  const renew = delay("heartbeat");
  act(() => {
    vi.advanceTimersByTime(4000);
  });
  const stop = delay("stop");
  act(() => {
    void control.stop();
  });
  await act(async () => renew(running));
  act(() => {
    vi.advanceTimersByTime(6000);
  });
  expect(requests.filter((r) => r.action === "heartbeat")).toHaveLength(1);
  expect(model.current.startReason).toContain("Stopping");
  await act(async () => stop({ ...running, state: "Stopped", revision: 2 }));
  expect(model.current.startReason).toBe("");
  expect(model.current.focusedId).toBe(a.id);
});

it("keeps a failed revoke visible after Off despite newer running feedback", async () => {
  const model = await open();
  responses.set("alerts", Promise.resolve([]));
  render(<NavigationAlerts />);
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  let fail!: () => void;
  responses.set(
    "revoke",
    new Promise((_, reject) => {
      fail = () => reject(new Error("offline"));
    }),
  );
  const feedback = (state: string, revision: number) =>
    stream.dispatchEvent(
      new MessageEvent("navigation.status", {
        data: JSON.stringify({ ...running, state, revision }),
      }),
    );
  await act(async () => {
    model.current.control.off();
    feedback("Running", 2);
    fail();
  });
  expect(screen.getByTestId("navigation-alert")).toBeTruthy();
  act(() => {
    feedback("Stopped", 3);
  });
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("suppresses repeated Enter on Start and rejects duplicate selections", async () => {
  const model = await open();
  act(() => model.current.control.edit({ focusedId: a.id }));
  render(<NavigationControlPanel model={model.current} />);
  expect(fireEvent.keyDown(screen.getByTestId("navigation-start"), { key: "Enter", repeat: true })).toBe(false);
  act(() => model.current.control.edit({ mode: "loop", checkedIds: [a.id, a.id] }));
  await act(() => model.current.control.start());
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
});

it("NAV-INT-02 drops a pending refresh after Off and a different connection attempt", async () => {
  const { result, rerender } = renderHook((attempt: string) => useNavigationControl("S", "R", attempt, true), {
    initialProps: "first",
  });
  const finish = delay("points");
  act(() => {
    result.current.control.toggle();
  });
  rerender("second");
  expect(result.current.enabled).toBe(false);
  responses.set("points", Promise.resolve({ ...snapshot, points: [b] }));
  await act(async () => {
    result.current.control.toggle();
  });
  await act(async () => finish(snapshot));
  expect(result.current.map.points).toEqual([b]);
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
});

it("NAV-INT-08 only matching terminal evidence clears the original task after robot reassignment", async () => {
  const alert = { ...running, state: "Unconfirmed", revision: 2 };
  responses.set("alerts", Promise.resolve([alert]));
  responses.set("verify", Promise.resolve({ ...alert, state: "Stopping", revision: 3 }));
  render(<NavigationAlerts />);
  await screen.findByTestId("navigation-alert");
  const feedback = (status: object) =>
    stream.dispatchEvent(
      new MessageEvent("navigation.status", {
        data: JSON.stringify({ payload: status }),
      }),
    );
  act(() => {
    feedback({ ...idle, taskId: null, revision: 10 });
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("navigation-retry"));
  });
  expect(requests.find((r) => r.action === "verify")?.body).toEqual({ taskId: running.taskId });
  expect(screen.getByTestId("navigation-alert")).toBeTruthy();
  act(() => {
    feedback({ ...alert, state: "Stopped", revision: 4, alertOnly: true });
  });
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("NAV-INT-11 retains the current task when a detached device reports a late terminal event", async () => {
  const model = await open();
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  const detached = { ...running, alertOnly: true, taskId: "prior", revision: 100, state: "Stopped" };
  act(() => {
    stream.dispatchEvent(new MessageEvent("navigation.status", { data: JSON.stringify(detached) }));
  });
  expect(model.current.status?.taskId).toBe(running.taskId);
  expect(model.current.control.canStop).toBe(true);
});

it("TC-E2E-NAV-018 binds live confirmation to the current draft, refresh and page", async () => {
  pose("floor-1");
  responses.set("points", Promise.resolve({ ...live, canControl: true }));
  responses.set("status", Promise.resolve({ ...readonlyStatus, live: true }));
  responses.set("tasks", Promise.resolve({ ...accepted, live: true }));
  const model = await open();
  const control = model.current.control;
  act(() => control.selectOnMap(a.id));
  await act(control.start);
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
  act(() => control.confirmLive(true));
  await act(control.refresh);
  expect(control.read().confirmed).toBe(false);
  act(() => control.confirmLive(true));
  await act(control.start);
  expect(requests.find((r) => r.action === "tasks")?.body).toMatchObject({
    confirmLiveMotion: true,
    visualizationPageInstanceId: "visual",
    pointIds: [a.id],
  });
  expect(control.read().confirmed).toBe(false);
  expect(control.canStop).toBe(true);
  await act(async () => pose("new"));
  expect(requests.some((r) => r.action === "revoke")).toBe(true);
});
