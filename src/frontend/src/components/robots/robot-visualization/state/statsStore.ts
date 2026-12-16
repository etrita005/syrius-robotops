import type { TopicStats } from "../types/visualization";

interface MutableStats {
  received: number;
  decoded: number;
  decodeErrors: number;
  dropped: number;
  lastReceivedAt: number;
  lastSourceTimestamp?: number;
  lastBytes: number;
  detail?: string;
}

export interface StatsSnapshot extends TopicStats {
  topic: string;
}

export class StatsStore {
  private readonly stats = new Map<string, MutableStats>();
  private readonly snapshotCounts = new Map<string, number>();
  private lastSnapshotAt = Date.now();

  recordReceived(topic: string, bytes = 0, sourceTimestamp?: number): void {
    const entry = this.getOrCreate(topic);
    entry.received += 1;
    entry.lastReceivedAt = Date.now();
    entry.lastBytes = bytes;
    if (sourceTimestamp !== undefined) entry.lastSourceTimestamp = sourceTimestamp;
  }

  recordDecoded(topic: string, detail?: string): void {
    const entry = this.getOrCreate(topic);
    entry.decoded += 1;
    if (detail) entry.detail = detail;
  }

  recordError(topic: string): void {
    this.getOrCreate(topic).decodeErrors += 1;
  }

  recordDropped(topic: string): void {
    this.getOrCreate(topic).dropped += 1;
  }

  reset(): void {
    this.stats.clear();
    this.snapshotCounts.clear();
    this.lastSnapshotAt = Date.now();
  }

  snapshot(now = Date.now()): StatsSnapshot[] {
    const elapsedSeconds = Math.max((now - this.lastSnapshotAt) / 1000, 1e-6);
    const result: StatsSnapshot[] = [];
    for (const [topic, entry] of this.stats) {
      const previous = this.snapshotCounts.get(topic) ?? 0;
      const rateHz = (entry.received - previous) / elapsedSeconds;
      this.snapshotCounts.set(topic, entry.received);
      result.push({ topic, ...entry, rateHz });
    }
    this.lastSnapshotAt = now;
    return result;
  }

  private getOrCreate(topic: string): MutableStats {
    let entry = this.stats.get(topic);
    if (!entry) {
      entry = {
        received: 0,
        decoded: 0,
        decodeErrors: 0,
        dropped: 0,
        lastReceivedAt: 0,
        lastBytes: 0,
      };
      this.stats.set(topic, entry);
    }
    return entry;
  }
}

export const statsStore = new StatsStore();
