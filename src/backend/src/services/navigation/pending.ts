import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { digest } from './points.js';
import type { Point } from './types.js';

export type Scope = { solutionId: string; robotId: string };
export type Pending = Scope & { deviceKey: string; behaviorId: string; taskId: string; target: Point; phase?: string };

// Never persist a route or resumable plan.
export class PendingStore {
  readonly records = new Map<string, Pending>();
  constructor(private readonly directory?: string) {
    if (!directory) return;
    mkdirSync(directory, { recursive: true });
    for (const file of readdirSync(directory)) {
      if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
      const record: Pending = JSON.parse(readFileSync(join(directory, file), 'utf8'));
      if (!record.behaviorId || !record.taskId || `${digest(record.deviceKey)}.json` !== file)
        throw new Error('Invalid pending navigation record');
      this.records.set(record.deviceKey, record);
    }
  }
  save(record: Pending) {
    if (this.records.has(record.deviceKey)) throw new Error('Unresolved behavior');
    if (this.directory) {
      const fd = openSync(join(this.directory, `${digest(record.deviceKey)}.json`), 'wx', 0o600);
      try {
        writeFileSync(fd, JSON.stringify(record));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
    this.records.set(record.deviceKey, record);
  }
  clear(deviceKey: string) {
    if (!this.records.has(deviceKey)) return;
    if (this.directory) unlinkSync(join(this.directory, `${digest(deviceKey)}.json`));
    this.records.delete(deviceKey);
  }
}
