import { createHash } from "node:crypto";

export const SSH_USERNAME = "developer";
export const SSH_PASSWORD = "developer";

export function getVisualizationSshHostVerifier(raw: string | undefined) {
  if (!raw?.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS must be a JSON object of SHA256 fingerprints.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.values(parsed).some((value) => typeof value !== "string" || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(value))) {
    throw new Error("ROBOTOPS_VISUALIZATION_SSH_HOST_KEYS must map host:port to an OpenSSH SHA256 fingerprint.");
  }
  const fingerprints = new Map(Object.entries(parsed));
  return (address: string, port: number, key: Buffer): boolean => {
    const host = address.includes(":") ? `[${address}]` : address;
    const fingerprint = createHash("sha256").update(key).digest("base64").replace(/=$/, "");
    return fingerprints.get(`${host}:${port}`) === `SHA256:${fingerprint}`;
  };
}
