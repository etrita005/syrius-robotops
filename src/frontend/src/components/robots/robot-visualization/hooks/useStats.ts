import { useEffect, useState } from "react";
import { statsStore, type StatsSnapshot } from "../state/statsStore";

export function useStats(intervalMs = 1000): StatsSnapshot[] {
  const [snapshot, setSnapshot] = useState<StatsSnapshot[]>([]);

  useEffect(() => {
    const timer = setInterval(() => {
      setSnapshot(statsStore.snapshot());
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return snapshot;
}
