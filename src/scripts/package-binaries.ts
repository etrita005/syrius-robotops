import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageStagingDir, targets } from "./release-targets.js";

const mode = process.env.PACKAGE_COMPRESS ?? "auto";
if (!["auto", "on", "off"].includes(mode)) throw new Error("Expected PACKAGE_COMPRESS=auto, on or off.");

async function build(compressed: boolean) {
  // A missing target must never be filled by a previous build.
  for (const { raw } of targets) await rm(join(packageStagingDir, raw), { force: true });
  const cli = fileURLToPath(new URL("../node_modules/@yao-pkg/pkg/lib-es5/bin.js", import.meta.url));
  // Compress the payload before pkg writes offsets and signs the Mach-O executables.
  execFileSync(
    process.execPath,
    [
      cli,
      "dist/index.js",
      "--config",
      "pkg.config.json",
      "--no-bytecode",
      "--public",
      "--public-packages",
      "*",
      "--no-native-build",
      "--compress",
      compressed ? "GZip" : "None",
    ],
    { cwd: fileURLToPath(new URL("../backend/", import.meta.url)), stdio: "inherit" },
  );
}

try {
  await build(mode !== "off");
} catch (error) {
  if (mode !== "auto") throw error;
  process.stderr.write("Compressed pkg build failed. Retrying all targets without compression.\n");
  await build(false);
}
