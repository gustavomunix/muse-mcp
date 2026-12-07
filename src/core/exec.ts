import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildExecArgs, resolveCommand } from "./command.js";
import { redact } from "./redact.js";
import type { TurnInput, TurnResult } from "./types.js";

const DEFAULT_TIMEOUT_MS = 600_000;
const MAX_TIMER_MS = 2 ** 31 - 1;
const KILL_GRACE_MS = 2_000;
const DRAIN_MS = 1_000;
const TAIL_CHARS = 800;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

interface Scan {
  text: string;
  terminal?: string;
  terminalText?: string;
  session_id?: string;
}

function scanJsonl(stdout: string): Scan {
  const deltas: string[] = [];
  let finalText: string | undefined;
  let terminal: string | undefined;
  let terminalText: string | undefined;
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
    // Real muse JSONL carries the session on the envelope: stream {kind:"session", id}.
    const stream = event?.stream;
    if (stream?.kind === "session" && typeof stream.id === "string" && stream.id) session_id = stream.id;
    const payload = event?.payload;
    if (!payload || typeof payload !== "object") continue;
    const sid = payload.session_id ?? payload.sessionId;
    if (typeof sid === "string" && sid) session_id = sid;
    const kind = String(payload.kind ?? "");
    if (kind === "run_output_delta" && payload.text) {
      deltas.push(String(payload.text));
    } else if (kind === "run_terminal") {
      terminal = String(payload.terminal);
      terminalText = String(payload.text ?? "");
      if (payload.terminal === "completed") finalText = terminalText;
    }
  }
  const text = finalText ? finalText : deltas.join("");
  return { text, terminal, terminalText, session_id };
}

function terminalError(scan: Scan, env: NodeJS.ProcessEnv): string {
  return `muse exec ended terminal=${JSON.stringify(scan.terminal)}: ${redact(scan.terminalText ?? "", env).slice(0, 500)}`;
}

export function parseJsonl(
  stdout: string,
  env: NodeJS.ProcessEnv = process.env,
): { text: string; terminal?: string; session_id?: string } {
  const scan = scanJsonl(stdout);
  if (scan.terminal !== undefined && scan.terminal !== "completed") throw new Error(terminalError(scan, env));
  return { text: scan.text, terminal: scan.terminal, session_id: scan.session_id };
}

export function normalizeTimeout(ms: unknown): number {
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 && ms <= MAX_TIMER_MS
    ? ms
    : DEFAULT_TIMEOUT_MS;
}

interface RawRun {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

const active = new Set<ChildProcess>();

function killGroup(child: ChildProcess, sig: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, sig);
  } catch {
    try {
      child.kill(sig);
    } catch {
      // already gone
    }
  }
}

// Stops every running muse process group; used on server shutdown so no turn is orphaned.
export function killActiveRuns(sig: NodeJS.Signals = "SIGTERM"): void {
  for (const child of active) killGroup(child, sig);
}

function runProcess(
  cmd: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal },
): Promise<RawRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    active.add(child);
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    let exitCode: number | null = null;
    const timers: NodeJS.Timeout[] = [];
    child.stdout!.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr!.setEncoding("utf8").on("data", (d: string) => (stderr += d));

    const cleanup = () => {
      settled = true;
      active.delete(child);
      for (const t of timers) clearTimeout(t);
      opts.signal?.removeEventListener("abort", onAbort);
    };
    const finish = () => {
      if (settled) return;
      cleanup();
      resolve({ code: exitCode, stdout, stderr, timedOut, cancelled });
    };
    const stop = () => {
      killGroup(child, "SIGTERM");
      timers.push(
        setTimeout(() => {
          killGroup(child, "SIGKILL");
          // Something outside the group may still hold the pipes: stop waiting for them.
          timers.push(
            setTimeout(() => {
              child.stdout?.destroy();
              child.stderr?.destroy();
              finish();
            }, DRAIN_MS),
          );
        }, KILL_GRACE_MS),
      );
    };
    function onAbort() {
      if (settled || timedOut || cancelled) return;
      cancelled = true;
      stop();
    }

    timers.push(
      setTimeout(() => {
        if (cancelled) return;
        timedOut = true;
        stop();
      }, opts.timeoutMs),
    );
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (err) => {
      if (settled) return;
      cleanup();
      reject(err);
    });
    child.on("exit", (code) => {
      exitCode = code;
      timers.push(
        setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish();
        }, DRAIN_MS),
      );
    });
    child.on("close", (code) => {
      if (exitCode === null) exitCode = code;
      finish();
    });
  });
}

function resumeHint(session_id: string | undefined): string {
  return session_id
    ? `The turn was submitted; do not call muse_exec again with this task. Use muse_resume with session_id ${session_id} to continue or inspect it.`
    : "The turn was submitted; do not call muse_exec again with this task. No session_id was found, so ask the user how to proceed.";
}

// A turn is sent exactly once: no retry path exists here, on any failure.
export async function runExecCompletion(
  input: TurnInput,
  env: NodeJS.ProcessEnv = {},
  signal?: AbortSignal,
): Promise<TurnResult> {
  const fullEnv = { ...process.env, ...env };
  if (signal?.aborted) {
    return { text: "", exit_code: 130, error_tail: "cancelled before the turn was submitted" };
  }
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
      timeoutMs: normalizeTimeout(input.timeout_ms),
      signal,
    });
    const tail = (s: string) => redact(s.trim(), fullEnv).slice(-TAIL_CHARS);
    const scan = scanJsonl(run.stdout);
    const session_id = scan.session_id ?? run.stderr.match(UUID_RE)?.[0];
    const terminalFailed = scan.terminal !== undefined && scan.terminal !== "completed";

    const failure = (exit_code: number, error_tail: string, extra: Partial<TurnResult> = {}): TurnResult => {
      const r: TurnResult = { text: "", exit_code, ...extra, error_tail };
      if (session_id) r.session_id = session_id;
      r.hint = resumeHint(session_id);
      if (warning) r.warning = warning;
      return r;
    };

    if (run.cancelled) return failure(130, tail(run.stderr) || "cancelled by client");
    if (run.timedOut) return failure(124, tail(run.stderr || run.stdout), { timeout: true });
    if (terminalFailed) {
      const msg = terminalError(scan, fullEnv);
      return failure(run.code && run.code !== 0 ? run.code : 1, tail(run.stderr ? `${run.stderr.trim()}\n${msg}` : msg));
    }
    if (run.code !== 0) return failure(run.code ?? 1, tail(run.stderr || run.stdout));
    if (!scan.text.trim()) return failure(1, "muse exec returned no text");

    const r: TurnResult = { text: scan.text, exit_code: 0 };
    if (session_id) r.session_id = session_id;
    if (warning) r.warning = warning;
    return r;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
