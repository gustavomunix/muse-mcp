import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { exportSession } from "./core/export.js";
import { runExecCompletion } from "./core/exec.js";
import { getVersion, listModels, loginHealthy } from "./core/login.js";
import { resumeTurn } from "./core/resume.js";
import type { StatusResult, TurnResult } from "./core/types.js";

const EXEC_TOOL_TIMEOUT_MS = 1_800_000;
const MAX_TOOL_TIMEOUT_MS = 14_400_000;

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const INSTRUCTIONS = [
  "Bridge to the Muse Code CLI.",
  "Call muse_status before delegating work to check the CLI and login.",
  "Never guess a model ID: use only IDs returned by muse_status.",
  "Always check exit_code in the result before trusting text.",
  "If a muse_exec turn fails or times out, never call muse_exec again with the same task: use muse_resume with the returned session_id.",
  "Run the project's tests before accepting any text or changes Muse produced.",
  "Use yolo only when the user explicitly asks for it.",
].join(" ");

const turnInput = {
  prompt: z.string().min(1).describe("Task prompt for Muse"),
  cwd: z.string().optional().describe("Working directory for the run"),
  model: z.string().optional().describe("Model ID from muse_status; never guess"),
  reasoning_effort: z.enum(["low", "medium", "high"]).optional(),
  max_model_steps: z.number().int().positive().optional(),
  contributor_mode: z.enum(["on", "off"]).optional(),
  yolo: z.boolean().optional().describe("Bypass approvals and sandbox; only on explicit user request"),
  timeout_ms: z.number().int().positive().max(MAX_TOOL_TIMEOUT_MS).optional().describe("Default 30 minutes, max 4 hours"),
};

const turnOutput = z.object({
  text: z.string(),
  exit_code: z.number(),
  session_id: z.string().optional(),
  warning: z.string().optional(),
  error_tail: z.string().optional(),
  timeout: z.boolean().optional(),
  hint: z.string().optional(),
});

function reply<T extends object>(result: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: { ...result } as Record<string, unknown>,
  };
}

// A failed or timed-out turn is a tool error for the host, but keeps its structured fields.
function turnReply(result: TurnResult) {
  const failed = result.exit_code !== 0 || result.timeout === true;
  return failed ? { ...reply(result), isError: true } : reply(result);
}

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "muse", version: pkg.version },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "muse_exec",
    {
      title: "Run a Muse exec turn",
      description: "Delegate a task to Muse Code (muse exec). Sent exactly once, never retried.",
      inputSchema: z.object(turnInput),
      outputSchema: turnOutput,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args, ctx) =>
      turnReply(
        await runExecCompletion(
          { ...args, timeout_ms: args.timeout_ms ?? EXEC_TOOL_TIMEOUT_MS },
          {},
          ctx.mcpReq.signal,
        ),
      ),
  );

  server.registerTool(
    "muse_status",
    {
      title: "Muse status",
      description: "Report Muse version, login health and available model IDs.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        version: z.string(),
        login_healthy: z.boolean(),
        models: z.array(z.string()),
        usage: z.string().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      let version = "unavailable";
      try {
        version = await getVersion();
      } catch {
        // binary missing: report it instead of failing the tool
      }
      const result: StatusResult = {
        version,
        login_healthy: await loginHealthy(),
        models: await listModels(),
      };
      return reply({ ...result });
    },
  );

  server.registerTool(
    "muse_resume",
    {
      title: "Resume a Muse session",
      description: "Send a follow-up turn into an existing Muse session.",
      inputSchema: z.object({
        ...turnInput,
        session_id: z.string().min(1).describe("Session ID from a previous result"),
      }),
      outputSchema: turnOutput,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args, ctx) =>
      turnReply(
        await resumeTurn({ ...args, timeout_ms: args.timeout_ms ?? EXEC_TOOL_TIMEOUT_MS }, {}, ctx.mcpReq.signal),
      ),
  );

  server.registerTool(
    "muse_export",
    {
      title: "Export a Muse session",
      description:
        "Export a session to a JSON file (default: OS temp dir). Paths inside the server cwd or any git work tree are refused.",
      inputSchema: z.object({
        session_id: z.string().min(1),
        out: z.string().optional().describe("Output file path outside any git work tree"),
      }),
      outputSchema: z.object({ path: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) =>
      reply(await exportSession({ ...args, workspace: process.cwd() })),
  );

  return server;
}
