import { useEffect, useRef, useState } from "react";
import { get } from "../../../../api/client.js";
import { navigationApi, type NavigationStatus } from "../../../../api/navigationApi.js";
import { subscribeNavigation } from "../../../../api/sseClient.js";
import "../styles/navigation.scss";

const riskEvents = new EventTarget();
export function reportStopRisk(status: NavigationStatus) {
  riskEvents.dispatchEvent(new CustomEvent("risk", { detail: status }));
}

const keyOf = (s: NavigationStatus) => JSON.stringify([s.solutionId, s.robotId, s.taskId]);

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function retry() {
    setBusy(true);
    setError("");
    try {
      const api = navigationApi(status.solutionId, status.robotId);
      if (status.state === "Unconfirmed" && status.taskId) {
        receive(await api.verify(status.taskId));
        return;
      }
      const current = await api.status();
      if (status.taskId && current.taskId !== status.taskId) {
        setError("Task changed. Check the original robot on site.");
        return;
      }
      receive(current.state === "Unconfirmed" ? await api.verify(current.taskId) : current);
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
  const backendGeneration = useRef(0);
  function receive(status: NavigationStatus, risk = false) {
    if (status.observer) return;
    const key = keyOf(status);
    if (!Number.isSafeInteger(status.revision) || status.revision < (revisions.current.get(key) ?? -1)) return;
    revisions.current.set(key, status.revision);
    // A revoke can fail before the page learns the new task ID.
    const provisional = keyOf({ ...status, taskId: null });
    const pending = unresolved.current.get(provisional);
    if (pending && status.taskId && status.revision >= pending.revision) {
      unresolved.current.delete(provisional);
      unresolved.current.set(key, status);
      risk = !["Completed", "Stopped", "Failed"].includes(status.state);
    }
    if (risk || status.state === "Unconfirmed") unresolved.current.set(key, status);
    else if (!["Idle", "Completed", "Stopped", "Failed"].includes(status.state) || !unresolved.current.delete(key))
      return;
    setAlerts(Array.from(unresolved.current.values()));
  }
  useEffect(() => {
    let open = true;
    const risk = (event: Event) => receive((event as CustomEvent<NavigationStatus>).detail, true);
    const inline = (event: Event) => setInlineKey((event as CustomEvent<string | null>).detail);
    riskEvents.addEventListener("risk", risk);
    riskEvents.addEventListener("inline", inline);
    const synchronize = () => {
      const generation = backendGeneration.current;
      const current = () => open && generation === backendGeneration.current;
      // A network outage can hide a terminal event from this process.
      for (const { solutionId, robotId } of unresolved.current.values()) {
        void navigationApi(solutionId, robotId)
          .status()
          .then((status) => {
            if (current()) receive(status);
          })
          .catch(() => {
            /* Still unverified. */
          });
      }
      void get<NavigationStatus[]>("/navigation/alerts")
        .then((items) => {
          if (current()) items.forEach((item) => receive(item));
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
      () => {},
      () => {
        backendGeneration.current++;
        revisions.current.clear();
        unresolved.current.clear();
        setInlineKey(null);
        setAlerts([]);
        synchronize();
      },
    );
    return () => {
      open = false;
      release();
      riskEvents.removeEventListener("risk", risk);
      riskEvents.removeEventListener("inline", inline);
    };
  }, []);
  const generation = backendGeneration.current;
  const visible = alerts.filter((status) => keyOf(status) !== inlineKey);
  return visible.length ? (
    <aside className="rv-navigation-alerts">
      {visible.map((status) => (
        <Alert
          key={keyOf(status)}
          status={status}
          receive={(result) => {
            if (generation === backendGeneration.current) receive(result);
          }}
        />
      ))}
    </aside>
  ) : null;
}
