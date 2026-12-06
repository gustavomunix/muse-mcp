import { execFileSync } from "node:child_process";
import type { TurnInput } from "./types.js";

export function resolveCommand(env: NodeJS.ProcessEnv = process.env): string {
  if (env.MUSE_COMMAND) return env.MUSE_COMMAND;
  if (env.MUSE_BIN) return env.MUSE_BIN;
  try {
    const found = execFileSync("which", ["muse"], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .trim()
      .split("\n")[0];
    return found || "muse";
  } catch {
    return "muse";
  }
}

export function buildExecArgs(
  input: TurnInput,
  paths: { promptFile: string; cwd: string },
): string[] {
  const args = [
    "exec",
    "--json",
    "--disable-request-user-input",
    input.yolo === true ? "--yolo" : "--disable-approval",
    "--workspace",
    paths.cwd,
    "--prompt-file",
    paths.promptFile,
    "--contributor-mode",
    input.contributor_mode ?? "off",
  ];
  if (input.model) args.push("--model", input.model);
  if (input.reasoning_effort) args.push("--reasoning-effort", input.reasoning_effort);
  if (input.max_model_steps !== undefined) {
    args.push("--max-model-steps", String(input.max_model_steps));
  }
  if (input.session_id) args.push("--session-id", input.session_id);
  return args;
}
