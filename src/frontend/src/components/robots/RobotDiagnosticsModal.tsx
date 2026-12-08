import { useEffect, useRef, useState } from "react";
import { Button, Modal, Tab, TabList, TabPanel, TabPanels, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TextInput } from "@carbon/react";
import type { RobotDefinition } from "../../types/robot.js";
import { collectFrame, emptyWindow, expectedSensors, instanceIds, SENSOR_TOPICS, sensorTopics } from "./robotDiagnostics.js";

const statusLabels = {
  idle: "Not started",
  connecting: "Connecting",
  collecting: "Collecting",
  stopped: "Stopped (last completed results retained)",
};

export default function RobotDiagnosticsModal({ robot, onClose }: { robot: RobotDefinition; onClose: () => void }) {
  const [period, setPeriod] = useState("1");
  const [status, setStatus] = useState<keyof typeof statusLabels>("idle");
  const [error, setError] = useState("");
  const [result, setResult] = useState(() => ({ window: emptyWindow(), ids: emptyIds() }));
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const periodMs = Number(period) * 1000;
  const validPeriod = periodMs >= 1 && periodMs <= 2_147_483_647;
  const active = status === "connecting" || status === "collecting";
  const expected = expectedSensors(robot.model);
  const thingId = robot.thingsId?.trim();
  const heading = `Diagnostics · ${robot.alias} · ${robot.address}${thingId && thingId !== "..." ? ` · ThingId: ${thingId}` : ""}`;

  function start() {
    if (cleanup.current || !validPeriod) return;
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
      collectFrame(current, observed, event.data);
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
                <Button size="sm" disabled={active || !validPeriod} onClick={start}>Start</Button>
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
            <Table size="sm" aria-label="Sensor ranges">
              <TableHead><TableRow>
                <TableHeader>Sensor</TableHeader>
                <TableHeader>Min Range (m)</TableHeader>
                <TableHeader>Max Range (m)</TableHeader>
              </TableRow></TableHead>
              {sensorTopics.map((topic) => {
                const ids = instanceIds(expected[topic], result.ids[topic]);
                if (!ids.length) return null;
                return (
                  <TableBody key={topic} aria-label={SENSOR_TOPICS[topic].label} aria-live="off">
                    <TableRow><TableHeader colSpan={3} scope="rowgroup">{SENSOR_TOPICS[topic].label} (expected {expected[topic]})</TableHeader></TableRow>
                    {ids.map((id) => {
                      const bounds = result.window.ranges[topic].get(id);
                      return <TableRow key={id}>
                        <TableCell>Instance {id}</TableCell>
                        <TableCell>{bounds?.min ?? "—"}</TableCell>
                        <TableCell>{bounds?.max ?? "—"}</TableCell>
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
