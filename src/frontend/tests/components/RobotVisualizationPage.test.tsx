import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/api/client";
import type { getRobot } from "../../src/api/robotApi";
import type {
  closeVisualizationPage,
  createVisualizationSession,
  heartbeatVisualizationSession,
  VisualizationSessionResponse,
} from "../../src/api/robotVisualizationApi";
import type { ConnectionManager, ConnectionStatus } from "../../src/components/robots/robot-visualization/state/connectionManager";
import type { RobotWithBasicInfoResponse } from "../../src/types/robot";

const mocks = vi.hoisted(() => ({
  create: vi.fn<typeof createVisualizationSession>(),
  heartbeat: vi.fn<typeof heartbeatVisualizationSession>(),
  close: vi.fn<typeof closeVisualizationPage>(),
  getRobot: vi.fn<typeof getRobot>(),
  connect: vi.fn<ConnectionManager["connect"]>(),
  disconnect: vi.fn(),
  setDesiredTopics: vi.fn(),
  latestClear: vi.fn(),
  statsReset: vi.fn(),
  status: { state: "idle" } as ConnectionStatus,
  robotState: {
    robot: null as RobotWithBasicInfoResponse | null,
    loading: false,
    error: null as string | null,
    invalidated: false,
  },
  configs: {} as Record<string, unknown>,
}));

vi.mock("../../src/components/robots/robot-visualization/hooks/useConnectionStatus", () => ({
  useConnectionStatus: () => mocks.status,
}));
vi.mock("../../src/components/robots/robot-visualization/hooks/useLayerConfigs", () => ({
  useLayerConfigs: () => ({
    configs: mocks.configs,
    setVisible: vi.fn(),
    update: vi.fn(),
    move: vi.fn(),
  }),
}));
vi.mock("../../src/components/robots/robot-visualization/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));
vi.mock("../../src/components/robots/robot-visualization/state/connectionManager", () => ({
  connectionManager: {
    connect: mocks.connect,
    disconnect: mocks.disconnect,
    setDesiredTopics: mocks.setDesiredTopics,
    onStatus: () => () => {},
    getStatus: () => mocks.status,
  },
}));
vi.mock("../../src/components/robots/robot-visualization/state/latestDataStore", () => ({
  latestDataStore: { clear: mocks.latestClear, subscribe: () => () => {}, getStatus: () => "waiting" },
}));
vi.mock("../../src/api/sseClient.js", () => ({ subscribeNavigation: () => () => {}, getBackendGeneration: () => 0 }));
vi.mock("../../src/components/robots/robot-visualization/state/statsStore", () => ({
  statsStore: { reset: mocks.statsReset },
}));
vi.mock("../../src/hooks/useRobotVisualizationRobot.js", () => ({
  useRobotVisualizationRobot: () => mocks.robotState,
}));
vi.mock("../../src/hooks/useActiveSolution.js", () => ({
  useActiveSolution: () => ({ activeMeta: { name: "Site Alpha" } }),
}));
vi.mock("../../src/api/robotApi.js", () => ({ getRobot: mocks.getRobot }));
vi.mock("../../src/api/robotVisualizationApi.js", () => ({
  createVisualizationSession: mocks.create,
  heartbeatVisualizationSession: mocks.heartbeat,
  closeVisualizationPage: mocks.close,
}));
vi.mock("../../src/components/robots/robot-visualization/components/MainView", () => ({
  MainView: () => <div data-testid="mock-main-view" />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/LayerPanel", () => ({
  LayerPanel: () => <div data-testid="mock-layer-panel" />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/ImagePanel", () => ({
  ImagePanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/StageHeader", () => ({
  StageHeader: () => <div>Live operations</div>,
}));
vi.mock("../../src/components/robots/robot-visualization/components/RobotStatePanel", () => ({
  RobotStatePanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/PathPropertiesPanel", () => ({
  PathPropertiesPanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/SensorStatusPanel", () => ({
  SensorStatusPanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/ShadowPanel", () => ({
  ShadowPanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/StatsPanel", () => ({
  StatsPanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/MarkerPanel", () => ({
  MarkerPanel: () => <div />,
}));
vi.mock("../../src/components/robots/robot-visualization/components/Sheet", () => ({
  Sheet: ({ children }: { children: unknown }) => <div>{children as never}</div>,
}));
import RobotVisualizationPage from "../../src/components/robots/robot-visualization/RobotVisualizationPage";

function makeRobot(port = 10053, thingsId: string | null = "M000000000002"): RobotWithBasicInfoResponse {
  return {
    id: "robot-1",
    address: "192.168.1.102",
    addressType: "ip",
    alias: "AGV-02",
    port,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    basicInfo: thingsId === null ? null : {
      model: "M1",
      robotSn: "SN-1",
      thingsId,
      vendorId: "V1",
      productId: "P1",
      mainBoardSn: "BOARD-1",
      mainBoardId: "B1",
      mainSomSn: "SOM-1",
    },
    softwareInfo: null,
    basicInfoFetchedAt: null,
  };
}

const heartbeatIntervalMs = 10_000;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function tunnelResponse(localPort = 10081, sessionId = "session-1"): VisualizationSessionResponse {
  return {
    sessionId,
    transport: "SSH_TUNNEL",
    robot: {
      id: "robot-1",
      alias: "AGV-02",
      address: "192.168.1.102",
      sshPort: 10053,
      thingsId: "M000000000002",
      webSocketPort: 10081,
    },
    webSocketUrl: `ws://127.0.0.1:${localPort}`,
    tunnel: {
      state: "READY",
      localHost: "127.0.0.1",
      localPort,
      remoteHost: "127.0.0.1",
      remotePort: 10081,
      heartbeatIntervalMs,
      leaseTimeoutMs: 90_000,
    },
  };
}

function directResponse(): VisualizationSessionResponse {
  return {
    sessionId: null,
    transport: "DIRECT",
    robot: {
      id: "robot-1",
      alias: "AGV-02",
      address: "192.168.1.102",
      sshPort: 22,
      thingsId: null,
      webSocketPort: 10081,
    },
    webSocketUrl: "ws://192.168.1.102:10081",
    tunnel: null,
  };
}

function renderPage(onBack = vi.fn()) {
  return render(
    <RobotVisualizationPage
      solutionId="sol-1"
      robotId="robot-1"
      theme="white"
      onBack={onBack}
    />
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.status = { state: "idle" };
  mocks.robotState = {
    robot: makeRobot(),
    loading: false,
    error: null,
    invalidated: false,
  };
  mocks.configs = {};
  mocks.create.mockReset().mockResolvedValue(tunnelResponse());
  mocks.getRobot.mockResolvedValue(makeRobot(22, null));
  mocks.connect.mockImplementation((_url, _force, verify) => {
    if (verify) void verify().then(verify).catch(() => {});
  });
  mocks.heartbeat.mockReset().mockResolvedValue({
    state: "READY",
    leaseExpiresAt: new Date().toISOString(),
    error: null,
  });
  mocks.close.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RobotVisualizationPage", () => {
  it("renders the current robot title and auto-connects direct robots exactly once", async () => {
    mocks.robotState = { ...mocks.robotState, robot: makeRobot(22, null) };
    mocks.create.mockResolvedValue(directResponse());
    renderPage();
    await waitFor(() => expect(mocks.getRobot).toHaveBeenCalledTimes(2));
    expect(mocks.getRobot).toHaveBeenLastCalledWith("sol-1", "robot-1", expect.any(AbortSignal));
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.connect).toHaveBeenCalledWith("ws://192.168.1.102:10081", false, expect.any(Function));
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(
      "sol-1",
      "robot-1",
      expect.stringMatching(uuidV4),
      expect.any(AbortSignal)
    );
    const title = screen.getByTestId("robot-visualization-title");
    expect(title).toHaveTextContent("robot_visualization");
    expect(title).toHaveTextContent("AGV-02");
    expect(title).toHaveTextContent("192.168.1.102");
    expect(title).toHaveTextContent("SSH: 22");
    expect(title).toHaveTextContent("WS: 10081");
    expect(title).not.toHaveTextContent("ThingId");
    expect(screen.getByLabelText("Robot IP Address")).toHaveValue("192.168.1.102");
    expect(screen.getByLabelText("Robot IP Address")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("WebSocket Port")).toHaveValue("10081");
    expect(screen.queryByText(/Saved Robots/i)).not.toBeInTheDocument();
    expect(mocks.heartbeat).not.toHaveBeenCalled();
  });

  it("waits for SSH tunnel READY, then connects to the returned local URL and heartbeats", async () => {
    const pending = deferred<VisualizationSessionResponse>();
    mocks.create.mockReturnValue(pending.promise);
    renderPage();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    const [, , pageInstanceId] = mocks.create.mock.calls[0];
    expect(screen.getByText("Preparing connection...")).toBeInTheDocument();
    expect(mocks.connect).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve(tunnelResponse(49152));
    });
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.connect).toHaveBeenCalledWith("ws://127.0.0.1:49152", false, expect.any(Function));
    expect(mocks.heartbeat).toHaveBeenCalledWith(
      "sol-1", "robot-1", "session-1", pageInstanceId, expect.any(AbortSignal)
    );
    expect(screen.getByText("ws://127.0.0.1:49152")).toBeInTheDocument();
    expect(screen.getByLabelText("Transport")).toHaveValue("SSH tunnel");
    expect(screen.getByTestId("robot-visualization-title")).toHaveTextContent(
      "ThingId: M000000000002"
    );
  });

  it("keeps sending periodic heartbeats after Disconnect and reuses the tunnel on Connect", async () => {
    vi.useFakeTimers();
    const { rerender } = renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.heartbeat).toHaveBeenCalledTimes(2);
    const [, , pageInstanceId] = mocks.create.mock.calls[0];
    mocks.heartbeat.mockClear();
    mocks.disconnect.mockClear();
    mocks.latestClear.mockClear();
    mocks.status = { state: "connected" };
    rerender(
      <RobotVisualizationPage solutionId="sol-1" robotId="robot-1" theme="white" onBack={vi.fn()} />
    );
    const disconnect = screen.getByTestId("robot-visualization-disconnect");
    expect(disconnect).not.toBeDisabled();
    fireEvent.click(disconnect);
    expect(mocks.disconnect).toHaveBeenCalled();
    expect(mocks.latestClear).toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();

    mocks.status = { state: "idle" };
    rerender(
      <RobotVisualizationPage solutionId="sol-1" robotId="robot-1" theme="white" onBack={vi.fn()} />
    );
    expect(screen.getByText(/SSH tunnel remains ready/i)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(heartbeatIntervalMs - 1);
    });
    expect(mocks.heartbeat).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mocks.heartbeat).toHaveBeenCalledTimes(1);
    expect(mocks.heartbeat).toHaveBeenCalledWith(
      "sol-1", "robot-1", "session-1", pageInstanceId, expect.any(AbortSignal)
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(heartbeatIntervalMs);
    });
    expect(mocks.heartbeat).toHaveBeenCalledTimes(2);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.close).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByTestId("robot-visualization-connect"));
    });
    expect(mocks.connect).toHaveBeenCalledTimes(2);
    expect(mocks.connect).toHaveBeenLastCalledWith("ws://127.0.0.1:10081", false, expect.any(Function));
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.heartbeat).toHaveBeenCalledTimes(4);
    expect(mocks.heartbeat).toHaveBeenLastCalledWith(
      "sol-1", "robot-1", "session-1", pageInstanceId, expect.any(AbortSignal)
    );
  });

  it("surfaces SSH preparation failure and reconnects with a fresh session", async () => {
    mocks.create
      .mockRejectedValueOnce(new ApiError("Failed to establish SSH tunnel.", 502))
      .mockResolvedValueOnce(tunnelResponse(49152, "session-2"));
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByText("Failed to establish SSH tunnel.").length).toBeGreaterThan(0)
    );
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(screen.getByText("FAILED")).toBeInTheDocument();
    const [, , pageInstanceId, signal] = mocks.create.mock.calls[0];
    expect(mocks.close).toHaveBeenCalledWith("sol-1", "robot-1", pageInstanceId, false);
    expect(signal?.aborted).toBe(true);
    fireEvent.click(screen.getByTestId("robot-visualization-connect"));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith("ws://127.0.0.1:49152", false, expect.any(Function))
    );
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1][2]).not.toBe(pageInstanceId);
  });

  it("waits for the retired page to close before retrying with a new page ID", async () => {
    const closing = deferred<void>();
    mocks.close.mockReturnValueOnce(closing.promise);
    mocks.create
      .mockResolvedValueOnce(tunnelResponse(10081, "session-old"))
      .mockResolvedValueOnce(tunnelResponse(49152, "session-new"));
    mocks.heartbeat.mockResolvedValueOnce({
      state: "FAILED",
      leaseExpiresAt: null,
      error: "SSH tunnel failed. Connect to prepare a new tunnel.",
    });
    renderPage();
    expect(await screen.findByText(/SSH tunnel failed/i)).toBeInTheDocument();
    const [, , pageInstanceId, signal] = mocks.create.mock.calls[0];
    expect(mocks.close).toHaveBeenCalledWith("sol-1", "robot-1", pageInstanceId, false);
    expect(signal?.aborted).toBe(true);

    const connect = screen.getByTestId("robot-visualization-connect");
    await act(async () => {
      fireEvent.click(connect);
    });
    expect(connect).toBeDisabled();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.connect).toHaveBeenCalledTimes(1);

    await act(async () => {
      closing.resolve();
    });
    expect(mocks.create).toHaveBeenCalledTimes(2);
    const [, , retryPageInstanceId, retrySignal] = mocks.create.mock.calls[1];
    expect(retryPageInstanceId).toMatch(uuidV4);
    expect(retryPageInstanceId).not.toBe(pageInstanceId);
    expect(retrySignal?.aborted).toBe(false);
    expect(mocks.connect).toHaveBeenLastCalledWith("ws://127.0.0.1:49152", false, expect.any(Function));
    expect(mocks.heartbeat).toHaveBeenLastCalledWith(
      "sol-1", "robot-1", "session-new", retryPageInstanceId, expect.any(AbortSignal)
    );
  });

  it("removes legacy saved robots while preserving layer preferences", async () => {
    localStorage.setItem("robot_visualization_profiles_v1", "[]");
    localStorage.setItem("robot_visualization_active_profile_v1", "default");
    localStorage.setItem("robot_visualization_layers_v2", "{}");
    renderPage();
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(localStorage.getItem("robot_visualization_profiles_v1")).toBeNull();
    expect(localStorage.getItem("robot_visualization_active_profile_v1")).toBeNull();
    expect(localStorage.getItem("robot_visualization_layers_v2")).toBe("{}");
  });

  it("closes the ready tunnel once when pagehide is followed by unmount", async () => {
    const view = renderPage();
    await waitFor(() => expect(mocks.heartbeat).toHaveBeenCalledTimes(2));
    const [, , pageInstanceId, signal] = mocks.create.mock.calls[0];
    mocks.disconnect.mockClear();
    mocks.latestClear.mockClear();
    mocks.statsReset.mockClear();
    fireEvent(window, new Event("pagehide"));
    view.unmount();
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledWith("sol-1", "robot-1", pageInstanceId, true);
    expect(signal?.aborted).toBe(true);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.latestClear).toHaveBeenCalledTimes(1);
    expect(mocks.statsReset).toHaveBeenCalledTimes(1);
  });

  it.each([
    { event: "unmount", beacon: false },
    { event: "pagehide", beacon: true },
  ])("aborts and closes a pending create on $event without a session ID", async ({ beacon }) => {
    const pending = deferred<VisualizationSessionResponse>();
    mocks.create.mockReturnValue(pending.promise);
    const view = renderPage();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    const [, , pageInstanceId, signal] = mocks.create.mock.calls[0];
    expect(signal?.aborted).toBe(false);
    if (beacon) fireEvent(window, new Event("pagehide"));
    else view.unmount();
    expect(signal?.aborted).toBe(true);
    expect(mocks.close).toHaveBeenCalledWith("sol-1", "robot-1", pageInstanceId, beacon);

    await act(async () => {
      pending.resolve(tunnelResponse());
    });
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.heartbeat).not.toHaveBeenCalled();
    if (beacon) view.unmount();
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it("does not prepare or connect for an invalid robot context", () => {
    mocks.robotState = {
      robot: null,
      loading: false,
      error: "Robot not found.",
      invalidated: false,
    };
    renderPage();
    expect(screen.getByTestId("robot-visualization-context-error")).toHaveTextContent(
      "Robot not found."
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.connect).not.toHaveBeenCalled();
  });
});
