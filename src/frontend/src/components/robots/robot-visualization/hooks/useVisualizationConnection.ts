import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../../../api/client.js";
import { getRobot } from "../../../../api/robotApi.js";
import {
  closeVisualizationPage,
  createVisualizationSession,
  heartbeatVisualizationSession,
  type TunnelState,
  type VisualizationSessionResponse,
} from "../../../../api/robotVisualizationApi.js";
import type { RobotWithBasicInfoResponse } from "../../../../types/robot.js";
import { connectionManager } from "../state/connectionManager";
import { latestDataStore } from "../state/latestDataStore";
import { statsStore } from "../state/statsStore";

interface Attempt {
  id: string;
  controller: AbortController;
  session?: VisualizationSessionResponse;
}

interface PageLease {
  stopped: boolean;
  preparing: boolean;
  autoStarted: boolean;
  attempt?: Attempt;
  closing?: Promise<void>;
}

interface ConnectionState {
  session: VisualizationSessionResponse | null;
  tunnelState: TunnelState | "NOT_REQUIRED";
  preparing: boolean;
  prepareError: string | null;
}

const initialState: ConnectionState = {
  session: null, tunnelState: "NOT_REQUIRED", preparing: true, prepareError: null,
};
const sessionUnavailable = "Visualization session is unavailable or expired. Connect to reconnect.";

export function createPageInstanceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function useVisualizationConnection(
  solutionId: string,
  robotId: string,
  robot: RobotWithBasicInfoResponse | null,
  invalidated: boolean,
) {
  const [state, setState] = useState(initialState);
  const [pageEpoch, setPageEpoch] = useState(0);
  const active = useRef<PageLease | null>(null);

  const closeAttempt = useCallback((page: PageLease, beacon = false) => {
    const attempt = page.attempt;
    page.attempt = undefined;
    attempt?.controller.abort();
    if (!attempt) return;
    page.closing = closeVisualizationPage(solutionId, robotId, attempt.id, beacon).catch(() => {
      // The server lease handles an undelivered close.
    });
  }, [solutionId, robotId]);

  useEffect(() => {
    if (invalidated) return;
    const page: PageLease = { stopped: false, preparing: false, autoStarted: false };
    active.current = page;
    setState(initialState);
    connectionManager.disconnect();
    latestDataStore.clear();
    statsStore.reset();

    const stop = (beacon: boolean) => {
      if (page.stopped) return;
      page.stopped = true;
      connectionManager.disconnect();
      latestDataStore.clear();
      statsStore.reset();
      closeAttempt(page, beacon);
    };
    const onHide = () => stop(true);
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted && page.stopped) setPageEpoch((epoch) => epoch + 1);
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      stop(false);
      if (active.current === page) active.current = null;
    };
  }, [closeAttempt, invalidated, pageEpoch]);

  const verify = useCallback(async (page: PageLease, attempt: Attempt) => {
    if (page.stopped || page.attempt !== attempt || !attempt.session) throw new Error(sessionUnavailable);
    const { session } = attempt;
    const signal = AbortSignal.timeout(5_000);
    const retire = (message: string, tunnelState: TunnelState | "NOT_REQUIRED") => {
      if (!page.stopped && page.attempt === attempt) {
        connectionManager.disconnect();
        latestDataStore.clear();
        closeAttempt(page);
        setState({ session: null, tunnelState, preparing: false, prepareError: message });
      }
      return new Error(message);
    };

    try {
      if (session.sessionId) {
        const heartbeat = await heartbeatVisualizationSession(solutionId, robotId, session.sessionId, attempt.id, signal);
        if (heartbeat.state !== "READY") {
          throw retire(heartbeat.error ?? sessionUnavailable, heartbeat.state);
        }
      } else {
        const current = await getRobot(solutionId, robotId, signal);
        if (current.address !== session.robot.address || current.port !== session.robot.sshPort) {
          throw retire("Robot address or port changed. Reopen visualization from the robot list.", "NOT_REQUIRED");
        }
      }
      if (page.stopped || page.attempt !== attempt) throw new Error(sessionUnavailable);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        throw retire(session.sessionId ? sessionUnavailable : "Robot is no longer available.", session.sessionId ? "CLOSED" : "NOT_REQUIRED");
      }
      throw error;
    }
  }, [solutionId, robotId, closeAttempt]);

  const connect = useCallback((page: PageLease, attempt: Attempt) => {
    latestDataStore.clear();
    connectionManager.connect(attempt.session!.webSocketUrl, false, () => verify(page, attempt));
  }, [verify]);

  const establish = useCallback(async (page: PageLease, currentRobot: RobotWithBasicInfoResponse) => {
    if (page.stopped || page.preparing) return;
    page.preparing = true;
    const initialTunnel = currentRobot.port === 22 ? "NOT_REQUIRED" : "STARTING";
    setState({ ...initialState, tunnelState: initialTunnel });
    await page.closing;
    if (page.stopped) return;

    const attempt: Attempt = { id: createPageInstanceId(), controller: new AbortController() };
    page.attempt = attempt;
    const timeout = setTimeout(() => attempt.controller.abort(), 15_000);
    try {
      const session = await createVisualizationSession(solutionId, robotId, attempt.id, attempt.controller.signal);
      if (page.stopped || page.attempt !== attempt) return;
      attempt.session = session;
      if (session.robot.id !== robotId || session.robot.address !== currentRobot.address || session.robot.sshPort !== currentRobot.port) {
        throw new Error("Robot address or port changed. Reopen visualization from the robot list.");
      }
      setState({ session, preparing: false, prepareError: null, tunnelState: session.tunnel?.state ?? "NOT_REQUIRED" });
      connect(page, attempt);
    } catch (error) {
      if (page.stopped || page.attempt !== attempt) return;
      closeAttempt(page);
      setState({
        session: null, preparing: false,
        tunnelState: currentRobot.port === 22 ? "NOT_REQUIRED" : "FAILED",
        prepareError: attempt.controller.signal.aborted && error instanceof Error && error.name === "AbortError"
          ? "Preparing the robot connection timed out."
          : error instanceof Error ? error.message : "Failed to prepare the robot connection.",
      });
    } finally {
      clearTimeout(timeout);
      page.preparing = false;
    }
  }, [solutionId, robotId, closeAttempt, connect]);

  useEffect(() => {
    const page = active.current;
    if (!page || !robot || page.autoStarted || invalidated) return;
    page.autoStarted = true;
    void establish(page, robot);
  }, [robot, invalidated, establish, pageEpoch]);

  useEffect(() => {
    const page = active.current;
    const attempt = page?.attempt;
    const tunnel = state.session?.tunnel;
    if (!page || !attempt || !tunnel) return;
    let checking = false;
    const check = async () => {
      if (page.stopped || checking || page.attempt !== attempt) return;
      checking = true;
      try {
        await verify(page, attempt);
      } catch {
        // Explicit invalidations are handled by verify; transient failures are retried.
      } finally {
        checking = false;
      }
    };
    const onVisibility = () => { if (!document.hidden) void check(); };
    const timer = setInterval(() => void check(), tunnel.heartbeatIntervalMs);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [state.session, verify]);

  const onDisconnect = () => {
    connectionManager.disconnect();
    latestDataStore.clear();
  };
  const onConnect = () => {
    const page = active.current;
    if (!page || page.stopped || page.preparing || !robot) return;
    if (page.attempt?.session) connect(page, page.attempt);
    else void establish(page, robot);
  };

  return { ...state, onConnect, onDisconnect, attemptId: active.current?.attempt?.id };
}
