import { useState, useEffect, useCallback, useRef } from "react";
import {
  fetchRobotsInfo,
  createRobot,
  updateRobot,
  deleteRobot,
  importRobotsCsv,
  subscribeMemStoreKey,
  buildRobotMemStoreKey,
  buildRobotSoftwareMemStoreKey,
  type RobotCsvImportResult,
} from "../api/robotApi.js";
import {
  StoredRobotData,
  RobotDefinition,
  CreateRobotInput,
  enrichRobotFromBackend,
  enrichRobot,
  RobotWithBasicInfoResponse,
  RobotSoftwareInfoResponse,
} from "../types/robot.js";

const INITIAL_LOAD_TIMEOUT_MS = 30_000;

export function useRobots(solutionId: string | null) {
  const [robots, setRobots] = useState<RobotDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sseUnsubscribers = useRef<Array<() => void>>([]);
  const cancelledRef = useRef(false);

  const subscribeRobotSse = useCallback((solId: string, robot: RobotDefinition) => {
    const key = buildRobotMemStoreKey(solId, robot.id);
    const unsub = subscribeMemStoreKey(key, (data) => {
      if (cancelledRef.current) return;
      if ((data.type === "current" || data.type === "update") && data.value) {
        const updatedBasicInfo = data.value as RobotWithBasicInfoResponse["basicInfo"];
        setRobots((prev) =>
          prev.map((r) => {
            if (r.id !== robot.id) return r;
            return {
              ...r,
              online: true,
              model: updatedBasicInfo?.model ?? r.model,
              robotSN: updatedBasicInfo?.robotSn ?? r.robotSN,
              thingsId: updatedBasicInfo?.thingsId ?? r.thingsId,
              vendorId: updatedBasicInfo?.vendorId ?? r.vendorId,
              productId: updatedBasicInfo?.productId ?? r.productId,
              mainboardSN: updatedBasicInfo?.mainBoardSn ?? r.mainboardSN,
              mainboardId: updatedBasicInfo?.mainBoardId ?? r.mainboardId,
              mainSOMSN: updatedBasicInfo?.mainSomSn ?? r.mainSOMSN,
            };
          })
        );
      } else if (data.type === "deleted") {
        setRobots((prev) => prev.filter((r) => r.id !== robot.id));
      }
    });
    sseUnsubscribers.current.push(unsub);

    const swKey = buildRobotSoftwareMemStoreKey(solId, robot.id);
    const swUnsub = subscribeMemStoreKey(swKey, (data) => {
      if (cancelledRef.current) return;
      if ((data.type === "current" || data.type === "update") && data.value) {
        const updatedSoftwareInfo = data.value as RobotSoftwareInfoResponse;
        setRobots((prev) =>
          prev.map((r) => {
            if (r.id !== robot.id) return r;
            return {
              ...r,
              movebaseVersion: updatedSoftwareInfo.movebaseVersion ?? r.movebaseVersion,
              megaCosmOSVersion: updatedSoftwareInfo.minimalSystemVersion ?? r.megaCosmOSVersion,
              ggrVersion: updatedSoftwareInfo.ggrVersion ?? r.ggrVersion,
              l4tVersion: updatedSoftwareInfo.l4tVersion ?? r.l4tVersion,
            };
          })
        );
      }
    });
    sseUnsubscribers.current.push(swUnsub);
  }, []);

  useEffect(() => {
    if (!solutionId) {
      setRobots([]);
      setLoading(false);
      setError(null);
      sseUnsubscribers.current.forEach((unsub) => unsub());
      sseUnsubscribers.current = [];
      return;
    }

    cancelledRef.current = false;
    let disposed = false;
    let subscribed = false;
    let requestId = 0;
    let appliedId = 0;
    const refresh = async () => {
      const id = ++requestId;
      try {
        const data = await fetchRobotsInfo(solutionId);
        if (!disposed && id > appliedId) {
          appliedId = id;
          const enriched = data.map(enrichRobotFromBackend);
          setRobots(enriched);
          setLoading(false);
          setError(null);
          if (!subscribed) {
            subscribed = true;
            sseUnsubscribers.current.forEach((unsub) => unsub());
            sseUnsubscribers.current = [];
            for (const robot of enriched) {
              subscribeRobotSse(solutionId, robot);
            }
          }
        }
      } catch (err) {
        if (!disposed && !subscribed && id > appliedId) {
          setError((err as Error).message);
          setLoading(false);
        }
      }
    };

    setLoading(true);
    setError(null);
    void refresh();
    const refreshInterval = setInterval(refresh, INITIAL_LOAD_TIMEOUT_MS);

    return () => {
      disposed = true;
      cancelledRef.current = true;
      clearInterval(refreshInterval);
      sseUnsubscribers.current.forEach((unsub) => unsub());
      sseUnsubscribers.current = [];
    };
  }, [solutionId, subscribeRobotSse]);

  const addRobot = useCallback(
    async (input: CreateRobotInput) => {
      if (!solutionId) throw new Error("No active solution");
      const stored = await createRobot(solutionId, input);
      const robot = enrichRobot(stored);
      setRobots((prev) => [...prev, robot]);
      subscribeRobotSse(solutionId, robot);
      return robot;
    },
    [solutionId, subscribeRobotSse]
  );

  const importRobots = useCallback(
    async (file: File): Promise<RobotCsvImportResult> => {
      if (!solutionId) throw new Error("No active solution");
      const result = await importRobotsCsv(solutionId, file);
      const importedRobots = result.imported.map((item) => enrichRobot(item.robot));
      if (importedRobots.length > 0) {
        setRobots((prev) => [...prev, ...importedRobots]);
        for (const robot of importedRobots) {
          subscribeRobotSse(solutionId, robot);
        }
      }
      return result;
    },
    [solutionId, subscribeRobotSse]
  );

  const editRobot = useCallback(
    async (robotId: string, patch: Partial<Pick<StoredRobotData, "alias" | "address" | "port">>) => {
      if (!solutionId) throw new Error("No active solution");
      const updated = await updateRobot(solutionId, robotId, patch);
      setRobots((prev) =>
        prev.map((r) => (r.id === robotId ? { ...r, ...updated } : r))
      );
      return enrichRobot(updated);
    },
    [solutionId]
  );

  const removeRobot = useCallback(
    async (robotId: string) => {
      if (!solutionId) throw new Error("No active solution");
      await deleteRobot(solutionId, robotId);
      setRobots((prev) => prev.filter((r) => r.id !== robotId));
    },
    [solutionId]
  );

  const removeRobotsBatch = useCallback(
    async (robotIds: string[]) => {
      if (!solutionId) throw new Error("No active solution");
      const succeeded: string[] = [];
      const failed: { robotId: string; reason: string }[] = [];

      for (const robotId of robotIds) {
        try {
          await deleteRobot(solutionId, robotId);
          succeeded.push(robotId);
        } catch (err) {
          failed.push({ robotId, reason: (err as Error).message });
        }
      }

      if (succeeded.length > 0) {
        setRobots((prev) => prev.filter((r) => !succeeded.includes(r.id)));
      }
      return { succeeded, failed };
    },
    [solutionId]
  );

  return {
    robots,
    loading,
    error,
    addRobot,
    importRobots,
    editRobot,
    removeRobot,
    removeRobotsBatch,
  };
}
