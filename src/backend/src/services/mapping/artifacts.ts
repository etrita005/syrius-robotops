import { createHash } from "node:crypto";
import { readFile, rename, rm } from "node:fs/promises";
import { PNG } from "pngjs";
import AdmZip from "adm-zip";
import { type Kind, type Stamp, maxBytes, MappingError } from "./model.js";

export function digest(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

export function verify(kind: Kind, data: Buffer) {
  if (!data.length || data.length > maxBytes[kind]) throw new Error("Invalid file size");
  if (kind === "png") {
    const w = data.readUInt32BE(16),
      h = data.readUInt32BE(20);
    if (!w || !h || w * h > 32 * 1024 ** 2 || data[28] !== 0) throw new Error("Invalid dimensions");
    const image = PNG.sync.read(data, { checkCRC: true });
    return { width: image.width, height: image.height };
  }
  const entries = new AdmZip(data).getEntries();
  if (!entries.length || entries.length > 10000) throw new Error("Invalid archive");
  let total = 0;
  const names = new Set<string>();
  for (const item of entries) {
    const name = item.entryName.replace(/^\.\//, "");
    const size = item.header.size;
    total += size;
    if (
      !/^sketch_[^/]+\//.test(name) ||
      /[\\\0]/.test(name) ||
      name.split("/").includes("..") ||
      names.has(name) ||
      ((item.attr >>> 16) & 0xf000) === 0xa000 ||
      size > maxBytes.zip ||
      total > 512 * 1024 ** 2
    )
      throw new Error("Invalid sketch entry");
    names.add(name);
    if (size && item.getData().length !== size) throw new Error("Corrupt sketch");
  }
  if (!total) throw new Error("Empty sketch");
  return {};
}

export async function receive(
  kind: Kind,
  expected: Stamp,
  path: string,
  download: (part: string) => Promise<void>,
) {
  const part = path + ".part";
  try {
    await download(part);
    const bytes = await readFile(part);
    if (bytes.length !== expected.bytes || digest(bytes) !== expected.hash)
      throw new Error("Invalid transfer");
    const details = verify(kind, bytes);
    await rename(part, path);
    return details;
  } catch (error) {
    await rm(part, { force: true });
    if (error instanceof MappingError) throw error;
    throw new MappingError("Transfer or integrity check failed. Check the file and retry.");
  }
}
