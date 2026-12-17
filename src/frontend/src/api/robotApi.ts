import { get, post, del, put } from "./client.js";
import {
  subscribeMemStoreKey as subscribeSharedMemStoreKey,
  type MemStoreSseEventData,
} from "./sseClient.js";
import {
  StoredRobotData,
  CreateRobotInput,
  RobotWithBasicInfoResponse,
} from "../types/robot.js";

const ROBOT_MEMSTORE_KEY_PREFIX = "robot:";
const API_BASE = "/api";

export function buildRobotMemStoreKey(solutionId: string, robotId: string): string {
  return `${ROBOT_MEMSTORE_KEY_PREFIX}${solutionId}/${robotId}`;
}

export function buildRobotSoftwareMemStoreKey(solutionId: string, robotId: string): string {
  return `${buildRobotMemStoreKey(solutionId, robotId)}/sw`;
}

export async function listRobots(solutionId: string): Promise<StoredRobotData[]> {
  return get<StoredRobotData[]>(`/solutions/${solutionId}/robots`);
}

export async function fetchRobotsInfo(solutionId: string): Promise<RobotWithBasicInfoResponse[]> {
  return get<RobotWithBasicInfoResponse[]>(`/solutions/${solutionId}/robots/info`);
}

export async function fetchRobotInfo(solutionId: string, robotId: string, signal?: AbortSignal): Promise<RobotWithBasicInfoResponse> {
  return get<RobotWithBasicInfoResponse>(`/solutions/${solutionId}/robots/info/${robotId}`, { signal, cache: "no-store" });
}

export async function getRobot(solutionId: string, robotId: string, signal?: AbortSignal): Promise<StoredRobotData> {
  return get<StoredRobotData>(`/solutions/${solutionId}/robots/${robotId}`, { signal, cache: "no-store" });
}

export async function createRobot(solutionId: string, input: CreateRobotInput): Promise<StoredRobotData> {
  return post<StoredRobotData>(`/solutions/${solutionId}/robots`, input);
}

export async function updateRobot(
  solutionId: string,
  robotId: string,
  patch: Partial<Pick<StoredRobotData, "alias" | "address" | "port">>
): Promise<StoredRobotData> {
  return put<StoredRobotData>(`/solutions/${solutionId}/robots/${robotId}`, patch);
}

export async function deleteRobot(solutionId: string, robotId: string): Promise<void> {
  await del<{ ok: boolean }>(`/solutions/${solutionId}/robots/${robotId}`);
}

export type RobotPowerAction = "shutdown" | "reboot";

export async function sendRobotPowerAction(
  solutionId: string,
  robotId: string,
  action: RobotPowerAction
): Promise<void> {
  await post<{ ok: boolean }>(`/solutions/${solutionId}/robots/${robotId}/power`, { action });
}

export interface MemStoreCacheDetail {
  key: string;
  value: unknown;
  properties: Record<string, unknown>;
}

export async function getMemStoreValue(key: string): Promise<MemStoreCacheDetail | null> {
  try {
    const result = await get<MemStoreCacheDetail>(`/memstore/cache?key=${encodeURIComponent(key)}`);
    return result;
  } catch {
    return null;
  }
}

export async function getMemStoreCacheDetail(key: string): Promise<{
  key: string;
  value: unknown;
  hasValue: boolean;
  properties: Record<string, unknown>;
  context: Record<string, unknown>;
} | null> {
  try {
    const result = await get<{
      key: string;
      value: unknown;
      hasValue: boolean;
      properties: Record<string, unknown>;
      context: Record<string, unknown>;
    }>(`/memstore/cache/detail?key=${encodeURIComponent(key)}`);
    return result;
  } catch {
    return null;
  }
}

export async function memStoreCacheExists(key: string): Promise<boolean> {
  try {
    const result = await get<{ key: string; exists: boolean }>(`/memstore/cache/exists?key=${encodeURIComponent(key)}`);
    return result.exists;
  } catch {
    return false;
  }
}

export async function refreshMemStoreKey(key: string): Promise<boolean> {
  try {
    await post<{ success: boolean; key: string }>(`/memstore/cache/refresh?key=${encodeURIComponent(key)}`);
    return true;
  } catch {
    return false;
  }
}

export async function queryMemStoreCaches(properties?: Record<string, unknown>): Promise<{
  key: string;
  value: unknown;
  hasValue: boolean;
  properties: Record<string, unknown>;
}[]> {
  try {
    const result = await post<{
      caches: {
        key: string;
        value: unknown;
        hasValue: boolean;
        properties: Record<string, unknown>;
      }[];
    }>("/memstore/caches/query", { properties });
    return result.caches;
  } catch {
    return [];
  }
}

export function subscribeMemStoreKey(
  key: string,
  onData: (data: MemStoreSseEventData) => void,
  onOpen?: () => void,
): () => void {
  return subscribeSharedMemStoreKey(key, onData, onOpen);
}

export interface RobotCsvImportedRow {
  row: number;
  robot: StoredRobotData;
}

export interface RobotCsvSkippedRow {
  row: number;
  code: string;
  message: string;
}

export interface RobotCsvImportResult {
  ok: true;
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  imported: RobotCsvImportedRow[];
  skipped: RobotCsvSkippedRow[];
}

async function readCsvError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown; error?: unknown };
    if (typeof body.message === "string") return body.message;
    if (typeof body.error === "string") return body.error;
  } catch {
    // Response body is not JSON.
  }
  return `HTTP ${response.status}`;
}

export async function fetchRobotCsvTemplate(
  solutionId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await fetch(`${API_BASE}/solutions/${solutionId}/robots/csv-template`, { signal });
  if (!response.ok) throw new Error(await readCsvError(response));
  return response.blob();
}

export async function exportRobotsCsv(
  solutionId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await fetch(`${API_BASE}/solutions/${solutionId}/robots/export`, { signal });
  if (!response.ok) throw new Error(await readCsvError(response));
  return response.blob();
}

export async function importRobotsCsv(
  solutionId: string,
  file: File,
  signal?: AbortSignal
): Promise<RobotCsvImportResult> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${API_BASE}/solutions/${solutionId}/robots/import`, {
    method: "POST",
    body: formData,
    signal,
  });
  if (!response.ok) throw new Error(await readCsvError(response));
  return (await response.json()) as RobotCsvImportResult;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
