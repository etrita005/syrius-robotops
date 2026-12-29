import { useEffect, useState } from "react";
import { Button } from "@carbon/react";
import { ArrowLeft, Image, Layers, Plug, SettingsAdjust, SidePanelOpen } from "@carbon/icons-react";
import { ImagePanel } from "./components/ImagePanel";
import { LayerPanel } from "./components/LayerPanel";
import { MainView } from "./components/MainView";
import { SiteObjectPanel } from "./components/SiteObjectPanel";
import { NavigationControlPanel } from "./components/NavigationControlPanel";
import { useNavigationControl } from "./hooks/useNavigationControl";
import { MarkerPanel } from "./components/MarkerPanel";
import { PathPropertiesPanel } from "./components/PathPropertiesPanel";
import { RobotConnectionPanel } from "./components/RobotConnectionPanel";
import { RobotStatePanel } from "./components/RobotStatePanel";
import { SensorStatusPanel } from "./components/SensorStatusPanel";
import { ShadowPanel } from "./components/ShadowPanel";
import { Sheet } from "./components/Sheet";
import { StageHeader } from "./components/StageHeader";
import { StatsPanel } from "./components/StatsPanel";
import { enabledTopics } from "./config/topics";
import { useConnectionStatus } from "./hooks/useConnectionStatus";
import { useLayerConfigs } from "./hooks/useLayerConfigs";
import { useMediaQuery } from "./hooks/useMediaQuery";
import { useVisualizationConnection } from "./hooks/useVisualizationConnection";
import { connectionManager } from "./state/connectionManager";
import { useRobotVisualizationRobot } from "../../../hooks/useRobotVisualizationRobot.js";
import { useActiveSolution } from "../../../hooks/useActiveSolution.js";
import "./styles/app.scss";

type SheetId = "none" | "panels" | "connection" | "layers" | "inspector" | "imagery";

interface Props {
  solutionId: string;
  robotId: string;
  theme: "white" | "g100";
  onBack: () => void;
}

const IMAGE_LAYERS = ["camera_image", "top_camera_image", "depth_image"];
const LEGACY_PROFILE_KEYS = [
  "robot_visualization_profiles_v1",
  "robot_visualization_active_profile_v1",
];

export default function RobotVisualizationPage({ solutionId, robotId, theme, onBack }: Props) {
  const { activeMeta } = useActiveSolution();
  const robotState = useRobotVisualizationRobot(solutionId, robotId);
  const robot = robotState.robot;
  const { configs, setVisible, update, move } = useLayerConfigs();
  const status = useConnectionStatus();
  const [shadowFilter, setShadowFilter] = useState("");
  const [sheet, setSheet] = useState<SheetId>("none");
  const isMobile = useMediaQuery("(max-width: 760px)");
  const isCompact = useMediaQuery("(max-width: 1100px)");

  const { session, tunnelState, preparing, prepareError, onConnect, onDisconnect, attemptId } =
    useVisualizationConnection(solutionId, robotId, robot, robotState.invalidated);
  const navigation = useNavigationControl(
    solutionId, robotId,
    session && robot && !robotState.invalidated && !robotState.error && status.state === "connected" ? attemptId ?? "" : "",
    configs.global_map?.visible && configs.global_map.opacity > 0,
  );

  useEffect(() => {
    for (const key of LEGACY_PROFILE_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Storage may be unavailable.
      }
    }
  }, []);

  useEffect(() => {
    connectionManager.setDesiredTopics(enabledTopics(configs));
  }, [configs]);

  useEffect(() => {
    if (!isCompact) setSheet("none");
  }, [isCompact]);

  useEffect(() => {
    if (!isMobile) setSheet("none");
  }, [isMobile]);

  const alias = robot?.alias ?? session?.robot.alias ?? robotId;
  const address = robot?.address ?? session?.robot.address ?? "";
  const sshPort = robot?.port ?? session?.robot.sshPort;
  const rawThingId = robot?.basicInfo?.thingsId?.trim();
  const thingsId =
    rawThingId && rawThingId !== "..." && rawThingId !== "—"
      ? rawThingId
      : session?.robot.thingsId ?? null;

  let title = `robot_visualization · ${alias}`;
  if (address && sshPort !== undefined) {
    title += ` · ${address} · SSH: ${sshPort} · WS: 10081`;
  }
  if (thingsId) title += ` · ThingId: ${thingsId}`;

  const transport = session
    ? session.transport === "SSH_TUNNEL"
      ? "SSH tunnel"
      : "Direct"
    : robot && robot.port !== 22
      ? "SSH tunnel"
      : "Direct";
  const webSocketUrl = session?.webSocketUrl ?? null;
  const tunnel = session?.tunnel ?? null;
  const connectionPanel = (detailed: boolean) => (
    <RobotConnectionPanel
      detailed={detailed}
      showHeading={!detailed}
      address={address}
      webSocketUrl={webSocketUrl}
      transport={transport}
      tunnel={tunnel}
      status={status}
      tunnelState={tunnelState}
      preparing={preparing}
      prepareError={prepareError}
      onConnect={onConnect}
      onDisconnect={onDisconnect}
    />
  );

  const imageStreams = IMAGE_LAYERS.filter((id) => configs[id]?.visible).length;
  const imagery = (
    <ImagePanel
      configs={configs}
      onVisible={setVisible}
      onStopNavigation={navigation.control.canStop ? navigation.control.stop : undefined}
    />
  );
  const closeSheet = (): void => setSheet("none");
  const inspector = (
    <>
      <RobotStatePanel robotName={alias} />
      <NavigationControlPanel model={navigation} />
      <SiteObjectPanel model={navigation} />
      <PathPropertiesPanel configs={configs} />
      <SensorStatusPanel />
      <ShadowPanel filter={shadowFilter} onFilterChange={setShadowFilter} />
      <StatsPanel />
      <MarkerPanel />
    </>
  );

  const header = (
    <header className="rv-page-header">
      <div className="rv-page-heading">
        <nav className="rv-breadcrumb" aria-label="Breadcrumb">
          <span>Solutions</span>
          <span aria-hidden="true">/</span>
          <span>{activeMeta?.name ?? solutionId}</span>
          <span aria-hidden="true">/</span>
          <span>Robots</span>
          <span aria-hidden="true">/</span>
          <span>robot_visualization</span>
        </nav>
        <h1 data-testid="robot-visualization-title">{title}</h1>
      </div>
      <div className="rv-header-actions">
        {isMobile && robot ? (
          <Button
            kind="ghost"
            size="sm"
            hasIconOnly
            iconDescription="Open panels"
            tooltipPosition="bottom"
            renderIcon={SettingsAdjust}
            data-testid="robot-visualization-panels"
            onClick={() => setSheet("panels")}
          />
        ) : null}
        <Button
          kind="ghost"
          size="sm"
          renderIcon={ArrowLeft}
          data-testid="robot-visualization-back"
          onClick={onBack}
        >
          Back to Robots
        </Button>
      </div>
    </header>
  );

  if (robotState.loading) {
    return (
      <div className="robot-visualization-page app-shell" data-theme={theme} data-testid="robot-visualization-page">
        {header}
        <div className="rv-page-message" role="status">Loading robot...</div>
      </div>
    );
  }

  if (!robot || robotState.error) {
    return (
      <div className="robot-visualization-page app-shell" data-theme={theme} data-testid="robot-visualization-page">
        {header}
        <div className="rv-page-message rv-page-error" role="alert" data-testid="robot-visualization-context-error">
          <strong>Robot visualization unavailable</strong>
          <span>{robotState.error ?? "Robot not found."}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="robot-visualization-page app-shell"
      data-theme={theme}
      data-testid="robot-visualization-page"
    >
      {header}
      <div className="app-content rv-app-content">
        <div className={`workspace${isMobile ? " is-mobile" : ""}`}>
          {!isMobile ? (
            <aside className="left-rail" aria-label="Connection and layers">
              {connectionPanel(false)}
              <LayerPanel
                configs={configs}
                onVisible={setVisible}
                onUpdate={update}
                onMove={move}
              />
              <div className="rail-footer">Layer settings saved locally</div>
            </aside>
          ) : null}

          <main className="center-stage">
            <StageHeader
              navigation={navigation}
              robotName={alias}
              robotUrl={webSocketUrl ?? ""}
              imageStreams={imageStreams}
              showInspectorAction={isCompact && !isMobile}
              onOpenInspector={() => setSheet("inspector")}
            />
            <MainView
              navigation={navigation.map}
              key={`${solutionId}:${robotId}`}
              configs={configs}
              status={status}
              theme={theme === "g100" ? "dark" : "light"}
              shadowFilter={shadowFilter}
            />
            {!isMobile && imagery}
          </main>

          {!isCompact ? (
            <aside className="right-rail" aria-label="Inspector">
              {inspector}
            </aside>
          ) : null}
        </div>
      </div>

      {isMobile && sheet === "panels" ? (
        <Sheet
          title="Panels"
          subtitle="Connection, layers, inspector, and imagery"
          onClose={closeSheet}
        >
          <nav className="panel-nav" aria-label="Panel navigation">
            <button type="button" onClick={() => setSheet("connection")}>
              <Plug size={20} />
              <span>
                <strong>Robot connection</strong>
                <small>Connection state and controls</small>
              </span>
            </button>
            <button type="button" onClick={() => setSheet("layers")}>
              <Layers size={20} />
              <span>
                <strong>Layers</strong>
                <small>Visibility, color, opacity, and order</small>
              </span>
            </button>
            <button type="button" onClick={() => setSheet("inspector")}>
              <SidePanelOpen size={20} />
              <span>
                <strong>Inspector</strong>
                <small>Pose, paths, sensors, and topic health</small>
              </span>
            </button>
            <button type="button" onClick={() => setSheet("imagery")}>
              <Image size={20} />
              <span>
                <strong>Imagery</strong>
                <small>Camera, top camera, and depth streams</small>
              </span>
            </button>
          </nav>
        </Sheet>
      ) : null}

      {sheet === "connection" ? (
        <Sheet
          title="Robot Connection"
          subtitle="Current robot and connection controls"
          onClose={closeSheet}
        >
          {connectionPanel(true)}
        </Sheet>
      ) : null}

      {sheet === "layers" ? (
        <Sheet
          title="Layers"
          subtitle="Visibility, color, opacity, and order"
          onClose={closeSheet}
        >
          <LayerPanel
            configs={configs}
            onVisible={setVisible}
            onUpdate={update}
            onMove={move}
          />
        </Sheet>
      ) : null}

      {sheet === "inspector" ? (
        <Sheet
          title="Inspector"
          subtitle="Pose, paths, sensors, and topic health"
          onClose={closeSheet}
        >
          {inspector}
        </Sheet>
      ) : null}

      {sheet === "imagery" ? (
        <Sheet
          title="Imagery"
          subtitle="Independent camera and depth streams"
          onClose={closeSheet}
        >
          {imagery}
        </Sheet>
      ) : null}
    </div>
  );
}
