import { useEffect, useState } from "react";
import { ConnectionManager } from "../robot-visualization/state/connectionManager";
import { StatsStore } from "../robot-visualization/state/statsStore";
import { LatestDataStore } from "../robot-visualization/state/latestDataStore";
import { createPageInstanceId } from "../robot-visualization/hooks/useVisualizationConnection";
import { ApiError } from "../../../api/client";
import { subscribeSseEvents } from "../../../api/sseClient";
import { layers, Scene, subscriptions } from "./scene";

export type Action = "prepare" | "start" | "stop" | "restore" | "download" | "preview";
type Op = {
  id: string;
  action: Action;
  step: string;
  started: number;
  finished?: number;
  total?: number;
  bytes?: number;
  error?: string;
};
export interface Status {
  phase: "Idle" | "Ready" | "Mapping" | "Results" | "Review";
  solutionId: string;
  robotId: string;
  revision: number;
  endpoint: { address: string; port: number };
  modeId?: string;
  runId?: string;
  round: number;
  started?: number;
  stopped?: number;
  error?: string;
  history: boolean;
  ssh: boolean;
  mock: boolean;
  operation?: Op;
  allowedActions: Action[];
  recovered?: boolean;
  waitingForReceipt?: boolean;
  restoring?: boolean;
  observedState: number | null;
  observingExternal?: boolean;
  observedAt?: number;
  services: { vrs?: string; original?: string; perceptionPid?: number };
  artifacts: Record<"png" | "zip", { state: string; bytes?: number; modified?: string }>;
}
type Session = {
  sessionId: string | null;
  transport: string;
  webSocketUrl: string;
  tunnel?: { heartbeatIntervalMs: number };
  robot: { alias: string; address: string; sshPort: number; thingsId?: string };
};
export const uid = createPageInstanceId;
export async function request<T>(url: string, body?: object, keepalive = false): Promise<T> {
  const r = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          keepalive,
        }
      : { cache: "no-store" },
  );
  if (!r.ok)
    throw new ApiError(
      (await r.json().catch(() => ({}))).message || "Could not connect to Studio.",
      r.status,
    );
  return r.status === 204 ? (undefined as T) : await r.json();
}

export function useMonitor(
  base: string,
  scene: Scene,
  filtered: boolean,
  checkTarget: (address: string, port: number) => boolean,
  runId?: string,
) {
  const [session, setSession] = useState<Session>();
  const [ws, setWs] = useState("Connecting");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const page = { pageInstanceId: uid() };
    const store = new LatestDataStore();
    const manager = new ConnectionManager({ store, stats: new StatsStore(), autoReconnect: false });
    let closed = false,
      heartbeat: number | undefined,
      retry: number | undefined;
    const definitions = subscriptions(filtered);
    manager.setDesiredTopics(definitions);
    const off = store.subscribe((topic, sample) => {
      const i = definitions.findIndex((d) => d.wsTopic === topic);
      if (i >= 0 && sample.status === "valid") void scene.accept(layers[i], sample.value, performance.now());
    });
    function close() {
      if (closed) return;
      closed = true;
      window.clearInterval(heartbeat);
      off();
      manager.dispose();
      scene.reset(false);
      void request(base + "/session/close-page", page, true).catch(() => {});
    }
    function failed() {
      if (closed) return;
      close();
      setWs("Disconnected");
      retry = window.setTimeout(() => setAttempt((n) => n + 1), 5000);
    }
    manager.onStatus((s) => {
      if (closed) return;
      if (s.state === "error") failed();
      if (s.state === "connected") setWs("Connected");
    });
    setWs("Connecting");
    request<Session>(base + "/session", page)
      .then((info) => {
        if (closed) return;
        if (!checkTarget(info.robot.address, info.robot.sshPort)) return close();
        setSession(info);
        if (info.sessionId)
          heartbeat = window.setInterval(async () => {
            try {
              const response = await request<{ state: string }>(
                base + "/session/" + info.sessionId + "/heartbeat",
                page,
              );
              if (response.state !== "READY") failed();
            } catch {
              failed();
            }
          }, info.tunnel?.heartbeatIntervalMs ?? 10000);
        manager.connect(info.webSocketUrl);
      })
      .catch(failed);
    window.addEventListener("pagehide", close);
    return () => {
      close();
      window.clearTimeout(retry);
      window.removeEventListener("pagehide", close);
    };
  }, [attempt, base, scene, filtered, checkTarget, runId]);
  return { session, ws, reconnect: () => setAttempt((n) => n + 1) };
}

export function useControl(base: string, checkTarget: (address?: string, port?: number) => boolean) {
  const [state, setState] = useState<Status>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);
  function accept(s: Status) {
    if (!checkTarget(s.endpoint?.address, s.endpoint?.port)) return;
    setState((prev) => (prev && prev.revision > s.revision ? prev : s));
    setError("");
  }
  async function refresh(inspect = false) {
    if (inspect) setChecking(true);
    try {
      accept(
        await request<Status>(
          base + (inspect ? "/inspect" : "/status"),
          inspect ? { requestId: uid() } : undefined,
        ),
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) checkTarget();
      setError((err as Error).message);
    } finally {
      if (inspect) setChecking(false);
    }
  }
  const busy = !!state?.operation && (!state.operation.finished || !!state.waitingForReceipt);
  useEffect(() => {
    void refresh(true);
    return subscribeSseEvents((name, data) => {
      if (
        name === "mapping.status" &&
        base === `/api/solutions/${data.solutionId}/robots/${data.robotId}/mapping`
      )
        void refresh();
    });
  }, [base, checkTarget]);
  useEffect(() => {
    const timer = setInterval(() => void refresh(), busy ? 500 : 3000);
    return () => clearInterval(timer);
  }, [base, busy, checkTarget]);
  async function act(action: Action, expected: Status) {
    const result = await request<{ operationId: string; snapshot: Status }>(base + "/operations", {
      requestId: uid(),
      expectedRevision: expected.revision,
      modeId: expected.modeId,
      runId: expected.runId,
      action,
      confirmed: true,
      overwrite: action === "start" && (expected.history || expected.phase === "Results"),
    });
    accept(result.snapshot);
    return result.operationId;
  }
  return { state, error, busy, checking, refresh, act };
}
