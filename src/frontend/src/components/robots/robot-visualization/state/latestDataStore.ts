import type { SampleStatus, TopicSample } from "../types/visualization";

type StoreListener = (topic: string, sample: TopicSample) => void;

export class LatestDataStore {
  private readonly samples = new Map<string, TopicSample>();
  private readonly listeners = new Set<StoreListener>();

  set(topic: string, value: unknown, sourceTimestamp?: number, bytes?: number): void {
    this.write({
      topic,
      value,
      status: "valid",
      receivedAt: Date.now(),
      sourceTimestamp,
      bytes,
    });
  }

  markWaiting(topic: string): void {
    this.write({
      topic,
      value: undefined,
      status: "waiting",
      receivedAt: Date.now(),
    });
  }

  markWaitingMany(topics: Iterable<string>): void {
    for (const topic of topics) this.markWaiting(topic);
  }

  markStaleAll(): void {
    for (const sample of this.samples.values()) {
      if (sample.status === "valid") {
        this.write({ ...sample, status: "stale" });
      }
    }
  }

  /**
   * @brief Hides a topic locally until the next accepted sample arrives.
   * @param[in] topic WebSocket topic to clear.
   * @note This never sends a command to the robot. The stored value is retained
   *       so the inspector keeps useful details, while subscribers can remove
   *       the rendered path immediately. A later set() restores valid status.
   */
  clearLocal(topic: string): void {
    const sample = this.samples.get(topic);
    if (!sample) {
      return;
    }
    this.write({ ...sample, status: "cleared", receivedAt: Date.now() });
  }

  clear(): void {
    const topics = [...this.samples.keys()];
    this.samples.clear();
    for (const topic of topics) {
      this.listeners.forEach((listener) => {
        listener(topic, {
          topic,
          value: undefined,
          status: "waiting",
          receivedAt: Date.now(),
        });
      });
    }
  }

  get(topic: string): TopicSample | undefined {
    const sample = this.samples.get(topic);
    return sample ? { ...sample } : undefined;
  }

  getStatus(topic: string, staleAfterMs?: number, now = Date.now()): SampleStatus {
    const sample = this.samples.get(topic);
    if (!sample) return "waiting";
    if (sample.status !== "valid") return sample.status;
    if (staleAfterMs && now - sample.receivedAt > staleAfterMs) return "stale";
    return "valid";
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private write(sample: TopicSample): void {
    this.samples.set(sample.topic, sample);
    this.listeners.forEach((listener) => {
      try {
        listener(sample.topic, { ...sample });
      } catch {
        // A broken visualization listener must not stop the data path.
      }
    });
  }
}

export const latestDataStore = new LatestDataStore();
