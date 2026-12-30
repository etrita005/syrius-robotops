import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { subscribeSseEvents } from "../../src/api/sseClient";
import { NavigationAlerts } from "../../src/components/robots/robot-visualization/state/navigationAlerts";
import { SiteObjectPanel } from "../../src/components/robots/robot-visualization/components/SiteObjectPanel";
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
const accepted = running;
const requests: { action: string; body: Record<string, unknown>; sketchId: string | null }[] = [];
let stream: EventTarget;
let releaseStream: () => void;
function announce(instanceId = "old") {
  stream.dispatchEvent(new MessageEvent("connected", { data: JSON.stringify({ instanceId, heartbeatMs: 5000 }) }));
}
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
  releaseStream = subscribeSseEvents(() => {});
  announce();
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
  releaseStream();
  requests.length = 0;
  responses.clear();
  latestDataStore.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open() {
  const { result } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  expect(requests.map((r) => r.action)).toEqual(["status"]);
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

it("keeps selection separate from custom deletion and exposes only allowed row actions", async () => {
  const common = {
    kind: "carrier",
    carrierType: "cart",
    installPointWkt: "POINT(0 0)",
    revision: "1",
    perceptionWkt: "",
    footprintWkt: "",
    kinematicsText: "",
    references: 0,
  };
  responses.set(
    "site-objects",
    Promise.resolve([
      { ...common, id: "builtin:empty", name: "Empty", source: "builtin" },
      { ...common, id: "c1", name: "Bay cart", source: "custom", deviceName: "studio-c1-v1" },
      { ...common, id: "c2", name: "Linked", source: "custom", references: 1 },
    ]),
  );
  function Library() {
    return <SiteObjectPanel model={useNavigationControl("S", "R", "visual", true)} />;
  }
  render(<Library />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Carriers & facilities" })));
  expect(screen.getAllByRole("button", { name: /^View details for / })).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Delete Empty" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Edit Empty" })).toBeNull();
  expect(screen.getByRole("button", { name: "Edit Linked" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Delete Linked" })).toBeDisabled();
  const empty = screen.getByRole("button", { name: /^Empty Carrier/ });
  fireEvent.click(empty);
  fireEvent.click(screen.getByRole("button", { name: "Delete Bay cart" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Delete Bay cart from the shared library?");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(empty).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Set carrier" })).toBeDisabled();
  expect(requests.every((r) => ["status", "site-objects"].includes(r.action))).toBe(true);
});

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

it("NAV-INT-11 ignores foreign or old events and keeps Stop available across stream loss", async () => {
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
  expect(requests.some((r) => ["stop", "revoke"].includes(r.action))).toBe(false);
  expect(model.current.control.canStop).toBe(true);
  const resume = delay("status");
  act(() => {
    announce();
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
      announce();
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

it("NAV-INT-09 reconnects without renewals and stops by task ID before connecting visualization", async () => {
  vi.useFakeTimers();
  responses.set("status", Promise.resolve(running));
  const { result } = renderHook(() => useNavigationControl("S", "R", "", false));
  const ping = setInterval(() => stream.dispatchEvent(new MessageEvent("ping")), 5000);
  await act(async () => vi.advanceTimersByTimeAsync(30000).then(() => {}));
  expect(result.current.enabled).toBe(false);
  expect(result.current.control.canStop).toBe(true);
  expect(requests.map((r) => r.action)).toEqual(["status"]);
  const finish = delay("stop");
  act(() => {
    void result.current.control.stop();
  });
  await act(async () => vi.advanceTimersByTimeAsync(10000).then(() => {}));
  expect(result.current.control.canStop).toBe(false);
  clearInterval(ping);
  expect(requests.map((r) => r.action)).toEqual(["status", "stop"]);
  expect(requests.at(-1)?.body.taskId).toBe("T");
  expect(requests.at(-1)?.body).not.toHaveProperty("leaseToken");
  await act(async () => finish({ ...running, state: "Stopped", revision: 2 }));
  expect(result.current.status?.state).toBe("Stopped");
});

it("NAV-INT-13 detaching a submitting page leaves the accepted task on the backend", async () => {
  const model = await open();
  const finish = delay("tasks");
  act(() => {
    model.current.map.onFocus(a.id);
    void model.current.control.start();
  });
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  cleanup();
  await act(async () => finish(running));
  expect(requests.some((r) => ["stop", "revoke", "heartbeat"].includes(r.action))).toBe(false);
  responses.set("status", Promise.resolve({ ...running, observer: true }));
  const { result } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  await act(async () => result.current.control.toggle());
  expect(result.current.status?.taskId).toBe("T");
  expect(result.current.control.canStop).toBe(false);
  expect(result.current.startReason).toContain("Read only");
});

it("keeps a failed stop visible after Off despite newer running feedback", async () => {
  const model = await open();
  responses.set("alerts", Promise.resolve([]));
  render(<NavigationAlerts />);
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  let fail!: () => void;
  responses.set(
    "stop",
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

it("NAV-INT-33 shows the strict departure distance during verification", async () => {
  const model = await open();
  act(() => {
    stream.dispatchEvent(
      new MessageEvent("navigation.status", { data: JSON.stringify({ ...running, phase: "Verify departure" }) }),
    );
  });
  render(<NavigationControlPanel model={model.current} />);
  expect(screen.getByTestId("navigation-status").textContent).toContain("Checking distance from charger (> 1.0 m)");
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

it("TC-E2E-NAV-018 starts the current live draft without a checkbox and validates its page", async () => {
  pose("floor-1");
  responses.set("points", Promise.resolve({ ...live, canControl: true }));
  responses.set("status", Promise.resolve({ ...readonlyStatus, live: true }));
  responses.set("tasks", Promise.resolve({ ...accepted, live: true }));
  const model = await open();
  const control = model.current.control;
  act(() => control.selectOnMap(a.id));
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
  await act(control.start);
  expect(requests.find((r) => r.action === "tasks")?.body).toMatchObject({
    retryCount: 3,
    visualizationPageInstanceId: "visual",
    pointIds: [a.id],
  });
  expect(requests.find((r) => r.action === "tasks")?.body).not.toHaveProperty("confirmLiveMotion");
  expect(control.canStop).toBe(true);
  await act(async () => pose("new"));
  expect(requests.some((r) => ["stop", "revoke"].includes(r.action))).toBe(false);
});

it("NAV-INT-39 drops stale snapshots after restart and accepts new low-revision alerts", async () => {
  const model = await open();
  const old = { ...running, state: "Unconfirmed", revision: 23 };
  const finishAlerts = delay("alerts");
  render(<NavigationAlerts />);
  const finishStatus = delay("status");
  act(() => {
    stream.dispatchEvent(new MessageEvent("navigation.status", { data: JSON.stringify(old) }));
    stream.dispatchEvent(new Event("error"));
    announce();
  });
  expect(model.current.status?.state).toBe("Unconfirmed");
  expect(screen.getByTestId("navigation-alert")).toBeVisible();

  responses.set("status", Promise.resolve(idle));
  responses.set("alerts", Promise.resolve([]));
  await act(async () => {
    announce("new");
  });
  await act(async () => {
    finishStatus(old);
    finishAlerts([old]);
  });
  expect(model.current.status?.state).toBe("Idle");
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
  act(() => {
    stream.dispatchEvent(new MessageEvent("navigation.status", { data: JSON.stringify({ ...old, revision: 1 }) }));
  });
  expect(model.current.status?.revision).toBe(1);
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  expect(requests.every((r) => ["alerts", "status", "points"].includes(r.action))).toBe(true);
});

it("NAV-INT-40 ignores a device check from the previous backend even if the visual session is unchanged", async () => {
  const model = await open();
  const finish = delay("status");
  const check = model.current.control.checkDevice();
  responses.set("status", Promise.resolve(idle));
  await act(async () => announce("new"));
  await act(async () => {
    finish({ ...running, state: "Unconfirmed", revision: 42 });
    await check;
  });
  expect(model.current.status?.state).toBe("Idle");
  expect(model.current.status?.revision).toBe(0);
});

it("NAV-INT-40 rejects late stop feedback after leaving the page and restarting", async () => {
  responses.set("alerts", Promise.resolve([]));
  responses.set("status", Promise.resolve(running));
  render(<NavigationAlerts />);
  const { result, unmount } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  await act(async () => result.current.control.toggle());
  const finish = delay("stop");
  act(() => {
    void result.current.control.stop();
  });
  unmount();
  await act(async () => announce("new"));
  await act(async () => finish({ ...running, state: "Unconfirmed", revision: 8 }));
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("NAV-INT-40 never verifies an old task using a delayed retry lookup after restart", async () => {
  const model = await open();
  responses.set("alerts", Promise.resolve([]));
  render(<NavigationAlerts />);
  act(() => model.current.map.onFocus(a.id));
  await act(() => model.current.control.start());
  responses.set("stop", Promise.reject(new Error("offline")));
  responses.set("status", Promise.resolve(running));
  await act(() => model.current.control.stop());
  const finish = delay("status");
  fireEvent.click(screen.getByTestId("navigation-retry"));
  responses.set("status", Promise.resolve(idle));
  await act(async () => announce("new"));
  await act(async () => finish({ ...running, state: "Unconfirmed", revision: 3 }));
  expect(requests.filter((r) => r.action === "verify")).toEqual([]);
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("NAV-INT-41 never clears a lost revoke on an idle snapshot without a task ID", async () => {
  const model = await open();
  responses.set("alerts", Promise.resolve([]));
  render(<NavigationAlerts />);
  const finishCreate = delay("tasks");
  act(() => {
    model.current.map.onFocus(a.id);
    void model.current.control.start();
  });
  responses.set("revoke", Promise.reject(new Error("offline")));
  await act(() => model.current.control.stop());
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  await act(async () => {
    stream.dispatchEvent(new Event("error"));
    announce();
  });
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  const { requestId } = requests.find((r) => r.action === "tasks")!.body;
  const terminal = { ...running, state: "Stopped", revision: 4 };
  const deliver = (data: object) => {
    stream.dispatchEvent(new MessageEvent("navigation.status", { data: JSON.stringify(data) }));
  };
  act(() => deliver({ ...terminal, taskId: "unrelated", taskRequestId: "other" }));
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  responses.set("status", Promise.resolve({ ...running, state: "Unconfirmed", taskRequestId: "other" }));
  await act(async () => {
    fireEvent.click(screen.getByTestId("navigation-retry"));
  });
  expect(requests.some((r) => r.action === "verify")).toBe(false);
  await act(async () => finishCreate(running));
  act(() => deliver({ ...terminal, taskRequestId: requestId }));
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
  expect(requests.filter((r) => r.action === "revoke")).toHaveLength(1);
});

it("NAV-INT-41 discards an old alert list overtaken by a second connection to the same process", async () => {
  const finishOld = delay("alerts");
  render(<NavigationAlerts />);
  responses.set("alerts", Promise.resolve([]));
  await act(async () => {
    stream.dispatchEvent(new Event("error"));
    announce();
  });
  await act(async () => finishOld([{ ...running, state: "Unconfirmed", revision: 10 }]));
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("NAV-INT-42 reconciles a missed stop alert and its matching terminal state from page reads", async () => {
  responses.set("alerts", Promise.resolve([]));
  responses.set("status", Promise.resolve({ ...running, state: "Unconfirmed", revision: 7 }));
  render(<NavigationAlerts />);
  const { result: model } = renderHook(() => useNavigationControl("S", "R", "visual", true));
  await act(async () => model.current.control.toggle());
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  responses.set("status", Promise.resolve({ ...running, state: "Stopped", taskId: "other", revision: 8 }));
  await act(model.current.control.refresh);
  expect(screen.getByTestId("navigation-alert")).toBeVisible();
  responses.set("status", Promise.resolve({ ...running, state: "Stopped", revision: 9 }));
  await act(model.current.control.refresh);
  expect(screen.queryByTestId("navigation-alert")).toBeNull();
});

it("NAV-INT-43 toggles only the map points and keeps the selection and active task", async () => {
  const model = await open();
  act(() => model.current.control.edit({ focusedId: a.id, checkedIds: [b.id] }));
  await act(model.current.control.start);
  expect(model.current.showMapPoints).toBe(true);
  expect(model.current.map.points).toEqual([a, b]);
  const before = requests.slice();
  act(() => model.current.setShowMapPoints(false));
  expect(model.current.map.points).toEqual([]);
  expect(model.current.points).toEqual([a, b]);
  expect(model.current.checkedIds).toEqual([b.id]);
  expect(model.current.focusedId).toBe(a.id);
  expect(model.current.status?.taskId).toBe(running.taskId);
  expect(model.current.control.canStop).toBe(true);
  expect(model.current.startReason).toBe("");
  act(() => model.current.setShowMapPoints(true));
  expect(model.current.map.points).toEqual([a, b]);
  expect(requests).toEqual(before);
});

it("NAV-INT-44 keeps the current task and hidden points through late submissions and refreshes", async () => {
  const model = await open();
  const { control } = model.current;
  const submit = delay("tasks");
  act(() => {
    control.edit({ focusedId: a.id });
    void control.start();
    model.current.setShowMapPoints(false);
  });
  expect(model.current.submitting).toBe(true);
  await act(async () => submit(running));
  expect(model.current.status?.taskId).toBe(running.taskId);
  const refresh = delay("points");
  responses.set("status", Promise.resolve(running));
  act(() => {
    void control.refresh();
    latestDataStore.clear();
    latestDataStore.set("nav_global_map", {});
  });
  const updated = { ...b, x: 123 };
  await act(async () => refresh({ ...snapshot, points: [a, updated], pointsVersion: "2" }));
  expect(model.current.map.points).toEqual([]);
  expect(model.current.points).toEqual([a, updated]);
  expect(model.current.control.canStop).toBe(true);
  act(() => model.current.setShowMapPoints(true));
  expect(model.current.map.points).toEqual([a, updated]);
  expect(model.current.map.targetId).toBe(a.id);
  expect(requests.map(({ action }) => action)).toEqual(["status", "points", "status", "tasks", "points", "status"]);
});

it("combines select all, clear and invert independently of point visibility and focus", async () => {
  function Panel() {
    return <NavigationControlPanel model={useNavigationControl("S", "R", "visual", true)} />;
  }
  render(<Panel />);
  await act(async () => {
    fireEvent.click(screen.getByTestId("navigation-toggle"));
  });
  const all = screen.getByRole("checkbox", { name: "Select all" }) as HTMLInputElement;
  const visibility = screen.getByRole("switch", { name: "Show points on map" });
  const first = screen.getByLabelText("Select A") as HTMLInputElement;
  const second = screen.getByLabelText("Select B") as HTMLInputElement;
  expect(all.checked).toBe(false);
  expect(all.indeterminate).toBe(false);
  fireEvent.click(screen.getByText("A"));
  fireEvent.click(first);
  expect(all.indeterminate).toBe(true);
  fireEvent.click(all, { shiftKey: true });
  expect(first.checked).toBe(false);
  expect(second.checked).toBe(true);
  expect(all.indeterminate).toBe(true);
  fireEvent.click(visibility);
  fireEvent.click(all);
  expect(all.checked).toBe(true);
  expect(all.indeterminate).toBe(false);
  expect(screen.getByText("2 / 2 checked")).toBeTruthy();
  fireEvent.click(all);
  expect(screen.getByText("0 / 2 checked")).toBeTruthy();
  expect(visibility.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText("A").closest("button")?.getAttribute("aria-pressed")).toBe("true");
  expect(requests.some((r) => r.action === "tasks")).toBe(false);
});

it("disables bulk selection while there are no valid points", async () => {
  responses.set("points", Promise.resolve({ ...snapshot, points: [] }));
  function Panel() {
    return <NavigationControlPanel model={useNavigationControl("S", "R", "visual", true)} />;
  }
  render(<Panel />);
  await act(async () => {
    fireEvent.click(screen.getByTestId("navigation-toggle"));
  });
  expect(screen.getByRole("checkbox", { name: "Select all" }).hasAttribute("disabled")).toBe(true);
});
