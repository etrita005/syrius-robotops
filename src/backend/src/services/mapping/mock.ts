import { writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import AdmZip from "adm-zip";
import { PNG } from "pngjs";
import {
  type Device,
  type Target,
  type Probe,
  type Job,
  type Progress,
  type Kind,
  type Stamp,
  endpoint,
  empty,
  MappingError,
} from "./model.js";
import { digest } from "./artifacts.js";

export function mapFixture() {
  const image = new PNG({ width: 480, height: 320 });
  for (let y = 0; y < 320; y++)
    for (let x = 0; x < 480; x++) {
      const outside = x < 16 || x >= 464 || y < 16 || y >= 304;
      const wall =
        x < 20 ||
        x >= 460 ||
        y < 20 ||
        y >= 300 ||
        (y < 200 && x > 220 && x < 225) ||
        (x < 150 && y > 140 && y < 145) ||
        (x > 300 && y > 215 && y < 220);
      const gray = outside ? 150 : wall ? 0 : 255;
      image.data.writeUInt32BE(gray * 0x01010100 + 255, (y * 480 + x) * 4);
    }
  return PNG.sync.write(image);
}

export class MockDevice implements Device {
  private devices = new Map<string, Probe>();
  private jobs = new Map<string, string>();
  private data = new Map<string, Buffer>();
  constructor(private delay = 450) {}
  current(t: Target) {
    const key = endpoint(t);
    if (!this.devices.has(key))
      this.devices.set(key, { vrs: "active", pid: 1234, state: 0, files: empty(), now: 0 });
    return this.devices.get(key)!;
  }
  async inspect(t: Target, job?: Job) {
    const p = this.current(t);
    return structuredClone({
      ...p,
      receipt: job && this.jobs.get(endpoint(t)) === job.id ? p.receipt : undefined,
      now: Date.now() / 1000,
    });
  }
  async run(t: Target, j: Job, progress: Progress, dispatch: () => void) {
    dispatch();
    this.jobs.set(endpoint(t), j.id);
    const p = this.current(t);
    p.receipt = "running";
    progress("Waiting for the simulated device");
    await wait(this.delay);
    if (j.action === "prepare") {
      p.vrs = "inactive";
      if (p.state === 4) p.state = 0;
    }
    if (j.action === "start") p.state = 1;
    if (j.action === "stop") {
      p.state = 2;
      const zip = new AdmZip();
      zip.addFile("sketch_mock/map.png", mapFixture());
      for (const kind of ["png", "zip"] as const) {
        const data = kind === "png" ? mapFixture() : zip.toBuffer();
        const hash = digest(data);
        this.data.set(hash, data);
        p.files[kind] = { hash, bytes: data.length, inode: j.id, modified: String(Date.now() / 1000) };
      }
    }
    if (j.action === "restore") {
      if (j.restore) p.vrs = "active";
    }
    p.finishedAt = Date.now() / 1000;
    p.receipt = "ok";
  }
  async read(_t: Target, _kind: Kind, stamp: Stamp, path: string, progress: Progress) {
    const data = this.data.get(stamp.hash);
    if (!data) throw new MappingError("File expired");
    progress("Receiving file", 0, data.length);
    await wait(this.delay);
    await writeFile(path, data, { flag: "wx", mode: 0o600 });
    progress("Checking integrity", data.length, data.length);
  }
}
