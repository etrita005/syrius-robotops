import { Client, type SFTPWrapper } from "ssh2";
import { createWriteStream, readFileSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import AdmZip from "adm-zip";
import { resolveBackendPath } from "../../runtime/backendPaths.js";
import { SSH_USERNAME, SSH_PASSWORD } from "../../config.js";
import { createLogger } from "../../logger/index.js";
import { digest } from "./artifacts.js";
import {
  type Device,
  type Target,
  type Job,
  type Progress,
  type Kind,
  type Stamp,
  MappingError,
  JobRunning,
  maxBytes,
  idPattern,
  same,
  BeforeDispatch,
} from "./model.js";

export const packageHash = "bb8f91a53403797cecbdf81e04832edd83c525b95578a48c83625a7d4032aa5a";
const root = ".robotops-mapping";
const version = root + "/" + packageHash;
const paths = { png: "/opt/cosmos/map/preview/PreviewMap.png", zip: "/opt/cosmos/map/preview/sketch.zip" };
const state =
  "busctl --system --auto-start=no --timeout=5 get-property com.syriusrobotics.picasso /com/syriusrobotics/picasso com.syriusrobotics.picasso MappingState";
const bus = "com.syriusrobotics.picasso";
const object = "/com/syriusrobotics/picasso";
const dbus = {
  start: `dbus-send --system --print-reply --dest=${bus} ${object} ${bus}.StartMapping`,
  stop: `dbus-send --system --print-reply --reply-timeout=900000 --dest=${bus} ${object} ${bus}.StopMapping`,
};
const vrs = "systemctl show -p ActiveState --value cosmos-vrs.service";
const pid = "systemctl show -p MainPID --value cosmos.nav2.perception.service";
const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
const shell = (cmd: string) => "bash -c " + quote('set -euo pipefail\numask 077\ncd "$HOME"\n' + cmd);
const receipt = (job: Job) => root + "/" + job.id + ".result";
export function toolsBundle(data = readFileSync(resolveBackendPath("res", "mapping-tools.zip"))) {
  if (digest(data) !== packageHash) throw new BeforeDispatch("Mapping tool integrity check failed.");
  return new AdmZip(data)
    .getEntries()
    .filter((e) => !e.isDirectory)
    .map((e) => {
      const name = e.entryName.slice("mapping/".length);
      if (
        !/^(?:(?:prepare|start|stop|status)_mapping\.sh|grpcurl_arm|BaseService\.proto|common\/util\/[a-z]+\.proto)$/.test(
          name,
        )
      )
        throw new BeforeDispatch("Unexpected tool.");
      const bytes = e.getData();
      return { name, bytes, hash: digest(bytes), executable: !name.endsWith(".proto") };
    });
}
// Only return known failures. The remote process may include sensitive data in stderr.
const failures: Record<number, string> = {
  40: "Mapping requires an ARM64 robot.",
  41: "A required mapping utility is missing. Check the robot image.",
  42: "Perception is not running. Check the perception service.",
  43: "Mapping needs 512 MiB free in the home directory, /mnt/sdcard and /opt/cosmos.",
  44: "Check access to the private mapping directory.",
  45: "Sudo authorization failed for VRS. Check service start and stop permissions.",
  46: "Sudo authorization failed for perception. Check service restart permissions.",
  47: "Sudo authorization failed for Picasso StartMapping.",
  48: "Sudo authorization failed for Picasso StopMapping.",
  49: "Mapping tools failed verification. Check the installed files and execution permissions.",
  50: "Another mapping operation holds the device lock. Check status.",
  51: "Perception check failed. Check access to the process and Picasso.",
  52: "Mapping preparation failed. Check device initialization and the VRS state.",
  53: "Picasso StartMapping was not confirmed. Check status before continuing.",
  54: "Picasso StopMapping was not confirmed. Check status and the saved files.",
  55: "VRS restoration was not confirmed. Check the service state.",
  56: "Picasso or VRS state changed. Check status.",
  57: "The robot needs setsid with --wait to keep mapping independent of SSH.",
  58: "Sudo authorization failed for the service that needs recovery.",
  59: "A mapping process changed or did not recover. Check status and prepare again.",
  60: "Could not confirm that DaVinci and Pivot are idle. Check status and prepare again.",
  61: "Picasso may still be computing or saving a map. Wait and check status.",
  62: "Pivot did not confirm the request to stop localization. Check status.",
  63: "DaVinci did not confirm the request to end the previous session. Check status.",
  64: "Picasso did not confirm cleanup of the previous localization data. Check status.",
};

const prepareSteps = new Map([
  ["stop_vrs", "Stopping VRS"],
  ["devices", "Checking and initializing mapping devices"],
  ["release_pivot", "Stopping Pivot localization over gRPC"],
  ["release_davinci", "Releasing the previous DaVinci session over gRPC"],
  ["picasso", "Recovering Picasso after a mapping exception"],
  ["pivot", "Restarting Pivot after localization did not stop"],
  ["davinci", "Restarting DaVinci after its session did not close"],
  ["verify", "Checking perception and verifying idle sessions"],
]);

// The reviewed prepare script runs in a subshell so its sudo calls share this
// function. The password stays off the command line, environment and filesystem.
const sudoInput = String.raw`set +x
unset mapping_password
IFS= read -t 30 -r mapping_password
[[ -n $mapping_password ]]
exec </dev/null
sudo() {
  builtin printf '%s\n' "$mapping_password" | /usr/bin/sudo -k -S -p '' "$@"
}
`;

const readyLine = "ROBOTOPS_MAPPING_READY";
// Wait in the SSH session while the worker has its own session and process group.
export const sessionCommand = (script: string) =>
  shell(`setsid --wait /bin/bash -c ${quote(script)}
    exit $?`);
function command(
  c: Client,
  cmd: string,
  ms = 10000,
  auth: boolean | (() => void) = false,
  progress?: Progress,
) {
  const dispatch = typeof auth === "function" ? auth : undefined;
  const script = dispatch ? sessionCommand(cmd) : shell(auth ? sudoInput + cmd : cmd);
  return new Promise<string>((resolve, reject) => {
    let output = "";
    let released = false;
    let finished = false;
    const closed = () => finish(new MappingError("SSH connection closed. Check device status.", 503));
    const timer = setTimeout(() => {
      finish(new MappingError("SSH operation timed out. Check status."));
      c.destroy();
    }, ms);
    function finish(err?: unknown) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      c.off("close", closed);
      if (err) reject(err);
      else resolve(output.trim());
    }
    c.once("close", closed);
    c.exec(script, (err, s) => {
      if (err) return finish(err);
      s.on("data", (buf: Buffer) => {
        if (finished) return;
        if (output.length < 16384) output += buf.toString();
        if (dispatch && !released && output.split("\n").slice(0, -1).includes(readyLine)) {
          released = true;
          try {
            // Persist intent before sending the only input that allows a write.
            dispatch();
            s.end(SSH_PASSWORD + "\n");
          } catch (error) {
            s.end();
            finish(error);
          }
        }
        if (released && progress) {
          const lines = output.split("\n");
          output = lines.pop()!;
          for (const line of lines) {
            const step = line.startsWith("STEP ") ? prepareSteps.get(line.slice(5)) : undefined;
            if (step) progress(step);
          }
        }
      });
      s.stderr.resume();
      s.once("error", finish);
      s.once("close", (code: number) => {
        if (code === 0 && (!dispatch || released)) finish();
        else
          finish(
            new MappingError(
              failures[code] ?? "Remote command failed. Check the operation step and device status.",
            ),
          );
      });
      if (auth === true) s.end(SSH_PASSWORD + "\n");
    });
  });
}
async function transfer(c: Client, fn: (s: SFTPWrapper, progress: () => void) => Promise<void>) {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new MappingError("SFTP made no progress for 30 seconds. Check the connection."));
      c.destroy();
    }, 30000);
  });
  try {
    await Promise.race([
      deadline,
      (async () => {
        const s = await new Promise<SFTPWrapper>((resolve, reject) =>
          c.sftp((err, sftp) => (err ? reject(err) : resolve(sftp))),
        );
        try {
          await fn(s, () => timer.refresh());
        } finally {
          s.end();
        }
      })(),
    ]);
  } finally {
    clearTimeout(timer!);
  }
}
function statCommand(k: Kind) {
  const f = paths[k];
  return `if [[ -f ${f} && ! -L ${f} && "$(realpath ${f})" = ${f} && -r ${f} ]]; then
    if meta=$(stat -c '%s %i' ${f}) &&
       read -r size inode <<< "$meta" && (( size > 0 && size <= ${maxBytes[k]} )) &&
       modified=$(date -r ${f} +%s.%N) && hash=$(sha256sum ${f} | cut -d' ' -f1); then
      echo "$size $modified $inode $hash"
    else echo invalid; fi
  elif [[ -e ${f} || -L ${f} ]]; then echo invalid; else echo missing; fi`;
}
function parseStamp(line: string): Stamp | null {
  if (line === "missing") return null;
  const [bytes, modified, inode, hash] = line.split(" ");
  return /^\d+ \d+(?:\.\d+)? \d+ [0-9a-f]{64}$/.test(line)
    ? { bytes: Number(bytes), modified, inode, hash }
    : { bytes: 0, modified: "0", inode: "", hash: "" };
}
function validateJob(j: Job) {
  if (!["prepare", "start", "stop", "restore"].includes(j.action))
    throw new BeforeDispatch("Unsupported action.");
  const allowed = j.action === "stop" ? [1] : j.action === "prepare" ? [0, 2, 3, 4] : [0, 2, 3];
  if (!allowed.includes(j.state)) throw new BeforeDispatch("Unexpected mapping state.");
  if (!idPattern.test(j.id) || !["active", "inactive"].includes(j.vrs))
    throw new BeforeDispatch("Invalid job identity.");
  if (!Number.isSafeInteger(j.pid) || j.pid <= 0)
    throw new BeforeDispatch("Perception is not running. Check the perception service.");
  if ((j.action === "start" || j.action === "stop") && j.vrs !== "inactive")
    throw new BeforeDispatch("VRS must be stopped during mapping.");
}
async function deploy(c: Client, j: Job, progress: Progress) {
  const bundle = toolsBundle();
  const manifest = bundle.map((f) => f.hash + "  " + f.name).join("\n");
  const check = `[[ ! -L "$PWD" && -x grpcurl_arm && -x prepare_mapping.sh &&
    "$(find . -type l | wc -l)" == 0 && "$(find . -type f | wc -l)" == ${bundle.length} ]] &&
    echo ${quote(manifest)} | sha256sum --check --status`;
  progress("Checking ARM64, tools and permissions");
  await command(
    c,
    `[[ "$(uname -m)" == aarch64 ]] || exit 40
    setsid --wait /bin/true || exit 57
    for tool in systemctl busctl flock zip sha256sum sudo dbus-send realpath journalctl awk sed tr od find grep date stat; do
      command -v "$tool" >/dev/null || exit 41
    done
    [[ "$(${pid})" -gt 0 ]] || exit 42
    for directory in "$HOME" /mnt/sdcard /opt/cosmos; do
      [[ "$(df -Pk "$directory" | awk 'END {print $4}')" -ge 524288 ]] || exit 43
    done
    [[ ! -L ${root} && ! -L ${root}/lock ]] || exit 44
    mkdir -p -m 700 ${root} || exit 44
    [[ -O ${root} && "$(stat -c %a ${root})" = 700 ]] || exit 44
    sudo -l systemctl stop cosmos-vrs.service >/dev/null || exit 45
    sudo -l systemctl start cosmos-vrs.service >/dev/null || exit 45
    sudo -l systemctl --no-block restart cosmos.nav2.perception.service >/dev/null || exit 46
    sudo -l ${dbus.start} >/dev/null || exit 47
    sudo -l ${dbus.stop} >/dev/null || exit 48`,
    30000,
    true,
  );
  const intact = await command(
    c,
    `if (cd ${version} 2>/dev/null && ${check}) >/dev/null 2>&1; then echo yes; else echo no; fi`,
  );
  if (intact !== "yes") {
    const temp = root + "/upload-" + j.id;
    await command(c, `mkdir ${temp} && mkdir -p ${temp}/common/util`);
    try {
      let bytes = 0;
      const total = bundle.reduce((v, b) => v + b.bytes.length, 0);
      await transfer(c, async (s, refresh) => {
        for (const tool of bundle) {
          const stream = s.createWriteStream(temp + "/" + tool.name, {
            flags: "wx",
            mode: tool.executable ? 0o700 : 0o600,
          });
          const buf = tool.bytes;
          async function* chunks() {
            for (let i = 0; i < buf.length; i += 65536) {
              const chunk = buf.subarray(i, i + 65536);
              yield chunk;
              refresh();
              bytes += chunk.length;
              progress("Uploading verified tools", bytes, total);
            }
          }
          await pipeline(Readable.from(chunks()), stream);
        }
      });
      await command(
        c,
        `(cd ${temp} && ${check} && ./grpcurl_arm -import-path . -proto BaseService.proto list >/dev/null) || exit 49
        exec 8>${root}/lock
        flock -n 8 || exit 50
        [[ ! -L ${version} ]]
        if [[ -e ${version} ]]; then mv -T ${version} ${temp}.old; fi
        mv -T ${temp} ${version}`,
      );
    } catch (err) {
      await command(c, `rm -rf -- ${temp}`).catch(() => {});
      throw err;
    }
  }
  progress("Checking installed tools and perception");
  await command(
    c,
    `cd ${version} || exit 49
    (${check}) || exit 49
    ./grpcurl_arm -import-path . -proto BaseService.proto list >/dev/null || exit 49
    set +e
    result=$(set -e; source ./prepare_mapping.sh --check 2>&1)
    status=$?
    set -e
    if ((status != 0)); then
      case "$result" in
        *"Deleted Fast DDS data port"*) ;;
        *"Another mapping operation"*) exit 50 ;;
        *"Perception is not running"*) exit 42 ;;
        *) exit 51 ;;
      esac
    fi`,
    30000,
    true,
  );
  return check;
}

export function jobScript(j: Job, check: string) {
  validateJob(j);
  const result = receipt(j);
  let action: string;
  if (j.action === "prepare") {
    action = `(mapping_expected=${j.state} mapping_progress=1 source ${version}/prepare_mapping.sh --prepare)`;
  } else if (j.action === "restore") {
    action = `${j.restore ? "sudo systemctl start cosmos-vrs.service" : "true"}
    [[ "$(${vrs})" == ${j.restore ? "active" : j.vrs} && "$(${pid})" -gt 0 ]]`;
  } else {
    const start = j.action === "start";
    action = `outcome=unknown
    reply=$(sudo ${dbus[j.action]})
    if ! grep -Eq '^[[:space:]]*int32[[:space:]]+200[[:space:]]*$' <<< "$reply"; then
      if grep -Eq '^[[:space:]]*int32[[:space:]]+-?[0-9]+[[:space:]]*$' <<< "$reply"; then outcome=declined; fi
      exit 1
    fi
    outcome=accepted
    current=$(${state})
    if [[ "$current" == "i 4" ]]; then outcome=exception; exit 1; fi
    [[ "$current" == "i ${start ? 1 : 2}" ]]`;
  }
  const failure = { prepare: 52, start: 53, stop: 54, restore: 55 }[j.action];
  // Acquire the lock and reserve the operation ID before acknowledging readiness.
  // Wait for the workstation to persist the intent before making any change.
  return `set -euo pipefail
    trap '' HUP
    umask 077
    [[ -O ${root} && ! -L ${root} && ! -L ${root}/lock ]] || exit 44
    exec 8>${root}/lock
    flock -n 8 || exit 50
    (set -C; echo running > ${result})
    outcome=rejected
    status_code=56
    finish_job() {
      local rc=$?
      ${j.action === "prepare" ? 'if [[ "$outcome" == failed ]] && (( rc == 56 || (rc >= 58 && rc <= 64) )); then status_code=$rc; fi' : ""}
      (set -C; echo "$outcome" > ${result}.tmp) && mv -fT ${result}.tmp ${result} || exit 44
      exit "$status_code"
    }
    trap finish_job EXIT
    echo ${readyLine}
    ${sudoInput}
    ${j.action === "prepare" ? "exec 7>&1" : ""}
    exec >/dev/null 2>&1
    [[ "$(${vrs})" == ${j.vrs} ]]
    [[ "$(${state})" == "i ${j.state}" ]]
    ${j.action === "prepare" ? `(cd ${version} && ${check}) || exit 1` : ""}
    [[ "$(${pid})" == ${j.pid} ]]
    outcome=failed
    status_code=${failure}
    ${action}
    outcome=ok
    status_code=0`;
}

export class SshDevice implements Device {
  private warnedAboutHostKeys = false;

  constructor(private readonly verifyHost?: (host: string, port: number, key: Buffer) => boolean) {}

  private async connect<T>(t: Target, fn: (c: Client) => Promise<T>) {
    const verifyHost = this.verifyHost;
    if (!verifyHost && !this.warnedAboutHostKeys) {
      this.warnedAboutHostKeys = true;
      createLogger("MappingSsh").warn("No SSH host fingerprints configured for mapping");
    }
    const c = new Client();
    try {
      await new Promise<void>((resolve, reject) => {
        const hostVerifier = verifyHost
          ? (key: Buffer) => {
              const trusted = verifyHost(t.address, t.port, key);
              if (!trusted)
                reject(
                  new MappingError(
                    "SSH host key verification failed. Check the address, port and fingerprint.",
                    503,
                  ),
                );
              return trusted;
            }
          : undefined;
        c.on("error", () => reject(new MappingError("SSH unavailable. Verify the robot connection.", 503)));
        c.once("close", () => reject(new MappingError("SSH connection closed before authentication.", 503)));
        c.once("ready", resolve);
        c.connect({
          host: t.address,
          port: t.port,
          username: SSH_USERNAME,
          password: SSH_PASSWORD,
          readyTimeout: 10000,
          keepaliveInterval: 5000,
          hostVerifier,
        });
      });
      c.setNoDelay(true);
      return await fn(c);
    } finally {
      c.end();
    }
  }
  inspect(t: Target, j?: Job, lightweight = false) {
    return this.connect(t, async (c) => {
      let status: string | undefined;
      let finishedAt: number | undefined;
      if (j) {
        if (!idPattern.test(j.id)) throw new MappingError("Invalid receipt identifier.");
        const file = receipt(j);
        const [value, time] = (
          await command(
            c,
            `if [[ -f ${file} && ! -L ${file} ]]; then
              value=$(cat ${file})
              if [[ $value == running ]]; then
                if [[ ! -f ${root}/lock || -L ${root}/lock ]]; then
                  value=interrupted
                elif { exec 8<${root}/lock && flock -sn 8; }; then
                  value=$(cat ${file})
                  if [[ $value == running ]]; then value=interrupted; fi
                fi
              fi
              echo "$value"
              date -r ${file} +%s.%N
            else echo missing; fi`,
          )
        ).split("\n");
        if (value === "running") throw new JobRunning();
        if (value === "interrupted" || value === "missing") {
          // A process can exit before it writes a final receipt. Inspect the live state under the lock check below.
          status = "interrupted";
        } else {
          if (
            !["ok", "failed", "accepted", "unknown", "declined", "exception", "rejected"].includes(value) ||
            !/^\d+\.\d+$/.test(time)
          )
            throw new MappingError("Device job has no final receipt. Check status.");
          status = value;
          finishedAt = Number(time);
        }
      }
      const lines = (
        await command(
          c,
          `if [[ -f ${root}/lock ]]; then
          [[ ! -L ${root}/lock ]] || exit 44
          exec 8<${root}/lock
          flock -sn 8 || exit 50
        fi
        ${vrs}
        ${pid}
        ${state}
        date +%s.%N
        ${lightweight ? "echo missing" : statCommand("png")}
        ${lightweight ? "echo missing" : statCommand("zip")}`,
          30000,
        )
      ).split("\n");
      const [service, processId, mapping, now, png, zip] = lines;
      if (
        lines.length !== 6 ||
        !/^i [0-4]$/.test(mapping) ||
        !/^\d+(?:\.\d+)?$/.test(now) ||
        !/^\d+$/.test(processId)
      )
        throw new MappingError("Unknown Picasso status.");
      return {
        vrs: service,
        pid: Number(processId),
        state: Number(mapping.slice(2)),
        now: Number(now),
        receipt: status,
        finishedAt,
        files: { png: parseStamp(png), zip: parseStamp(zip) },
      };
    });
  }
  async run(t: Target, j: Job, progress: Progress, dispatch: () => void) {
    let dispatched = false;
    try {
      validateJob(j);
      await this.connect(t, async (c) => {
        const check = j.action === "prepare" ? await deploy(c, j, progress) : "";
        const script = jobScript(j, check);
        progress(
          {
            prepare: "Checking Picasso before stopping VRS",
            start: "Waiting for Picasso StartMapping",
            stop: "Waiting for Picasso StopMapping and map save",
            restore: "Checking original services",
          }[j.action],
        );
        await command(
          c,
          script,
          j.action === "stop" ? 960000 : j.action === "prepare" ? 540000 : 60000,
          () => {
            dispatch();
            dispatched = true;
          },
          j.action === "prepare" ? progress : undefined,
        );
      });
    } catch (err) {
      if (!dispatched)
        throw new BeforeDispatch(
          err instanceof MappingError ? err.message : "Mapping tool preflight failed.",
        );
      throw err;
    }
  }
  async validate(t: Target, k: Kind, stamp: Stamp) {
    const file = paths[k];
    const match = k === "png" ? "89504e470d0a1a0a" : "504b0304";
    const bytes = match.length / 2;
    return this.connect(t, async (c) => {
      const header = await command(c, `od -An -tx1 -N${bytes} ${file} | tr -d ' \\n'`);
      if (header !== match) return false;
      if (k === "zip") {
        const integrity = await command(
          c,
          `if command -v unzip >/dev/null; then
          if unzip -Z1 ${file} | awk '/^([.]\\/)?sketch_[^/]+\\/.+/ {n++} END {exit n==0}' && unzip -tqq ${file} >/dev/null; then echo valid; else echo invalid; fi
          else echo deferred; fi`,
          60000,
        );
        if (integrity === "invalid") return false;
      }
      return same(stamp, parseStamp(await command(c, statCommand(k), 30000)));
    });
  }
  async read(t: Target, k: Kind, file: Stamp, path: string, progress: Progress) {
    await this.connect(t, async (c) => {
      let bytes = 0;
      await transfer(c, async (s, refresh) => {
        const source = s.createReadStream(paths[k], { start: 0, end: file.bytes - 1 });
        source.on("data", (buf: Buffer) => {
          bytes += buf.length;
          refresh();
          progress("Receiving file", bytes, file.bytes);
        });
        await pipeline(source, createWriteStream(path, { flags: "wx", mode: 0o600 }));
      });
      progress("Checking integrity", bytes, file.bytes);
      if (!same(file, parseStamp(await command(c, statCommand(k), 30000))))
        throw new MappingError("Source file changed.");
    });
  }
}
