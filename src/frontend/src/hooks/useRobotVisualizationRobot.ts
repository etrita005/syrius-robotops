import { useEffect, useState } from "react";
import { ApiError } from "../api/client.js";
import {
  buildRobotMemStoreKey,
  fetchRobotInfo,
  subscribeMemStoreKey,
} from "../api/robotApi.js";
import type {
  RobotBasicInfoResponse,
  RobotWithBasicInfoResponse,
} from "../types/robot.js";

interface VisualizationRobotState {
  robot: RobotWithBasicInfoResponse | null;
  loading: boolean;
  error: string | null;
  invalidated: boolean;
}

const loadingState: VisualizationRobotState = { robot: null, loading: true, error: null, invalidated: false };

export function useRobotVisualizationRobot(solutionId: string, robotId: string): VisualizationRobotState {
  const [state, setState] = useState(loadingState);

  useEffect(() => {
    const request = new AbortController();
    let robot: RobotWithBasicInfoResponse | null = null;
    let streamedInfo: RobotBasicInfoResponse | undefined;
    let refreshing = false;
    setState(loadingState);

    const invalidate = (message: string) => {
      request.abort();
      setState({ robot: null, loading: false, error: message, invalidated: true });
    };

    const refresh = async () => {
      if (request.signal.aborted || refreshing) return;
      refreshing = true;
      const priorInfo = streamedInfo;
      try {
        const next = await fetchRobotInfo(solutionId, robotId, request.signal);
        if (request.signal.aborted) return;
        if (robot && (robot.address !== next.address || robot.port !== next.port)) {
          invalidate("Robot address or port changed. Reopen visualization from the robot list.");
          return;
        }
        robot = { ...next, basicInfo: streamedInfo !== priorInfo ? streamedInfo ?? next.basicInfo : next.basicInfo };
        setState({ robot, loading: false, error: null, invalidated: false });
      } catch (cause) {
        if (request.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 404) {
          invalidate("Robot is no longer available.");
        } else if (!robot) {
          setState({ robot: null, loading: false, error: "Failed to load robot.", invalidated: false });
        }
      } finally {
        refreshing = false;
      }
    };

    const unsubscribe = subscribeMemStoreKey(buildRobotMemStoreKey(solutionId, robotId), (event) => {
      if (request.signal.aborted) return;
      if (event.type === "deleted") {
        invalidate("Robot is no longer available. Reopen visualization from the robot list.");
      } else if (event.value) {
        streamedInfo = event.value as RobotBasicInfoResponse;
        if (robot) {
          robot = { ...robot, basicInfo: streamedInfo };
          setState({ robot, loading: false, error: null, invalidated: false });
        }
      }
    }, () => void refresh());

    void refresh();
    const interval = setInterval(() => void refresh(), 30_000);

    return () => {
      request.abort();
      clearInterval(interval);
      unsubscribe();
    };
  }, [solutionId, robotId]);

  return state;
}
