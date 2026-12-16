import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { fetchRobotInfo, subscribeMemStoreKey } from "../../src/api/robotApi";
import type { RobotWithBasicInfoResponse } from "../../src/types/robot";

const mocks = vi.hoisted(() => ({
  fetchRobotInfo: vi.fn<typeof fetchRobotInfo>(),
  subscribeMemStoreKey: vi.fn<typeof subscribeMemStoreKey>(),
  unsubscribe: vi.fn(),
}));

vi.mock("../../src/api/robotApi.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/api/robotApi")>();
  return {
    ...actual,
    fetchRobotInfo: mocks.fetchRobotInfo,
    subscribeMemStoreKey: mocks.subscribeMemStoreKey,
  };
});

import { buildRobotMemStoreKey } from "../../src/api/robotApi";
import { useRobotVisualizationRobot } from "../../src/hooks/useRobotVisualizationRobot";

function Probe({ solutionId = "sol-1", robotId = "robot-1" }: { solutionId?: string; robotId?: string }) {
  const state = useRobotVisualizationRobot(solutionId, robotId);
  return (
    <div>
      <span data-testid="loading">{String(state.loading)}</span>
      <span data-testid="alias">{state.robot?.alias ?? "none"}</span>
      <span data-testid="things">{state.robot?.basicInfo?.thingsId ?? "none"}</span>
      <span data-testid="error">{state.error ?? "none"}</span>
      <span data-testid="invalidated">{String(state.invalidated)}</span>
    </div>
  );
}

const robot = {
  id: "robot-1",
  address: "192.168.1.102",
  addressType: "ip",
  alias: "AGV-02",
  port: 10053,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  basicInfo: {
    model: "M1",
    robotSn: "SN-1",
    thingsId: "M000000000002",
    vendorId: "V1",
    productId: "P1",
    mainBoardSn: "BOARD-1",
    mainBoardId: "B1",
    mainSomSn: "SOM-1",
  },
  softwareInfo: null,
  basicInfoFetchedAt: null,
} satisfies RobotWithBasicInfoResponse;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchRobotInfo.mockReset();
  mocks.subscribeMemStoreKey.mockReturnValue(mocks.unsubscribe);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useRobotVisualizationRobot", () => {
  it("subscribes to the selected robot's basic-info key before fetching", async () => {
    mocks.fetchRobotInfo.mockResolvedValue(robot);
    const view = render(<Probe />);
    await waitFor(() => expect(screen.getByTestId("alias")).toHaveTextContent("AGV-02"));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(mocks.fetchRobotInfo).toHaveBeenCalledWith("sol-1", "robot-1", expect.any(AbortSignal));
    expect(mocks.subscribeMemStoreKey).toHaveBeenCalledTimes(1);
    expect(mocks.subscribeMemStoreKey).toHaveBeenCalledWith(
      buildRobotMemStoreKey("sol-1", "robot-1"),
      expect.any(Function),
      expect.any(Function)
    );
    expect(mocks.subscribeMemStoreKey.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.fetchRobotInfo.mock.invocationCallOrder[0]
    );
    const [key, onData] = mocks.subscribeMemStoreKey.mock.calls[0];
    const [, , signal] = mocks.fetchRobotInfo.mock.calls[0];

    act(() => {
      onData({
        key,
        type: "current",
        value: { ...robot.basicInfo, thingsId: "M000000000099" },
      });
    });
    expect(screen.getByTestId("things")).toHaveTextContent("M000000000099");

    act(() => {
      onData({ key, type: "deleted", value: null });
    });
    expect(screen.getByTestId("invalidated")).toHaveTextContent("true");
    expect(screen.getByTestId("error")).toHaveTextContent("Robot is no longer available.");
    expect(signal?.aborted).toBe(true);
    view.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("exposes a fetch failure and refreshes when SSE reopens", async () => {
    mocks.fetchRobotInfo.mockRejectedValueOnce(new Error("Network error")).mockResolvedValueOnce(robot);
    render(<Probe />);
    expect(await screen.findByText("Failed to load robot.")).toBeInTheDocument();
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
    expect(screen.getByTestId("invalidated")).toHaveTextContent("false");
    const [, , onOpen] = mocks.subscribeMemStoreKey.mock.calls[0];
    const [, , signal] = mocks.fetchRobotInfo.mock.calls[0];

    await act(async () => {
      onOpen?.();
    });
    expect(mocks.subscribeMemStoreKey).toHaveBeenCalledTimes(1);
    expect(mocks.fetchRobotInfo).toHaveBeenCalledTimes(2);
    expect(mocks.fetchRobotInfo).toHaveBeenLastCalledWith("sol-1", "robot-1", signal);
    expect(screen.getByTestId("alias")).toHaveTextContent("AGV-02");
    expect(screen.getByTestId("error")).toHaveTextContent("none");
  });

  it("invalidates on the 30-second poll when SSE misses an address change", async () => {
    vi.useFakeTimers();
    mocks.fetchRobotInfo
      .mockResolvedValueOnce(robot)
      .mockResolvedValueOnce({ ...robot, address: "192.168.1.103" });
    await act(async () => {
      render(<Probe />);
    });
    expect(screen.getByTestId("alias")).toHaveTextContent("AGV-02");
    const [, , signal] = mocks.fetchRobotInfo.mock.calls[0];

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_999);
    });
    expect(mocks.fetchRobotInfo).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("invalidated")).toHaveTextContent("false");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(mocks.fetchRobotInfo).toHaveBeenCalledTimes(2);
    expect(mocks.fetchRobotInfo).toHaveBeenLastCalledWith("sol-1", "robot-1", signal);
    expect(screen.getByTestId("alias")).toHaveTextContent("none");
    expect(screen.getByTestId("invalidated")).toHaveTextContent("true");
    expect(screen.getByTestId("error")).toHaveTextContent("Robot address or port changed.");
    expect(signal?.aborted).toBe(true);
  });
});
