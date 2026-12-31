import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { deliveryDir, packageStagingDir, releaseRoot, targets } from "./release-targets.js";
import { checkAssets, checkExecutable, clearPackageOutputs, publish } from "./release.js";

test("cleans only the six raw binaries and removes empty staging directories", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "studio-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const staging = join(root, ".robotops-studio-build");
  await clearPackageOutputs(staging);
  await mkdir(staging);
  for (const { raw } of targets) await writeFile(join(staging, raw), "staged");
  const extra = join(staging, "build.log");
  await writeFile(extra, "keep");
  await clearPackageOutputs(staging);
  for (const { raw } of targets) await assert.rejects(readFile(join(staging, raw)), { code: "ENOENT" });
  assert.equal(await readFile(extra, "utf8"), "keep");
  await rm(extra);
  await clearPackageOutputs(staging);
  await assert.rejects(stat(staging), { code: "ENOENT" });
  const delivery = join(root, "robotops-studio");
  await mkdir(delivery);
  const arm = join(delivery, targets[5].executable);
  await writeFile(arm, "current");
  await symlink(delivery, staging, "junction");
  await assert.rejects(clearPackageOutputs(staging), /Expected a staging directory/);
  assert.equal(await readFile(arm, "utf8"), "current");
});

test("the pkg configuration delivers six distinct targets to the canonical directory", async () => {
  const { pkg } = JSON.parse(await readFile(new URL("../backend/pkg.config.json", import.meta.url), "utf8"));
  assert.equal(deliveryDir, join(releaseRoot, "robotops-studio"));
  assert.equal(packageStagingDir, join(releaseRoot, ".robotops-studio-build"));
  assert.equal(pkg.outputPath, "../../release/.robotops-studio-build");
  assert.deepEqual(
    pkg.targets,
    targets.map(({ raw }) => raw.replace("robotops-studio-", "node24-").replace(".exe", "")),
  );
  assert.deepEqual(
    targets.map(({ executable }) => executable),
    [
      "robotops-studio-win.exe",
      "robotops-studio-macos",
      "robotops-studio-macos-arm64",
      "robotops-studio-linux",
      "robotops-studio-linuxstatic",
      "robotops-studio-linux-arm64",
    ],
  );
});

test("rejects truncated outputs, unsigned macOS and swapped Linux variants", () => {
  for (const target of targets) assert.throws(() => checkExecutable(target, Buffer.from("stale")));
  const mac = Buffer.alloc(64);
  mac.writeUInt32LE(0xfeedfacf);
  mac.writeUInt32LE(0x100000c, 4);
  assert.throws(() => checkExecutable(targets[2], mac), /signature/);
  const elf = Buffer.alloc(120);
  elf.writeUInt32BE(0x7f454c46);
  elf[4] = 2;
  elf[5] = 1;
  elf.writeUInt16LE(62, 18);
  elf.writeBigUInt64LE(64n, 32);
  elf.writeUInt16LE(56, 54);
  elf.writeUInt16LE(1, 56);
  checkExecutable(targets[4], elf);
  assert.throws(() => checkExecutable(targets[3], elf));
  elf.writeUInt32LE(3, 64);
  checkExecutable(targets[3], elf);
  assert.throws(() => checkExecutable(targets[4], elf));
  assert.throws(() => checkExecutable(targets[5], elf));
});

test("requires the current manifest and every asset in compressed and uncompressed binaries", () => {
  const assets = ["manifest", "frontend", "toolkit"].map((name) => {
    const bytes = Buffer.from(name);
    return { name, bytes, gzip: gzipSync(bytes) };
  });
  for (const key of ["bytes", "gzip"] as const) {
    const files = assets.map((asset) => asset[key]);
    checkAssets("app", Buffer.concat(files), assets);
    for (const missing of files) {
      assert.throws(() =>
        checkAssets("app", Buffer.concat(files.filter((file) => file !== missing)), assets),
      );
    }
  }
});

for (const fail of [false, true]) {
  test(
    fail ? "rolls back earlier replacements on a late failure" : "preserves runtime files during publication",
    async (t) => {
      const root = await mkdtemp(join(tmpdir(), "studio-publish-"));
      t.after(() => rm(root, { recursive: true, force: true }));
      const delivery = join(root, "delivery");
      const staging = join(root, "staging");
      await mkdir(delivery);
      await mkdir(staging);
      for (const name of ["config.json", "first", "checksums"]) await writeFile(join(delivery, name), "old");
      const names = ["first", "new", "checksums"];
      for (const name of names) {
        if (!fail || name !== "checksums") await writeFile(join(staging, name), "current");
      }
      const result = publish(staging, delivery, names);
      if (fail) await assert.rejects(result);
      else await result;
      const read = (name: string) => readFile(join(delivery, name), "utf8");
      assert.equal(await read("config.json"), "old");
      for (const name of ["first", "checksums"]) assert.equal(await read(name), fail ? "old" : "current");
      if (fail) await assert.rejects(read("new"), { code: "ENOENT" });
      else assert.equal(await read("new"), "current");
    },
  );
}
