import { runExecCompletion } from "./exec.js";
import type { TurnInput, TurnResult } from "./types.js";

export function resumeTurn(
  input: TurnInput & { session_id: string },
  env: NodeJS.ProcessEnv = {},
  signal?: AbortSignal,
): Promise<TurnResult> {
  return runExecCompletion({ ...input }, env, signal);
}
