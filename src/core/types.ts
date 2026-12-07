export interface TurnInput {
  prompt: string;
  cwd?: string;
  model?: string;
  reasoning_effort?: "low" | "medium" | "high";
  max_model_steps?: number;
  contributor_mode?: "on" | "off";
  yolo?: boolean;
  timeout_ms?: number;
  session_id?: string;
}

export interface TurnResult {
  text: string;
  exit_code: number;
  session_id?: string;
  warning?: string;
  error_tail?: string;
  timeout?: boolean;
  hint?: string;
}

export interface MuseTurn {
  run(input: TurnInput): Promise<TurnResult>;
}

export interface StatusResult {
  version: string;
  login_healthy: boolean;
  models: string[];
  usage?: string;
}
