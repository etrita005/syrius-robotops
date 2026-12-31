import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deliveryDir, packageStagingDir, releaseRoot, targets } from "./release-targets.js";
import { checkAssets, checkExecutable, clearPackageOutputs, loadAssets, publish } from "./release.js";

const backend = fileURLToPath(new URL("../backend/", import.meta.url));
const checksumFile = "robotops-studio-binaries-SHA256SUMS.txt";
const platform =
  process.platform === "darwin" ? "macos" : process.platform === "win32" ? "win" : process.platform;
const native = `robotops-studio-${platform}-${process.arch}${platform === "win" ? ".exe" : ""}`;

async function main(): Promise<void> {
  const assets = await loadAssets(backend);
  await mkdir(releaseRoot, { recursive: true });
  const staging = await mkdtemp(join(releaseRoot, ".robotops-studio-delivery-"));
  let keepBackup = false;
  try {
    const checksums: string[] = [];
    for (const target of targets) {
      const { raw, executable } = target;
      const output = join(staging, executable);
      await copyFile(join(packageStagingDir, raw), output);
      await chmod(output, executable.endsWith(".exe") ? 0o644 : 0o755);
      const data = await readFile(output);
      checkExecutable(target, data);
      checkAssets(raw, data, assets);
      if (
        raw === native ||
        (process.platform === "linux" && process.arch === "x64" && raw.includes("-linuxstatic-"))
      ) {
        execFileSync(output, ["--health-check"], { cwd: staging, timeout: 30000, stdio: "inherit" });
      }
      checksums.push(`${createHash("sha256").update(data).digest("hex")}  ${executable}`);
    }
    await copyFile(join(backend, "config.example.json"), join(staging, "config.example.json"));
    await writeFile(join(staging, checksumFile), checksums.join("\n") + "\n");
    await publish(staging, deliveryDir, [
      ...targets.map(({ executable }) => executable),
      "config.example.json",
      checksumFile,
    ]);
    await clearPackageOutputs(packageStagingDir);
  } catch (error) {
    keepBackup = error instanceof AggregateError;
    throw error;
  } finally {
    if (!keepBackup) await rm(staging, { recursive: true, force: true });
  }
  process.stdout.write(`Published ${targets.length} executables to ${deliveryDir}\n`);
}

await main();
