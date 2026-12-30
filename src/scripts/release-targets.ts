import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const releaseRoot = fileURLToPath(new URL("../../release/", import.meta.url));
export const packageStagingDir = resolve(releaseRoot, ".robotops-studio-build");
export const deliveryDir = resolve(releaseRoot, "robotops-studio");

export const targets = [
  { raw: "robotops-studio-win-x64.exe", executable: "robotops-studio-win.exe" },
  { raw: "robotops-studio-macos-x64", executable: "robotops-studio-macos" },
  { raw: "robotops-studio-macos-arm64", executable: "robotops-studio-macos-arm64" },
  { raw: "robotops-studio-linux-x64", executable: "robotops-studio-linux" },
  { raw: "robotops-studio-linuxstatic-x64", executable: "robotops-studio-linuxstatic" },
  { raw: "robotops-studio-linux-arm64", executable: "robotops-studio-linux-arm64" },
] as const;
