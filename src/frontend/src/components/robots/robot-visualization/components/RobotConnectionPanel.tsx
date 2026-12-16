import { Button, InlineNotification, TextInput } from "@carbon/react";
import type { ConnectionStatus } from "../state/connectionManager";
import type { VisualizationTunnelSnapshot } from "../../../../api/robotVisualizationApi.js";

interface Props {
  detailed?: boolean;
  showHeading?: boolean;
  address: string;
  webSocketUrl: string | null;
  transport: "Direct" | "SSH tunnel";
  tunnel: VisualizationTunnelSnapshot | null;
  status: ConnectionStatus;
  tunnelState: string;
  preparing: boolean;
  prepareError: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
}

export function RobotConnectionPanel({
  detailed = false,
  showHeading = true,
  address,
  webSocketUrl,
  transport,
  tunnel,
  status,
  tunnelState,
  preparing,
  prepareError,
  onConnect,
  onDisconnect,
}: Props) {
  const suffix = detailed ? "detailed" : "rail";
  const canDisconnect =
    !preparing && status.state !== "idle";
  const canConnect = !preparing && status.state !== "connecting" && status.state !== "connected";

  return (
    <section
      className="panel connection-panel"
      aria-label="Robot connection"
      data-testid="robot-visualization-connection"
    >
      {showHeading ? (
        <header className="panel-header">
          <h2 className="panel-title">Robot Connection</h2>
          <span className={`state-badge ${status.state}`}>{status.state.toUpperCase()}</span>
        </header>
      ) : null}

      <div className="connection-form">
        <TextInput
          id={`rv-robot-ip-${suffix}`}
          labelText="Robot IP Address"
          value={address}
          readOnly
          size="sm"
        />
        <TextInput
          id={`rv-websocket-port-${suffix}`}
          labelText="WebSocket Port"
          value="10081"
          readOnly
          size="sm"
        />
        <TextInput
          id={`rv-transport-${suffix}`}
          labelText="Transport"
          value={transport}
          readOnly
          size="sm"
        />

        <div className="rv-status-line" role="status" data-testid="robot-visualization-status">
          <span>WebSocket status</span>
          <span className={`connection-pill ${status.state}`}>
            <span className="connection-dot" aria-hidden="true" />
            {status.state.toUpperCase()}
          </span>
        </div>

        <div className="rv-status-line">
          <span>Tunnel status</span>
          <strong className={`rv-tunnel-state ${tunnelState.toLowerCase()}`}>{tunnelState === "NOT_REQUIRED" ? "Not required" : tunnelState}</strong>
        </div>

        {tunnel ? (
          <div className="rv-endpoint-block">
            <span>Local endpoint</span>
            <code className="mono">{webSocketUrl ?? `ws://${tunnel.localHost}:${tunnel.localPort}`}</code>
          </div>
        ) : webSocketUrl ? (
          <div className="rv-endpoint-block">
            <span>Direct endpoint</span>
            <code className="mono">{webSocketUrl}</code>
          </div>
        ) : null}

        {status.error ? (
          <p className="form-error" role="status">
            {status.error}
          </p>
        ) : null}

        {prepareError ? (
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title="Connection unavailable"
            subtitle={prepareError}
          />
        ) : preparing ? (
          <p className="empty-state" role="status">
            Preparing connection...
          </p>
        ) : null}

        <div className="connection-actions">
          <Button
            size="sm"
            kind="secondary"
            disabled={!canDisconnect}
            data-testid="robot-visualization-disconnect"
            onClick={onDisconnect}
          >
            Disconnect
          </Button>
          <Button
            size="sm"
            kind="primary"
            disabled={!canConnect}
            data-testid="robot-visualization-connect"
            onClick={onConnect}
          >
            Connect
          </Button>
        </div>

        <p className="panel-footnote rv-session-note">
          {status.state === "idle" && !preparing && !prepareError
            ? tunnelState === "READY"
              ? "Disconnected. The SSH tunnel remains ready while this page is open."
              : "Disconnected. Use Connect to resume visualization."
            : "Read-only visualization. No robot control commands are available."}
        </p>
      </div>
    </section>
  );
}
