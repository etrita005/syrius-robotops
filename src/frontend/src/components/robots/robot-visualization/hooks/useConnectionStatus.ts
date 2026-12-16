import { useEffect, useState } from "react";
import { connectionManager, type ConnectionStatus } from "../state/connectionManager";

export function useConnectionStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(() => connectionManager.getStatus());

  useEffect(() => {
    return connectionManager.onStatus(setStatus);
  }, []);

  return status;
}
