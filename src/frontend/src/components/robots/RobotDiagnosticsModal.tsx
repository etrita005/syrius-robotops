import { useEffect, useRef, useState } from "react";
import { Button, Modal, Tab, TabList, TabPanel, TabPanels, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TextInput } from "@carbon/react";
import type { RobotDefinition } from "../../types/robot.js";
import { collectFrame, defaultLaserFilterInputs, emptyWindow, expectedSensors, instanceIds, laserTopics, SENSOR_TOPICS, sensorTopics } from "./robotDiagnostics.js";
import type { LaserFilters, LaserTopic } from "./robotDiagnostics.js";

const statusLabels = {
  idle: "Not started",
  connecting: "Connecting",
  collecting: "Collecting",
  stopped: "Stopped (last completed results retained)",
};

const filterFields = {
  minRange: "Min Range (m)",
  minIntensity: "Excluded Intensity Min",
  maxIntensity: "Excluded Intensity Max",
};

const filterKeys = Object.keys(filterFields) as (keyof typeof filterFields)[];

function filterNumber(input: string) {
  return input.trim() === "" ? NaN : Number(input);
}

function readFilter(inputs: typeof defaultLaserFilterInputs[LaserTopic]) {
  const minRange = filterNumber(inputs.minRange);
  const min = filterNumber(inputs.minIntensity);
  const max = filterNumber(inputs.maxIntensity);
  const intensityEnabled = inputs.minIntensity.trim() !== "" || inputs.maxIntensity.trim() !== "";
  const errors = {
    minRange: Number.isFinite(minRange) && minRange >= 0 ? undefined : "Enter a non-negative finite range.",
    minIntensity: intensityEnabled && !Number.isFinite(min) ? "Enter a finite minimum or leave both fields blank." : undefined,
    maxIntensity: intensityEnabled && !Number.isFinite(max) ? "Enter a finite maximum or leave both fields blank."
      : min > max ? "Maximum must be at least the minimum." : undefined,
  };
  return { filter: { minRange, excludedIntensity: intensityEnabled ? { min, max } : undefined }, errors };
}

export default function RobotDiagnosticsModal({ robot, onClose }: { robot: RobotDefinition; onClose: () => void }) {
  const [period, setPeriod] = useState("1");
  const [filterInputs, setFilterInputs] = useState(defaultLaserFilterInputs);
  const [status, setStatus] = useState<keyof typeof statusLabels>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState(() => ({ window: emptyWindow(), ids: emptyIds() }));
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const periodMs = Number(period) * 1000;
  const validPeriod = periodMs >= 1 && periodMs <= 2_147_483_647;
  const settings = { sensors_laser: readFilter(filterInputs.sensors_laser), sensors_line_laser: readFilter(filterInputs.sensors_line_laser) };
  const validFilters = laserTopics.every((topic) => filterKeys.every((key) => !settings[topic].errors[key]));
  const active = status === "connecting" || status === "collecting";
  const expected = expectedSensors(robot.model);
  const thingId = robot.thingsId?.trim();
  const heading = `Diagnostics · ${robot.alias} · ${robot.address}${thingId && thingId !== "..." ? ` · ThingId: ${thingId}` : ""}`;

  function start() {
    if (cleanup.current || !validPeriod || !validFilters) return;
    const filters: LaserFilters = { sensors_laser: settings.sensors_laser.filter, sensors_line_laser: settings.sensors_line_laser.filter };
    setResult({ window: emptyWindow(), ids: emptyIds() });
    setError("");
    const host = robot.address.trim();
    let ws: WebSocket;
    try {
      if (!/^(?:[a-z\d.-]+|\[[a-f\d:.]+\])$/i.test(host)) throw new Error("Invalid robot address");
      ws = new WebSocket(`ws://${host}:10081`);
    } catch {
      setStatus("stopped");
      setError(`Unable to connect to robot ${host}:10081. Check the address, network, and WebSocket service.`);
      return;
    }

    setStatus("connecting");
    const observed = { sensors_laser: new Set<number>(), sensors_line_laser: new Set<number>(), sensors_sonar: new Set<number>() };
    let current = emptyWindow();
    let deadline = 0;
    let timer = window.setTimeout(() => fail("Connection timeout"), 10_000);

    function dispose() {
      cleanup.current = null;
      window.clearTimeout(timer);
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      if (ws.readyState < WebSocket.CLOSING) ws.close();
    }
    cleanup.current = dispose;

    function fail(reason: string) {
      dispose();
      setStatus("stopped");
      setError(`${reason}: ${host}:10081. Check the network and WebSocket service, then start again.`);
    }

    function advance(now: number) {
      if (now < deadline) return;
      const periods = 1 + Math.floor((now - deadline) / periodMs);
      setResult({
        window: periods === 1 ? current : emptyWindow(),
        ids: { sensors_laser: [...observed.sensors_laser], sensors_line_laser: [...observed.sensors_line_laser], sensors_sonar: [...observed.sensors_sonar] },
      });
      current = emptyWindow();
      deadline += periods * periodMs;
    }

    function tick() {
      advance(performance.now());
      timer = window.setTimeout(tick, Math.max(1, Math.ceil(deadline - performance.now())));
    }

    ws.onopen = () => {
      window.clearTimeout(timer);
      try {
        for (const topic of sensorTopics) {
          ws.send(JSON.stringify({ op: "subscribe", topic, type: SENSOR_TOPICS[topic].type }));
        }
      } catch {
        fail("Subscription failed");
        return;
      }
      setStatus("collecting");
      deadline = performance.now() + periodMs;
      tick();
    };
    ws.onmessage = (event) => {
      if (!deadline || typeof event.data !== "string") return;
      advance(performance.now());
      collectFrame(current, observed, event.data, filters);
    };
    ws.onerror = () => fail("WebSocket connection failed");
    ws.onclose = () => fail("WebSocket disconnected");
  }

  return (
    <Modal open passiveModal size="lg" modalHeading={heading} onRequestClose={onClose} preventCloseOnClickOutside
      hasScrollingContent selectorPrimaryFocus="#diagnostics-period">
      <Tabs>
        <TabList aria-label="Diagnostic tools">
          <Tab>LiDAR / Sonar Obstacle Detection</Tab>
        </TabList>
        <TabPanels>
          <TabPanel style={{ paddingInline: 0 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "0.75rem", marginBottom: "1rem" }}>
              <div style={{ width: "10rem" }}>
                <TextInput id="diagnostics-period" labelText="Acquisition period (s)" type="number" min={0.001} max={2_147_483.647} step="any"
                  size="sm" value={period} disabled={active} invalid={!validPeriod} invalidText="Enter a period between 0.001 and 2147483.647 seconds"
                  onChange={(e) => setPeriod(e.target.value)} />
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "1.375rem" }}>
                <Button size="sm" disabled={active || !validPeriod || !validFilters} onClick={start}>Start</Button>
                <Button size="sm" kind="secondary" disabled={!active} onClick={() => {
                  cleanup.current?.();
                  setStatus("stopped");
                }}>Stop</Button>
              </div>
            </div>
            {error ? <p role="alert">{error}</p> : <p role="status">{statusLabels[status]}</p>}
            <p style={{ marginBlock: "0.5rem 1rem", overflowWrap: "anywhere" }}>
              Latest sensor data timestamp: {result.window.latestTimestamp === null ? "—" : result.window.latestTimestamp.toFixed(3)}
            </p>
            <p style={{ marginBottom: "0.75rem" }}>Leave both intensity limits blank to disable intensity filtering for that sensor type.</p>
            {laserTopics.map((topic) => (
              <fieldset key={topic} style={{ border: 0, padding: 0, minWidth: 0, margin: "0 0 1rem" }}>
                <legend style={{ marginBottom: "0.5rem" }}>{SENSOR_TOPICS[topic].label} filters</legend>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 11rem), 1fr))", gap: "0.75rem" }}>
                  {filterKeys.map((key) => {
                    const error = settings[topic].errors[key];
                    return <TextInput key={key} id={`diagnostics-${topic}-${key}`} labelText={filterFields[key]}
                      type="number" step="any" min={key === "minRange" ? 0 : undefined} size="sm" disabled={active}
                      value={filterInputs[topic][key]} invalid={!!error} invalidText={error}
                      onChange={(event) => {
                        const value = event.target.value;
                        setFilterInputs((previous) => ({ ...previous, [topic]: { ...previous[topic], [key]: value } }));
                      }} />;
                  })}
                </div>
              </fieldset>
            ))}
            <p style={{ marginBottom: "0.5rem" }}>Samples Received counts incoming samples before filtering.</p>
            <Table size="sm" aria-label="Sensor ranges">
              <TableHead><TableRow>
                <TableHeader>Sensor</TableHeader>
                <TableHeader>Min Range (m)</TableHeader>
                <TableHeader>Max Range (m)</TableHeader>
                <TableHeader>Samples Received</TableHeader>
              </TableRow></TableHead>
              {sensorTopics.map((topic) => {
                const ids = instanceIds(expected[topic], result.ids[topic]);
                if (!ids.length) return null;
                return (
                  <TableBody key={topic} aria-label={SENSOR_TOPICS[topic].label} aria-live="off">
                    <TableRow><TableHeader colSpan={4} scope="rowgroup">{SENSOR_TOPICS[topic].label} (expected {expected[topic]})</TableHeader></TableRow>
                    {ids.map((id) => {
                      const stats = result.window.samples[topic].get(id);
                      return <TableRow key={id}>
                        <TableCell>Instance {id}</TableCell>
                        <TableCell>{stats?.bounds?.min ?? "—"}</TableCell>
                        <TableCell>{stats?.bounds?.max ?? "—"}</TableCell>
                        <TableCell>{stats?.received ?? 0}</TableCell>
                      </TableRow>;
                    })}
                  </TableBody>
                );
              })}
            </Table>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Modal>
  );
}

function emptyIds() {
  return { sensors_laser: [] as number[], sensors_line_laser: [] as number[], sensors_sonar: [] as number[] };
}
