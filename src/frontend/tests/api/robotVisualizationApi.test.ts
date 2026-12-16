import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeVisualizationPage,
  createVisualizationSession,
  heartbeatVisualizationSession,
} from "../../src/api/robotVisualizationApi";
import { ApiError } from "../../src/api/client";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("robotVisualizationApi", () => {
  it("creates a session with pageInstanceId and returns the typed response", async () => {
    const payload = {
      sessionId: "session-1",
      transport: "SSH_TUNNEL",
      robot: {
        id: "robot-1",
        alias: "AGV-02",
        address: "192.168.1.102",
        sshPort: 10053,
        thingsId: null,
        webSocketPort: 10081,
      },
      webSocketUrl: "ws://127.0.0.1:10081",
      tunnel: {
        state: "READY",
        localHost: "127.0.0.1",
        localPort: 10081,
        remoteHost: "127.0.0.1",
        remotePort: 10081,
        heartbeatIntervalMs: 10000,
        leaseTimeoutMs: 90000,
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    const result = await createVisualizationSession("sol 1", "robot/1", "page-id", controller.signal);

    expect(result).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/solutions/sol%201/robots/robot%2F1/visualization/session",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ pageInstanceId: "page-id" }),
        signal: controller.signal,
      })
    );
  });

  it("sends the page ID and signal with a heartbeat and surfaces a missing session", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "VISUALIZATION_SESSION_NOT_FOUND",
          message: "Visualization session is unavailable or expired.",
        }),
        { status: 404 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { signal } = new AbortController();

    const heartbeat = heartbeatVisualizationSession("sol 1", "robot/1", "session/1", "page-id", signal);

    await expect(heartbeat).rejects.toBeInstanceOf(ApiError);
    await expect(heartbeat).rejects.toMatchObject({
      name: "ApiError",
      status: 404,
      code: "VISUALIZATION_SESSION_NOT_FOUND",
      message: "Visualization session is unavailable or expired.",
      detail: "Visualization session is unavailable or expired.",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/solutions/sol%201/robots/robot%2F1/visualization/session/session%2F1/heartbeat",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ pageInstanceId: "page-id" }) })
    );
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(signal);
  });

  it("closes a page by ID with a same-origin keepalive POST or Beacon", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const beacon = vi.fn<(url: string, data: Blob) => boolean>().mockReturnValueOnce(true).mockReturnValue(false);
    vi.stubGlobal("navigator", { sendBeacon: beacon });
    const path = "/api/solutions/sol%201/robots/robot%2F1/visualization/session/close-page";
    const body = JSON.stringify({ pageInstanceId: "page-id" });
    const postOptions = expect.objectContaining({
      method: "POST", body, keepalive: true, signal: expect.any(AbortSignal),
    });

    await closeVisualizationPage("sol 1", "robot/1", "page-id");

    expect(beacon).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(path, postOptions);

    await closeVisualizationPage("sol 1", "robot/1", "page-id", true);

    expect(beacon).toHaveBeenCalledWith(path, expect.any(Blob));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, beaconBody] = beacon.mock.calls[0];
    expect(beaconBody.type).toBe("text/plain");
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(beaconBody);
    });
    expect(text).toBe(body);

    await closeVisualizationPage("sol 1", "robot/1", "page-id", true);

    expect(beacon).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(path, postOptions);
  });
});
