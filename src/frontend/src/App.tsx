import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  Header,
  HeaderName,
  HeaderNavigation,
  HeaderMenuItem,
  Content,
  Theme,
  HeaderGlobalBar,
  HeaderGlobalAction,
  SkipToContent,
} from "@carbon/react";
import { Light, Asleep } from "@carbon/react/icons";
import { ToastProvider } from "./hooks/useToast.js";
import { ActiveSolutionHeader } from "./components/solution/ActiveSolutionHeader.js";
import { SolutionSelector } from "./components/solution/SolutionSelector.js";
import { ArtifactManager } from "./components/artifact/ArtifactManager.js";
import { UploadDropZone } from "./components/artifact/UploadDropZone.js";
import { useActiveSolution } from "./hooks/useActiveSolution.js";
import { useSolutions } from "./hooks/useSolutions.js";
import { useArtifacts } from "./hooks/useArtifacts.js";
import { RecentSolutionsDropdown } from "./components/common/RecentSolutionsDropdown.js";
import { useRecentSolutions } from "./hooks/useRecentSolutions.js";
import RobotsView from "./components/robots/RobotsView.js";
import { NavigationAlerts } from "./components/robots/robot-visualization/state/navigationAlerts.js";
import TasksView from "./components/tasks/TasksView.js";
import { SystemLogsView } from "./components/system-logs/SystemLogsView.js";
import { activeSolutionManager } from "./state/activeSolutionManager.js";

const RobotMappingPage = lazy(() => import("./components/robots/robot-mapping/MappingPage.js"));
const RobotVisualizationPage = lazy(
  () => import("./components/robots/robot-visualization/RobotVisualizationPage.js")
);

type TopView = "solutions" | "artifacts" | "system-logs";
type SolutionSubView = "robots" | "tasks";
type ThemeMode = "white" | "g100";

function getStoredTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem("robotops_theme");
    if (stored === "white" || stored === "g100") return stored;
  } catch {
    // ignore
  }
  return "white";
}

function storeTheme(theme: ThemeMode) {
  try {
    localStorage.setItem("robotops_theme", theme);
  } catch {
    // ignore
  }
}

export default function App() {
  const { activeId, activate } = useActiveSolution();
  const { entries, remove: removeRecent } = useRecentSolutions();
  const [currentView, setCurrentView] = useState<TopView>("solutions");
  const [subView, setSubView] = useState<SolutionSubView>("robots");
  const [visualizationTarget, setVisualizationTarget] = useState<{
    solutionId: string;
    robotId: string;
    mapping?: boolean;
  } | null>(null);
  const [inWorkspace, setInWorkspace] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme);

  const isWorkspaceOpen = inWorkspace && activeId !== null;
  const visualization = visualizationTarget?.solutionId === activeId ? visualizationTarget : null;
  const RobotPage = visualization?.mapping ? RobotMappingPage : RobotVisualizationPage;
  const isDark = theme === "g100";
  const textSecondary = isDark ? "#c6c6c6" : "#525252";
  const sidebarBorder = isDark ? "#393939" : "#e0e0e0";

  const solutionsState = useSolutions();
  const artifactsState = useArtifacts();

  useEffect(() => {
    // The solution header can switch solutions without calling handleActivateSolution.
    return activeSolutionManager.onChange((id) => {
      setVisualizationTarget((target) => (target?.solutionId === id ? target : null));
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "white" ? "g100" : "white";
      storeTheme(next);
      return next;
    });
  }, []);

  const sidebarItems: { key: SolutionSubView; label: string }[] = [
    { key: "robots", label: "Robots" },
    { key: "tasks", label: "Tasks" },
  ];

  const handleActivateSolution = async (id: string) => {
    await activate(id);
    setInWorkspace(true);
    setSubView("robots");
    setVisualizationTarget(null);
  };

  const leaveWorkspace = () => {
    setVisualizationTarget(null);
    setInWorkspace(false);
  };

  const renderSolutionContent = () => {
    if (!inWorkspace || !activeId) {
      return (
        <SolutionSelector
          solutions={solutionsState.items}
          corruptedIds={solutionsState.corruptedIds}
          loading={solutionsState.loading}
          onRefresh={solutionsState.refresh}
          onActivate={handleActivateSolution}
        />
      );
    }

    return (
      <div
        className={visualization ? "solution-workspace--visualizing" : undefined}
        style={{ display: "flex", height: "100%" }}
      >
        <div className="solution-workspace-nav" role="navigation" aria-label="Workspace navigation">
          {sidebarItems.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-current={subView === item.key ? "true" : undefined}
              onClick={() => {
                setVisualizationTarget(null);
                setSubView(item.key);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" }}>
          {visualization ? (
            <Suspense
              fallback={<div role="status" style={{ padding: "1.5rem" }}>Loading robot {visualization.mapping ? "mapping" : "visualization"}...</div>}
            >
              <RobotPage
                key={`${visualization.solutionId}:${visualization.robotId}`}
                solutionId={visualization.solutionId}
                robotId={visualization.robotId}
                theme={theme}
                onBack={() => setVisualizationTarget(null)}
              />
            </Suspense>
          ) : (
            <div style={{ height: "100%", boxSizing: "border-box", overflow: "auto", padding: "1.5rem" }}>
              {subView === "robots" && (
                <RobotsView
                  key={activeId}
                  solutionId={activeId}
                  onBackToSolutions={leaveWorkspace}
                  onOpenMapping={(robotId) => setVisualizationTarget({ solutionId: activeId, robotId, mapping: true })}
                  onOpenVisualization={(robotId) => {
                    setVisualizationTarget({ solutionId: activeId, robotId });
                  }}
                />
              )}
              {subView === "tasks" && (
                <TasksView
                  solutionId={activeId}
                  onBackToSolutions={leaveWorkspace}
                />
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <ToastProvider>
      <Theme theme={theme}>
        <NavigationAlerts />
        <style>{`
          .cds--header__nav {
            display: flex !important;
          }
          html, body, #root, #root > .cds--white, #root > .cds--g100 {
            background-color: ${isDark ? "#161616" : "#ffffff"};
            height: 100%;
            margin: 0;
          }
          #root > .cds--white, #root > .cds--g100 {
            display: flex;
            flex-direction: column;
          }
          #main-content {
            flex: 1;
            min-height: 0;
          }
          .cds--header.solution-workspace-header {
            position: relative;
            flex-shrink: 0;
          }
          .solution-workspace-nav {
            width: 220px;
            flex-shrink: 0;
            padding: 1rem 0;
            background: ${isDark ? "#262626" : "#f4f4f4"};
            border-inline-end: 1px solid ${sidebarBorder};
          }
          .solution-workspace-nav > button {
            display: block;
            width: 100%;
            padding: 0.75rem 1.5rem;
            border: 0 solid transparent;
            border-inline-start-width: 3px;
            background: transparent;
            color: ${isDark ? "#f4f4f4" : "#161616"};
            font: inherit;
            font-size: 0.875rem;
            text-align: start;
            cursor: pointer;
            transition: background 0.2s ease, border-color 0.2s ease, font-weight 0.2s ease;
          }
          .solution-workspace-nav > button[aria-current="true"] {
            background: ${sidebarBorder};
            border-color: #0f62fe;
            font-weight: 600;
          }
          .solution-workspace-nav > button:focus-visible {
            outline: 2px solid var(--cds-focus);
            outline-offset: -2px;
          }
          @media (max-width: 760px) {
            .cds--header.solution-workspace-header {
              flex-wrap: wrap;
              block-size: auto;
            }
            .solution-workspace-header .cds--header__nav {
              flex: 1 1 100%;
              order: 1;
              padding-inline-start: 0;
            }
            .solution-workspace-header .cds--header__nav::before {
              display: none;
            }
            .solution-workspace-header .cds--header__menu-bar {
              flex-wrap: wrap;
            }
            .solution-workspace-header .cds--header__menu-item {
              min-block-size: 2.5rem;
              padding-inline: 0.75rem;
            }
            .solution-workspace-banner > div > span:nth-child(2) {
              min-width: 0;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }
            .solution-workspace--visualizing {
              flex-direction: column;
            }
            .solution-workspace--visualizing > .solution-workspace-nav {
              display: flex;
              flex-wrap: wrap;
              width: auto;
              padding: 0;
              border-inline-end: 0;
              border-block-end: 1px solid ${sidebarBorder};
            }
            .solution-workspace--visualizing > .solution-workspace-nav > button {
              flex: 1 0 auto;
              width: auto;
              padding-inline: 1rem;
              border-inline-start-width: 0;
              border-block-end-width: 3px;
              text-align: center;
            }
          }
        `}</style>
        <a href="#main-content" className="cds--visually-hidden">
          Skip to main content
        </a>
        <Header
          aria-label="RobotOps Studio"
          className={isWorkspaceOpen ? "solution-workspace-header" : undefined}
        >
          <SkipToContent />
          <HeaderName prefix="RobotOps">Studio</HeaderName>
          <HeaderNavigation aria-label="Main navigation">
            <HeaderMenuItem
              onClick={() => {
                setCurrentView("solutions");
                if (inWorkspace) leaveWorkspace();
              }}
              isActive={currentView === "solutions"}
            >
              Solutions
            </HeaderMenuItem>
            <HeaderMenuItem
              onClick={() => {
                setCurrentView("artifacts");
                if (inWorkspace) leaveWorkspace();
              }}
              isActive={currentView === "artifacts"}
            >
              Artifacts
            </HeaderMenuItem>
            <HeaderMenuItem
              onClick={() => {
                setCurrentView("system-logs");
                if (inWorkspace) leaveWorkspace();
              }}
              isActive={currentView === "system-logs"}
            >
              System Logs
            </HeaderMenuItem>
          </HeaderNavigation>
          <HeaderGlobalBar>
            <div style={{ display: "flex", alignItems: "center", gap: "0.25rem", padding: "0 0.5rem" }}>
              <RecentSolutionsDropdown
                entries={entries}
                onSelect={(id) => {
                  setCurrentView("solutions");
                  handleActivateSolution(id);
                }}
                onRemove={removeRecent}
              />
              <HeaderGlobalAction
                aria-label={theme === "white" ? "Switch to dark mode" : "Switch to light mode"}
                onClick={toggleTheme}
              >
                {theme === "white" ? <Asleep size={20} /> : <Light size={20} />}
              </HeaderGlobalAction>
            </div>
          </HeaderGlobalBar>
        </Header>

        {isWorkspaceOpen && (
          <div className="solution-workspace-banner">
            <ActiveSolutionHeader />
          </div>
        )}

        {isWorkspaceOpen ? (
          <div id="main-content" style={{ overflow: "hidden" }}>
            {renderSolutionContent()}
          </div>
        ) : (
          <Content id="main-content">
            {currentView === "solutions" && renderSolutionContent()}
            {currentView === "artifacts" && (
              <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "2rem" }}>
                <h1 style={{ fontSize: "1.75rem", fontWeight: 600, marginBottom: "0.5rem" }}>
                  Artifact Manager
                </h1>
                <p style={{ color: textSecondary, fontSize: "0.875rem", marginBottom: "1.5rem" }}>
                  Global binary artifacts shared across all solutions.
                </p>
                <UploadDropZone onUploadComplete={artifactsState.refresh} />
                <ArtifactManager
                  artifacts={artifactsState.items}
                  total={artifactsState.total}
                  loading={artifactsState.loading}
                  error={artifactsState.error}
                  onRefresh={artifactsState.refresh}
                />
              </div>
            )}
            {currentView === "system-logs" && (
              <div style={{ width: "100%", maxWidth: "1400px", margin: "0 auto", padding: "1.5rem", boxSizing: "border-box" }}>
                <SystemLogsView />
              </div>
            )}
          </Content>
        )}
      </Theme>
    </ToastProvider>
  );
}
