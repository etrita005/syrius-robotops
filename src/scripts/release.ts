import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, rename, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { targets } from "./release-targets.js";

type Target = (typeof targets)[number];

// Only remove known pkg outputs. A nonempty directory may hold unrelated files.
export async function clearPackageOutputs(directory: string) {
  const stat = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!stat) return;
  if (!stat.isDirectory()) throw new Error(`Expected a staging directory: ${directory}`);
  for (const { raw } of targets) await rm(join(directory, raw), { force: true });
  await rmdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
  });
}

export function checkExecutable({ raw }: Target, data: Buffer) {
  const arm = raw.endsWith("-arm64");
  const invalid = () => new Error(`Wrong platform or invalid executable: ${raw}`);
  if (data.length < 64) throw invalid();
  if (raw.endsWith(".exe")) {
    const offset = data.readUInt32LE(60);
    if (
      data.readUInt16LE(0) !== 0x5a4d ||
      offset + 26 > data.length ||
      data.readUInt32LE(offset) !== 0x4550 ||
      data.readUInt16LE(offset + 4) !== 0x8664 ||
      data.readUInt16LE(offset + 24) !== 0x20b
    )
      throw invalid();
  } else if (raw.includes("-macos-")) {
    if (data.readUInt32LE(0) !== 0xfeedfacf || data.readUInt32LE(4) !== (arm ? 0x100000c : 0x1000007))
      throw invalid();
    // pkg can exit successfully after a failed codesign/ldid invocation.
    for (let i = 0, p = 32; i < data.readUInt32LE(16); i++) {
      const size = data.readUInt32LE(p + 4);
      if (size < 8 || p + size > data.length) throw invalid();
      if (data.readUInt32LE(p) === 0x1d) {
        const offset = data.readUInt32LE(p + 8);
        const length = data.readUInt32LE(p + 12);
        if (length >= 12 && offset + length === data.length && data.readUInt32BE(offset) === 0xfade0cc0)
          return;
      }
      p += size;
    }
    throw new Error(`Missing macOS signature: ${raw}. Run pkg with codesign or ldid on PATH.`);
  } else {
    if (
      data.readUInt32BE(0) !== 0x7f454c46 ||
      data[4] !== 2 ||
      data[5] !== 1 ||
      data.readUInt16LE(18) !== (arm ? 183 : 62)
    )
      throw invalid();
    const offset = Number(data.readBigUInt64LE(32));
    const size = data.readUInt16LE(54);
    const count = data.readUInt16LE(56);
    if (!count || size < 56 || offset + count * size > data.length) throw invalid();
    let dynamic = false;
    for (let i = 0; i < count; i++) dynamic ||= data.readUInt32LE(offset + i * size) === 3;
    if (dynamic === raw.includes("-linuxstatic-")) throw invalid();
  }
}

export async function loadAssets(backend: string) {
  const root = join(backend, "dist-static");
  const manifest = await readFile(join(root, "asset-manifest.json"));
  const { files } = JSON.parse(manifest.toString()) as { files: { path: string; sha256: string }[] };
  if (!files.some((file) => file.path === "index.html")) throw new Error("Missing frontend entry point");
  const assets = new Map([
    ["asset-manifest.json", manifest],
    ["mapping-tools.zip", await readFile(join(backend, "res", "mapping-tools.zip"))],
  ]);
  for (const { path, sha256 } of files) {
    const file = await readFile(join(root, path));
    if (createHash("sha256").update(file).digest("hex") !== sha256) throw new Error(`Stale asset: ${path}`);
    assets.set(path, file);
  }
  return Array.from(assets, ([name, bytes]) => ({ name, bytes, gzip: gzipSync(bytes) }));
}

export function checkAssets(raw: string, data: Buffer, assets: Awaited<ReturnType<typeof loadAssets>>) {
  const compressed = !data.includes(assets[0].bytes);
  for (const asset of assets) {
    if (!data.includes(compressed ? asset.gzip : asset.bytes))
      throw new Error(`${raw} missing current asset: ${asset.name}`);
  }
}

// Keep runtime configuration, logs and data in place. Replace the checksum list last.
export async function publish(staging: string, delivery: string, names: string[]) {
  await mkdir(delivery, { recursive: true });
  const backup = join(staging, "previous");
  await mkdir(backup);
  const previous = new Set<string>();
  for (const name of names) {
    const path = join(delivery, name);
    const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!stat) continue;
    if (!stat.isFile()) throw new Error(`Cannot replace non-file: ${path}`);
    await copyFile(path, join(backup, name));
    previous.add(name);
  }
  const changed: string[] = [];
  try {
    for (const name of names) {
      await rename(join(staging, name), join(delivery, name));
      changed.push(name);
    }
  } catch (error) {
    const failures: unknown[] = [];
    for (const name of changed.reverse()) {
      const path = join(delivery, name);
      try {
        if (previous.has(name)) await rename(join(backup, name), path);
        else await rm(path);
      } catch (cause) {
        failures.push(cause);
      }
    }
    if (failures.length)
      throw new AggregateError([error, ...failures], `Rollback incomplete. Recover files from ${backup}`);
    throw error;
  }
}
