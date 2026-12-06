import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildExecArgs, resolveCommand } from "./command.js";
import { redact } from "./redact.js";
import type { TurnInput, TurnResult } from "./types.js";

const DEFAULT_TIMEOUT_MS = 600_000;
const KILL_GRACE_MS = 2_000;
const TAIL_CHARS = 800;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function parseJsonl(
  stdout: string,
  env: NodeJS.ProcessEnv = process.env,
): { text: string; terminal?: string; session_id?: string } {
  const deltas: string[] = [];
  let finalText: string | undefined;
  let terminal: string | undefined;
  let session_id: string | undefined;
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let event: any;
    try {
      event = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const payload = event?.payload;
    if (!payload || typeof payload !== "object") continue;
    const sid = payload.session_id ?? payload.sessionId;
    if (typeof sid === "string" && sid) session_id = sid;
    const kind = String(payload.kind ?? "");
    if (kind === "run_output_delta" && payload.text) {
      deltas.push(String(payload.text));
    } else if (kind === "run_terminal") {
      terminal = String(payload.terminal);
      if (payload.terminal !== "completed") {
        throw new Error(
          `muse exec ended terminal=${JSON.stringify(payload.terminal)}: ${redact(String(payload.text ?? ""), env).slice(0, 500)}`,
        );
      }
      finalText = String(payload.text ?? "");
    }
  }
  const text = finalText ? finalText : deltas.join("");
  return { text, terminal, session_id };
}

interface RawRun {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function runProcess(
  cmd: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number },
): Promise<RawRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let killTimer: NodeJS.Timeout | undefined;
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
    }, opts.timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

// A turn is sent exactly once: no retry path exists here, on any failure.
export async function runExecCompletion(
  input: TurnInput,
  env: NodeJS.ProcessEnv = {},
): Promise<TurnResult> {
  const fullEnv = { ...process.env, ...env };
  const dir = await mkdtemp(join(tmpdir(), "muse-mcp-"));
  try {
    const promptFile = join(dir, "prompt.md");
    await writeFile(promptFile, input.prompt, { mode: 0o600 });
    const cwd = input.cwd ?? process.cwd();
    const args = buildExecArgs(input, { promptFile, cwd });
    const warning = input.yolo === true ? "yolo mode enabled: approvals and sandbox checks are bypassed" : undefined;
    const run = await runProcess(resolveCommand(fullEnv), args, {
      cwd,
      env: fullEnv,
      timeoutMs: input.timeout_ms ?? DEFAULT_TIMEOUT_MS,
    });
    const tail = (s: string) => redact(s.trim(), fullEnv).slice(-TAIL_CHARS);
    if (run.timedOut) {
      const r: TurnResult = {
        text: "",
        exit_code: 124,
        timeout: true,
        error_tail: tail(run.stderr || run.stdout),
      };
      if (warning) r.warning = warning;
      return r;
    }
    if (run.code !== 0) {
      const r: TurnResult = {
        text: "",
        exit_code: run.code ?? 1,
        error_tail: tail(run.stderr || run.stdout),
      };
      if (warning) r.warning = warning;
      return r;
    }
    let parsed;
    try {
      parsed = parseJsonl(run.stdout, fullEnv);
    } catch (err) {
      throw new Error(redact((err as Error).message, fullEnv));
    }
    if (!parsed.text.trim()) throw new Error("muse exec returned no text");
    const r: TurnResult = { text: parsed.text, exit_code: 0 };
    const sid = parsed.session_id ?? run.stderr.match(UUID_RE)?.[0];
    if (sid) r.session_id = sid;
    if (warning) r.warning = warning;
    return r;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
