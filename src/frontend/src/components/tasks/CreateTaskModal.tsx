import { useState, useEffect, useMemo } from "react";
import {
  Modal,
  Button,
  TextInput,
  TextArea,
  InlineLoading,
  Select,
  SelectItem,
  Checkbox,
} from "@carbon/react";
import { SortAscending, SortDescending, ArrowsVertical } from "@carbon/react/icons";
import {
  getTaskParamOption,
  isParamVisible,
  type TaskTypeDefinition,
} from "../../data/taskRegistry.js";
import type { StoredRobotData } from "../../types/robot.js";
import { formatAddressDisplay } from "../../types/robot.js";
import type { ArtifactMeta } from "../../types/artifact.js";
import { artifactApi } from "../../api/artifactApi.js";
import { listRobots } from "../../api/robotApi.js";
import { useThemeColor } from "../../hooks/useThemeColors.js";

interface CreateTaskModalProps {
  open: boolean;
  solutionId: string;
  taskTypes: TaskTypeDefinition[];
  onClose: () => void;
  onCreate: (
    robotIds: string[],
    manualDeviceIds: string[],
    taskType: TaskTypeDefinition,
    params: Record<string, string>
  ) => Promise<void>;
}

const STEPS = ["Type", "Robots", "Params", "Confirm"];

type SortDirection = "none" | "asc" | "desc";

export default function CreateTaskModal({
  open,
  solutionId,
  taskTypes,
  onClose,
  onCreate,
}: CreateTaskModalProps) {
  const bgCard = useThemeColor("white", "#262626");
  const bgCardSelected = useThemeColor("#f0f7ff", "#1a2530");
  const bgRowEven = useThemeColor("white", "#262626");
  const bgRowOdd = useThemeColor("#fafafa", "#333333");
  const bgHeader = useThemeColor("#e0e0e0", "#393939");
  const borderLight = useThemeColor("#e0e0e0", "#393939");
  const borderRow = useThemeColor("#f0f0f0", "#333333");
  const borderDefault = useThemeColor("#c6c6c6", "#525252");
  const borderRadio = useThemeColor("#8d8d8d", "#6f6f6f");
  const textSecondary = useThemeColor("#525252", "#c6c6c6");
  const textTertiary = useThemeColor("#8d8d8d", "#a0a0a0");
  const textPrimary = useThemeColor("#161616", "#f4f4f4");
  const stepInactive = useThemeColor("#c6c6c6", "#525252");
  const stepBorder = useThemeColor("#161616", "#f4f4f4");

  const [step, setStep] = useState(1);
  const [robots, setRobots] = useState<StoredRobotData[]>([]);
  const [robotsLoading, setRobotsLoading] = useState(false);
  const [robotSearch, setRobotSearch] = useState("");
  const [robotSortDir, setRobotSortDir] = useState<SortDirection>("none");
  const [selectedRobotIds, setSelectedRobotIds] = useState<Set<string>>(new Set());
  const [manualDeviceIdsText, setManualDeviceIdsText] = useState("");
  const [selectedTaskType, setSelectedTaskType] = useState<TaskTypeDefinition | null>(null);
  const [taskTypeSearch, setTaskTypeSearch] = useState("");
  const [params, setParams] = useState<Record<string, string>>({});
  const [artifacts, setArtifacts] = useState<ArtifactMeta[]>([]);
  const [artifactsLoading, setArtifactsLoading] = useState(false);
  const [artifactSearch, setArtifactSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setSelectedRobotIds(new Set());
      setManualDeviceIdsText("");
      setSelectedTaskType(null);
      const defaultParams = Object.fromEntries(
        taskTypes.flatMap((tt) =>
          Object.entries(tt.params)
            .filter(([, desc]) => desc.defaultValue !== undefined)
            .map(([key, desc]) => [key, desc.defaultValue as string])
        )
      );
      setParams(defaultParams);
      setError(null);
      setSubmitting(false);
      setRobotSearch("");
      setRobotSortDir("none");
      setTaskTypeSearch("");
      setArtifactSearch("");

      setRobotsLoading(true);
      listRobots(solutionId)
        .then((data) => setRobots(data))
        .catch(() => setRobots([]))
        .finally(() => setRobotsLoading(false));

      setArtifactsLoading(true);
      artifactApi
        .list()
        .then((result) => setArtifacts(result.items))
        .catch(() => setArtifacts([]))
        .finally(() => setArtifactsLoading(false));
    }
  }, [open, solutionId]);

  const filteredRobots = useMemo(() => {
    const term = robotSearch.toLowerCase();
    const matched = term
      ? robots.filter(
          (r) =>
            r.alias.toLowerCase().includes(term) ||
            formatAddressDisplay(r.address, r.port).toLowerCase().includes(term)
        )
      : robots;
    if (robotSortDir === "none") return matched;
    return [...matched].sort((a, b) => {
      const order = a.alias.localeCompare(b.alias, undefined, { numeric: true, sensitivity: "base" });
      return robotSortDir === "asc" ? order : -order;
    });
  }, [robots, robotSearch, robotSortDir]);

  const filteredTaskTypes = useMemo(() => {
    const term = taskTypeSearch.toLowerCase();
    if (!term) return taskTypes;
    return taskTypes.filter(
      (t) =>
        t.name.toLowerCase().includes(term) || t.type.toLowerCase().includes(term)
    );
  }, [taskTypes, taskTypeSearch]);

  const filteredArtifacts = useMemo(() => {
    const term = artifactSearch.toLowerCase();
    if (!term) return artifacts;
    return artifacts.filter(
      (a) =>
        a.fileName.toLowerCase().includes(term) ||
        a.id.toLowerCase().includes(term) ||
        a.contentType.toLowerCase().includes(term)
    );
  }, [artifacts, artifactSearch]);

  const manualDeviceIdEnabled = selectedTaskType?.manualDeviceIdInput === true;

  const manualDeviceIds = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of manualDeviceIdsText.split("\n")) {
      const id = raw.trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
    return result;
  }, [manualDeviceIdsText]);

  const robotSelectionMode = selectedTaskType?.robotSelection.mode ?? "multiple";

  const allRobotsSelected =
    filteredRobots.length > 0 && filteredRobots.every((r) => selectedRobotIds.has(r.id));

  const toggleRobot = (robotId: string) => {
    if (robotSelectionMode === "single") {
      setSelectedRobotIds(new Set([robotId]));
      return;
    }
    const next = new Set(selectedRobotIds);
    if (next.has(robotId)) next.delete(robotId);
    else next.add(robotId);
    setSelectedRobotIds(next);
  };

  const toggleAllRobots = (checked: boolean) => {
    if (robotSelectionMode === "single") return;
    if (checked) {
      const allIds = new Set(selectedRobotIds);
      for (const r of filteredRobots) allIds.add(r.id);
      setSelectedRobotIds(allIds);
    } else {
      const removeIds = new Set(filteredRobots.map((r) => r.id));
      const next = new Set(selectedRobotIds);
      for (const id of removeIds) next.delete(id);
      setSelectedRobotIds(next);
    }
  };

  const cycleRobotSort = () =>
    setRobotSortDir((d) => (d === "none" ? "asc" : d === "asc" ? "desc" : "none"));

  const handleSelectTaskType = (tt: TaskTypeDefinition) => {
    setSelectedTaskType(tt);
    setSelectedRobotIds(new Set());
    setParams(
      Object.fromEntries(
        Object.entries(tt.params)
          .filter(([, desc]) => desc.defaultValue !== undefined)
          .map(([key, desc]) => [key, desc.defaultValue as string])
      )
    );
  };

  const thresholdParamsError = (): string | null => {
    if (selectedTaskType?.type !== "set-thresholds") return null;
    const keys = ["threshold1", "threshold2", "threshold3", "threshold4"];
    const values: number[] = [];
    for (let i = 0; i < keys.length; i += 1) {
      const raw = params[keys[i]];
      if (raw === undefined || raw === "") return `Threshold ${i + 1} is required.`;
      const value = Number(raw);
      if (!Number.isInteger(value)) return `Threshold ${i + 1} must be an integer.`;
      if (value < 0 || value > 100) return `Threshold ${i + 1} must be between 0 and 100.`;
      values.push(value);
    }
    if (!(values[1] < values[0] && values[0] < values[2] && values[2] < values[3])) {
      return "Thresholds must satisfy T2 < T1 < T3 < T4 (no equal values).";
    }
    return null;
  };

  const canNext = (): boolean => {
    switch (step) {
      case 1:
        return selectedTaskType !== null;
      case 2:
        return (
          selectedRobotIds.size > 0 ||
          (manualDeviceIdEnabled && manualDeviceIds.length > 0)
        );
      case 3:
        if (!selectedTaskType) return false;
        return (
          thresholdParamsError() === null &&
          Object.entries(selectedTaskType.params)
            .filter(([, desc]) => desc.required && isParamVisible(desc, params))
            .every(([key]) => !!params[key])
        );
      case 4:
        return true;
      default:
        return false;
    }
  };

  const handleNext = () => {
    setError(null);
    if (step < 4) setStep(step + 1);
  };

  const handleBack = () => {
    setError(null);
    if (step > 1) setStep(step - 1);
  };

  const handleSubmit = async () => {
    if (!selectedTaskType) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(
        Array.from(selectedRobotIds),
        manualDeviceIdEnabled ? manualDeviceIds : [],
        selectedTaskType,
        getSubmissionParams()
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const selectedTypeParams = selectedTaskType?.params ?? {};

  const handleParamChange = (paramKey: string, value: string) => {
    const next = { ...params, [paramKey]: value };
    const isController = Object.values(selectedTypeParams).some(
      (desc) => desc.visibleWhen?.param === paramKey
    );
    for (const [key, desc] of Object.entries(selectedTypeParams)) {
      if (isController && desc.visibleWhen?.param === paramKey) {
        next[key] = "";
      } else if (!isParamVisible(desc, next)) {
        next[key] = "";
      }
    }
    setParams(next);
  };

  const getSubmissionParams = (): Record<string, string> => {
    const result = { ...params };
    for (const [key, desc] of Object.entries(selectedTypeParams)) {
      if (desc.visibleWhen && result[key] === undefined) {
        result[key] = "";
      }
    }
    return result;
  };

  const renderStepContent = () => {
    switch (step) {
      case 1:
        return renderSelectTaskType();
      case 2:
        return renderSelectRobots();
      case 3:
        return renderConfigureParams();
      case 4:
        return renderConfirm();
      default:
        return null;
    }
  };

  const renderSelectTaskType = () => (
    <div>
      <p style={{ marginBottom: "1rem", color: textSecondary, fontSize: "0.875rem" }}>
        Choose the type of task to execute. The task type determines robot selection mode and required parameters.
      </p>
      <TextInput
        id="task-type-search"
        labelText=""
        hideLabel
        placeholder="Search task types..."
        value={taskTypeSearch}
        onChange={(e) => setTaskTypeSearch(e.target.value)}
        style={{ marginBottom: "0.75rem" }}
      />
      <div style={{ maxHeight: "300px", overflow: "auto" }}>
        {filteredTaskTypes.map((tt) => {
          const isSelected = selectedTaskType?.type === tt.type;
          return (
            <div
              key={tt.type}
              onClick={() => handleSelectTaskType(tt)}
              style={{
                display: "flex",
                alignItems: "center",
                padding: "0.75rem 1rem",
                marginBottom: "0.5rem",
                border: isSelected ? "2px solid #0f62fe" : `1px solid ${borderDefault}`,
                borderRadius: "4px",
                cursor: "pointer",
                background: isSelected ? bgCardSelected : bgCard,
              }}
            >
              <div
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: "50%",
                  border: isSelected ? "none" : `1px solid ${borderRadio}`,
                  background: isSelected ? "#0f62fe" : bgCard,
                  marginRight: "0.75rem",
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {isSelected && (
                  <div style={{ width: 6, height: 6, borderRadius: "50%", background: bgCard }} />
                )}
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>{tt.name}</div>
                <div style={{ color: textSecondary, fontSize: "0.8125rem", marginTop: "0.125rem" }}>
                  {tt.description}
                </div>
                <div style={{ color: textTertiary, fontSize: "0.75rem", marginTop: "0.125rem" }}>
                  Robot selection: {tt.robotSelection.mode === "single" ? "Single robot" : "Multiple robots"}
                </div>
              </div>
            </div>
          );
        })}
        {filteredTaskTypes.length === 0 && (
          <p style={{ color: textSecondary, padding: "2rem", textAlign: "center" }}>
            No task types match your search.
          </p>
        )}
      </div>
    </div>
  );

  const renderSelectRobots = () => {
    const mode = robotSelectionMode;
    const singleHint = mode === "single"
      ? "Select exactly one target robot for this task type."
      : manualDeviceIdEnabled
        ? "Select one or more target robots and/or enter Thing IDs manually below. At least one target is required."
        : "Select one or more target robots from the current solution. You must select at least one robot to proceed.";

    return (
      <div>
        <p style={{ marginBottom: "1rem", color: textSecondary, fontSize: "0.875rem" }}>
          {selectedTaskType?.robotSelection.description ?? singleHint}
        </p>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem" }}>
          <div style={{ flex: 1 }}>
            <TextInput
              id="robot-search-modal"
              labelText=""
              hideLabel
              placeholder="Search robots..."
              value={robotSearch}
              onChange={(e) => setRobotSearch(e.target.value)}
            />
          </div>
          <Button
            kind={robotSortDir === "none" ? "tertiary" : "primary"}
            size="sm"
            renderIcon={
              robotSortDir === "desc"
                ? SortDescending
                : robotSortDir === "asc"
                  ? SortAscending
                  : ArrowsVertical
            }
            onClick={cycleRobotSort}
          >
            {robotSortDir === "none" ? "Sort" : robotSortDir === "asc" ? "Alias A-Z" : "Alias Z-A"}
          </Button>
        </div>
        {robotsLoading ? (
          <InlineLoading description="Loading robots..." />
        ) : filteredRobots.length === 0 ? (
          <p style={{ color: textSecondary, padding: "2rem", textAlign: "center" }}>
            No robots found. Add robots to this solution first.
          </p>
        ) : (
          <>
            {mode === "multiple" && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "0.5rem 0",
                  borderBottom: `1px solid ${borderLight}`,
                  background: bgHeader,
                }}
              >
                <div style={{ width: 36, display: "flex", justifyContent: "center" }}>
                  <input
                    type="checkbox"
                    checked={allRobotsSelected}
                    onChange={(e) => toggleAllRobots(e.target.checked)}
                    aria-label="Select all robots"
                  />
                </div>
                <span style={{ fontSize: "0.75rem", fontWeight: 600, color: textSecondary }}>
                  Select All
                </span>
              </div>
            )}
            <div style={{ maxHeight: "240px", overflow: "auto" }}>
              {filteredRobots.map((robot, i) => (
                <div
                  key={robot.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    padding: "0.6rem 0",
                    borderBottom: `1px solid ${borderRow}`,
                    background: i % 2 === 0 ? bgRowEven : bgRowOdd,
                  }}
                >
                  <div style={{ width: 36, display: "flex", justifyContent: "center" }}>
                    {mode === "multiple" ? (
                      <input
                        type="checkbox"
                        checked={selectedRobotIds.has(robot.id)}
                        onChange={() => toggleRobot(robot.id)}
                        aria-label={`Select ${robot.alias}`}
                      />
                    ) : (
                      <input
                        type="radio"
                        name="robot-selection"
                        checked={selectedRobotIds.has(robot.id)}
                        onChange={() => toggleRobot(robot.id)}
                        aria-label={`Select ${robot.alias}`}
                      />
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontWeight: 500, fontSize: "0.875rem" }}>{robot.alias}</span>
                    <span style={{ marginLeft: "1rem", color: textSecondary, fontSize: "0.8125rem" }}>
                      {formatAddressDisplay(robot.address, robot.port)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <p style={{ marginTop: "0.75rem", color: textSecondary, fontSize: "0.875rem" }}>
              {selectedRobotIds.size} robot{selectedRobotIds.size !== 1 ? "s" : ""} selected
            </p>
          </>
        )}
        {manualDeviceIdEnabled && (
          <div
            style={{
              marginTop: "1.5rem",
              paddingTop: "1rem",
              borderTop: `1px solid ${borderLight}`,
            }}
          >
            <TextArea
              id="manual-device-ids"
              labelText="Thing IDs"
              helperText="Optional. Enter one robot Thing ID per line. These targets are collected directly without an SSH query."
              placeholder={"thing-id-1\nthing-id-2"}
              rows={4}
              value={manualDeviceIdsText}
              onChange={(e) => setManualDeviceIdsText(e.target.value)}
            />
            {manualDeviceIds.length > 0 && (
              <p style={{ marginTop: "0.5rem", color: textSecondary, fontSize: "0.8125rem" }}>
                {manualDeviceIds.length} Thing ID{manualDeviceIds.length !== 1 ? "s" : ""} entered
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderConfigureParams = () => (
    <div>
      <p style={{ marginBottom: "0.5rem", color: textSecondary, fontSize: "0.875rem" }}>
        Parameters are rendered dynamically based on the selected task type.
      </p>
      <p style={{ marginBottom: "1rem", fontWeight: 500, fontSize: "0.875rem" }}>
        Task: {selectedTaskType?.name}
      </p>
      {Object.entries(selectedTypeParams)
        .filter(([, paramDesc]) => isParamVisible(paramDesc, params))
        .map(([paramKey, paramDesc]) => (
        <div key={paramKey} style={{ marginBottom: "1.5rem" }}>
          {paramDesc.type !== "checkbox" && (
            <p style={{ marginBottom: "0.5rem", fontSize: "0.875rem", fontWeight: 500 }}>
              {paramDesc.label}
              {paramDesc.required && <span style={{ color: "#fa4d56", marginLeft: "0.25rem" }}>*</span>}
            </p>
          )}
          {paramDesc.description && paramDesc.type !== "checkbox" && (
            <p style={{ marginBottom: "0.5rem", color: textSecondary, fontSize: "0.8125rem" }}>
              {paramDesc.description}
            </p>
          )}
          {paramDesc.type === "artifact" && (
            <div>
              <TextInput
                id={`artifact-search-${paramKey}`}
                labelText=""
                hideLabel
                placeholder="Search artifacts..."
                value={artifactSearch}
                onChange={(e) => setArtifactSearch(e.target.value)}
                style={{ marginBottom: "0.5rem" }}
              />
              {artifactsLoading ? (
                <InlineLoading description="Loading artifacts..." />
              ) : (
                <div style={{ maxHeight: "180px", overflow: "auto", border: `1px solid ${borderLight}` }}>
                  {filteredArtifacts.map((a, i) => {
                    const isSelected = params[paramKey] === a.id;
                    return (
                      <div
                        key={a.id}
                        onClick={() => setParams({ ...params, [paramKey]: a.id })}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          padding: "0.6rem 0.75rem",
                          cursor: "pointer",
                          background: isSelected ? bgCardSelected : i % 2 === 0 ? bgRowEven : bgRowOdd,
                          borderBottom: `1px solid ${borderRow}`,
                        }}
                      >
                        <div
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: "50%",
                            border: isSelected ? "5px solid #0f62fe" : `1px solid ${borderRadio}`,
                            marginRight: "0.75rem",
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1 }}>
                          <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>{a.fileName}</span>
                        </div>
                        <span style={{ color: textSecondary, fontSize: "0.75rem", marginRight: "1rem" }}>
                          {a.contentType}
                        </span>
                        <span style={{ color: textSecondary, fontSize: "0.75rem", marginRight: "1rem" }}>
                          {formatFileSize(a.size)}
                        </span>
                        <span style={{ color: textSecondary, fontSize: "0.75rem" }}>
                          {new Date(a.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    );
                  })}
                  {filteredArtifacts.length === 0 && !artifactsLoading && (
                    <p style={{ padding: "1.5rem", textAlign: "center", color: textSecondary, fontSize: "0.875rem" }}>
                      No artifacts found. Upload artifacts in the Artifact Manager first.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {paramDesc.type === "text" && (
            <TextInput
              id={`param-${paramKey}`}
              labelText=""
              hideLabel
              placeholder={`Enter ${paramDesc.label.toLowerCase()}...`}
              value={params[paramKey] ?? ""}
              onChange={(e) => handleParamChange(paramKey, e.target.value)}
            />
          )}
          {paramDesc.type === "password" && (
            <TextInput
              id={`param-${paramKey}`}
              labelText=""
              hideLabel
              type="password"
              autoComplete="new-password"
              placeholder={`Enter ${paramDesc.label.toLowerCase()}...`}
              value={params[paramKey] ?? ""}
              onChange={(e) => handleParamChange(paramKey, e.target.value)}
            />
          )}
          {paramDesc.type === "number" && (
            <TextInput
              id={`param-${paramKey}`}
              labelText=""
              hideLabel
              type="number"
              placeholder={`Enter ${paramDesc.label.toLowerCase()}...`}
              value={params[paramKey] ?? ""}
              onChange={(e) => handleParamChange(paramKey, e.target.value)}
            />
          )}
          {paramDesc.type === "select" && (
            <Select
              id={`param-${paramKey}`}
              labelText=""
              hideLabel
              noLabel
              value={params[paramKey] ?? ""}
              onChange={(e) => handleParamChange(paramKey, e.target.value)}
            >
              <SelectItem value="" text={`Select ${paramDesc.label.toLowerCase()}...`} />
              {(paramDesc.options ?? []).map((opt) => {
                const option = getTaskParamOption(opt);
                return (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    text={option.label}
                  />
                );
              })}
            </Select>
          )}
          {paramDesc.type === "multiselect" && (
            <div style={{ maxHeight: "200px", overflow: "auto", border: `1px solid ${borderLight}` }}>
              {(paramDesc.options ?? []).map((opt) => {
                const option = getTaskParamOption(opt);
                const selectedValues = (params[paramKey] ?? "")
                  .split(",")
                  .filter(Boolean);
                const isSelected = selectedValues.includes(option.value);
                return (
                  <div
                    key={option.value}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      padding: "0.5rem 0.75rem",
                      borderBottom: `1px solid ${borderRow}`,
                      cursor: "pointer",
                    }}
                    onClick={() => {
                      const next = new Set(selectedValues);
                      if (next.has(option.value)) next.delete(option.value);
                      else next.add(option.value);
                      setParams({ ...params, [paramKey]: Array.from(next).join(",") });
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      style={{ marginRight: "0.75rem" }}
                      aria-label={`Select process ${option.label}`}
                    />
                    <span style={{ fontSize: "0.875rem" }}>{option.label}</span>
                  </div>
                );
              })}
              {params[paramKey] && (
                <p style={{ padding: "0.5rem 0.75rem", color: textSecondary, fontSize: "0.8125rem" }}>
                  {params[paramKey].split(",").filter(Boolean).length} selected
                </p>
              )}
            </div>
          )}
          {paramDesc.type === "checkbox" && (
            <Checkbox
              id={`param-${paramKey}`}
              labelText={paramDesc.label}
              checked={(params[paramKey] ?? paramDesc.defaultValue ?? "false") === "true"}
              onChange={(_, data) =>
                setParams({ ...params, [paramKey]: data.checked ? "true" : "false" })
              }
            />
          )}
          {paramDesc.description && paramDesc.type === "checkbox" && (
            <p style={{ marginTop: "0.5rem", color: textSecondary, fontSize: "0.8125rem" }}>
              {paramDesc.description}
            </p>
          )}
        </div>
      ))}
      {thresholdParamsError() && (
        <p data-testid="threshold-validation-error" style={{ color: "#fa4d56", fontSize: "0.875rem" }}>
          {thresholdParamsError()}
        </p>
      )}
    </div>
  );

  const renderConfirm = () => {
    const robotList = robots
      .filter((r) => selectedRobotIds.has(r.id))
      .map((r) => r.alias)
      .join(", ");

    const paramSummary = Object.entries(selectedTypeParams)
      .filter(([, paramDesc]) => isParamVisible(paramDesc, params))
      .map(([paramKey, paramDesc]) => {
        let value = params[paramKey] ?? paramDesc.defaultValue ?? "(not set)";
        if (paramDesc.type === "checkbox") {
          value = value === "true" ? "Yes" : "No";
        }
        if (paramDesc.type === "select") {
          const option = (paramDesc.options ?? [])
            .map(getTaskParamOption)
            .find((opt) => opt.value === value);
          if (option) {
            value = option.label;
          }
        }
        if (paramDesc.type === "password") {
          value = value ? "••••••••" : "(not set)";
        }
        if (paramDesc.type === "artifact" && params[paramKey]) {
          const art = artifacts.find((a) => a.id === params[paramKey]);
          if (art) value = `${art.fileName} (${formatFileSize(art.size)})`;
        }
        return { label: paramDesc.label, value };
      });

    return (
      <div>
        <p style={{ marginBottom: "1rem", color: textSecondary, fontSize: "0.875rem" }}>
          Review the task details before creating.
        </p>
        <div style={{ marginBottom: "1.5rem" }}>
          <div style={{ marginBottom: "0.75rem" }}>
            <span style={{ color: textSecondary, fontSize: "0.875rem" }}>Task Type: </span>
            <span style={{ fontWeight: 500, fontSize: "0.875rem" }}>{selectedTaskType?.name}</span>
          </div>
          <div style={{ marginBottom: "0.75rem" }}>
            <span style={{ color: textSecondary, fontSize: "0.875rem" }}>Target Robots: </span>
            <span style={{ fontWeight: 500, fontSize: "0.875rem" }}>{robotList || "(none)"}</span>
          </div>
          {manualDeviceIds.length > 0 && (
            <div style={{ marginBottom: "0.75rem" }}>
              <span style={{ color: textSecondary, fontSize: "0.875rem" }}>Manual Thing IDs: </span>
              <span style={{ fontWeight: 500, fontSize: "0.875rem" }}>{manualDeviceIds.join(", ")}</span>
            </div>
          )}
          {paramSummary.map(({ label, value }) => (
            <div key={label} style={{ marginBottom: "0.75rem" }}>
              <span style={{ color: textSecondary, fontSize: "0.875rem" }}>{label}: </span>
              <span style={{ fontWeight: 500, fontSize: "0.875rem" }}>{value}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <Modal
      open={open}
      modalHeading="Create Task"
      size="md"
      onRequestClose={handleClose}
      passiveModal={submitting}
      primaryButtonText={
        submitting ? "Creating..." : step < 4 ? "Next" : "Create"
      }
      secondaryButtonText={step > 1 ? "Back" : "Cancel"}
      onSecondarySubmit={step > 1 ? handleBack : handleClose}
      onRequestSubmit={
        step < 4
          ? () => handleNext()
          : () => handleSubmit()
      }
      primaryButtonDisabled={!canNext() || submitting}
    >
      <div style={{ marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "center", gap: "0.25rem" }}>
          {STEPS.map((s, i) => {
            const stepNum = i + 1;
            const isActive = stepNum <= step;
            const isCurrent = stepNum === step;
            return (
              <div key={s} style={{ display: "flex", alignItems: "center" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                  }}
                >
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: "50%",
                      background: isActive ? "#0f62fe" : stepInactive,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: bgCard,
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      border: isCurrent ? `2px solid ${stepBorder}` : "none",
                    }}
                  >
                    {stepNum}
                  </div>
                  <span
                    style={{
                      fontSize: "0.75rem",
                      fontWeight: isCurrent ? 600 : 400,
                      color: isActive ? textPrimary : textTertiary,
                    }}
                  >
                    {s}
                  </span>
                </div>
                {i < STEPS.length - 1 && (
                  <div
                    style={{
                      width: 40,
                      height: 1,
                      background: stepInactive,
                      margin: "0 0.5rem",
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <p style={{ color: "#fa4d56", fontSize: "0.875rem", marginBottom: "1rem" }}>{error}</p>
      )}

      <div key={step} className="step-fade">
        {renderStepContent()}
      </div>

      {step === 4 && (
        <p style={{ marginTop: "1rem", color: textSecondary, fontSize: "0.875rem" }}>
          Are you sure you want to create this task?
        </p>
      )}
    </Modal>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
