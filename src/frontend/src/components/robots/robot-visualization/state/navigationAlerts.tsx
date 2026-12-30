import { useEffect, useRef, useState } from "react";
import { get } from "../../../../api/client.js";
import { navigationApi, type NavigationStatus } from "../../../../api/navigationApi.js";
import { getBackendGeneration, subscribeNavigation } from "../../../../api/sseClient.js";
import "../styles/navigation.scss";

const riskEvents = new EventTarget();
export function reportStopStatus(status: NavigationStatus, uncertain = false) {
  riskEvents.dispatchEvent(new CustomEvent("stop", { detail: { status, uncertain } }));
}

const keyOf = (s: NavigationStatus) =>
  JSON.stringify([s.solutionId, s.robotId, s.taskId, s.taskId ? null : s.taskRequestId]);

export function useInlineStopAlert(status: NavigationStatus | null) {
  const key = status?.state === "Unconfirmed" ? keyOf(status) : null;
  useEffect(() => {
    if (!key) return;
    riskEvents.dispatchEvent(new CustomEvent("inline", { detail: key }));
    return () => {
      riskEvents.dispatchEvent(new CustomEvent("inline", { detail: null }));
    };
  }, [key]);
}

function Alert({ status, receive }: { status: NavigationStatus; receive: (s: NavigationStatus) => void }) {
  const generation = getBackendGeneration();
  const sameBackend = () => generation === getBackendGeneration();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function retry() {
    if (!sameBackend()) return;
    setBusy(true);
    setError("");
    try {
      const api = navigationApi(status.solutionId, status.robotId);
      if (status.state === "Unconfirmed" && status.taskId) {
        const result = await api.verify(status.taskId);
        if (sameBackend()) receive(result);
        return;
      }
      const current = await api.status();
      if (!sameBackend()) return;
      if (
        status.taskId
          ? current.taskId !== status.taskId
          : !status.taskRequestId || current.taskRequestId !== status.taskRequestId
      ) {
        setError("Task changed. Check the original robot on site.");
        return;
      }
      const result = current.state === "Unconfirmed" && current.taskId ? await api.verify(current.taskId) : current;
      if (sameBackend()) receive(result);
    } catch {
      setError("Unable to verify stop.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div role="alert" data-testid="navigation-alert">
      <span>
        <strong>{status.robotId}: Stop unconfirmed.</strong> Robot may still be moving. Check on site and use the
        emergency stop if needed. {error}
      </span>
      <button type="button" disabled={busy} data-testid="navigation-retry" onClick={retry}>
        Retry stop
      </button>
    </div>
  );
}

export function NavigationAlerts() {
  const [alerts, setAlerts] = useState<NavigationStatus[]>([]);
  const [inlineKey, setInlineKey] = useState<string | null>(null);
  const revisions = useRef(new Map<string, number>());
  const unresolved = useRef(new Map<string, NavigationStatus>());
  function receive(status: NavigationStatus, risk = false) {
    if (status.observer) return;
    const key = keyOf(status);
    if (!Number.isSafeInteger(status.revision) || status.revision < (revisions.current.get(key) ?? -1)) return;
    revisions.current.set(key, status.revision);
    // A lost revoke can precede the task ID. Only the original creation request can bind it.
    const provisional = keyOf({ ...status, taskId: null });
    const pending = status.taskId && status.taskRequestId && unresolved.current.get(provisional);
    const matched = !!pending && status.revision >= pending.revision;
    if (matched) unresolved.current.delete(provisional);
    const terminal = !!status.taskId && ["Completed", "Stopped", "Failed"].includes(status.state);
    if (terminal) {
      if (!unresolved.current.delete(key) && !matched) return;
    } else if (risk || matched || status.state === "Unconfirmed") {
      unresolved.current.set(key, status);
    } else return;
    setAlerts(Array.from(unresolved.current.values()));
  }
  useEffect(() => {
    let sync: AbortController | undefined;
    const cancelSync = () => sync?.abort();
    const stop = (event: Event) => {
      const { status, uncertain } = (event as CustomEvent<{ status: NavigationStatus; uncertain: boolean }>).detail;
      receive(status, uncertain);
    };
    const inline = (event: Event) => setInlineKey((event as CustomEvent<string | null>).detail);
    riskEvents.addEventListener("stop", stop);
    riskEvents.addEventListener("inline", inline);
    const synchronize = () => {
      cancelSync();
      sync = new AbortController();
      const { signal } = sync;
      // A network outage can hide a terminal event from this process.
      for (const { solutionId, robotId } of unresolved.current.values()) {
        void navigationApi(solutionId, robotId)
          .status()
          .then((status) => {
            if (!signal.aborted) receive(status);
          })
          .catch(() => {
            /* Still unverified. */
          });
      }
      void get<NavigationStatus[]>("/navigation/alerts", { cache: "no-store", signal })
        .then((items) => {
          if (!signal.aborted) items.forEach((item) => receive(item));
        })
        .catch(() => {
          /* Existing alerts remain visible while offline. */
        });
    };
    const release = subscribeNavigation(
      (type, data) => {
        if (type === "navigation.status") receive(data as unknown as NavigationStatus);
      },
      synchronize,
      cancelSync,
      () => {
        cancelSync();
        revisions.current.clear();
        unresolved.current.clear();
        setInlineKey(null);
        setAlerts([]);
      },
    );
    return () => {
      cancelSync();
      release();
      riskEvents.removeEventListener("stop", stop);
      riskEvents.removeEventListener("inline", inline);
    };
  }, []);
  const visible = alerts.filter((status) => keyOf(status) !== inlineKey);
  return visible.length ? (
    <aside className="rv-navigation-alerts">
      {visible.map((status) => (
        <Alert key={keyOf(status)} status={status} receive={receive} />
      ))}
    </aside>
  ) : null;
}
