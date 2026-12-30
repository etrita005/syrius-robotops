export const actions = ["prepare", "start", "stop", "preview", "download", "restore"] as const;
export type Action = (typeof actions)[number];
export type Change = Exclude<Action, "preview" | "download">;
export type Kind = "png" | "zip";
export type Target = {
  solutionId: string;
  robotId: string;
  address: string;
  port: number;
  identity?: string;
};
export type Stamp = { bytes: number; modified: string; inode: string; hash: string };
export type Files = Record<Kind, Stamp | null>;
export type Probe = {
  vrs: string;
  pid: number;
  state: number;
  files: Files;
  receipt?: string;
  finishedAt?: number;
  now: number;
};
export type Job = {
  id: string;
  action: Change;
  state: number;
  pid: number;
  restore: boolean;
  vrs: string;
  start?: { runId: string; before: Files; since: number };
};
export type Progress = (step: string, bytes?: number, total?: number) => void;
export interface Device {
  inspect(target: Target, job?: Job, lightweight?: boolean): Promise<Probe>;
  run(target: Target, job: Job, progress: Progress, dispatch: () => void): Promise<void>;
  validate?(target: Target, kind: Kind, stamp: Stamp): Promise<boolean>;
  read(target: Target, kind: Kind, stamp: Stamp, destination: string, progress: Progress): Promise<void>;
}
export class MappingError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 | 410 | 422 | 503 = 409,
  ) {
    super(message);
  }
}
export const scopeKey = (t: Target) => JSON.stringify([t.solutionId, t.robotId]);
export const endpoint = (t: Pick<Target, "address" | "port">) =>
  JSON.stringify([t.address.toLowerCase(), t.port]);
export const matches = (a: Target, b: Target) =>
  endpoint(a) === endpoint(b) || Boolean(a.identity && a.identity === b.identity);
export const maxBytes = { png: 64 * 1024 ** 2, zip: 256 * 1024 ** 2 };
export const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export const fresh = (old: Stamp | null, current: Stamp | null, since: number) =>
  !!current &&
  Number(current.modified) >= since &&
  (!old || (!!old.hash && (current.inode !== old.inode || current.hash !== old.hash)));
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const empty = (): Files => ({ png: null, zip: null });
export const problem = (e: unknown) =>
  e instanceof MappingError
    ? e.message
    : "Connection or file verification failed. Check status before continuing.";

export class JobRunning extends MappingError {
  constructor() {
    super("Device job still running. Waiting for the final receipt.");
  }
}
export class BeforeDispatch extends MappingError {}
