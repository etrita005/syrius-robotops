import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

interface PkgProcess extends NodeJS.Process {
  pkg?: {
    entrypoint?: string;
  };
}

export function resolveBackendRoot(): string {
  const pkg = (process as PkgProcess).pkg;
  if (pkg?.entrypoint) {
    return dirname(dirname(pkg.entrypoint));
  }

  const entry = process.argv[1];
  if (entry) {
    const entryDir = dirname(resolve(entry));
    const folder = basename(entryDir);
    if (folder === "src" || folder === "dist") {
      const candidate = dirname(entryDir);
      if (existsSync(join(candidate, "package.json"))) {
        return candidate;
      }
    }
  }

  return process.cwd();
}

export function resolveBackendPath(...segments: string[]): string {
  return join(resolveBackendRoot(), ...segments);
}
