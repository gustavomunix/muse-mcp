#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { killActiveRuns } from "./core/exec.js";
import { createServer } from "./server.js";

const server = createServer();
const transport = new StdioServerTransport();

let stopping = false;
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  killActiveRuns("SIGTERM");
  process.exit(code);
}
process.once("SIGTERM", () => shutdown(143));
process.once("SIGINT", () => shutdown(130));
process.stdin.once("end", () => shutdown(0));
process.stdin.once("close", () => shutdown(0));
process.on("exit", () => killActiveRuns("SIGTERM"));

await server.connect(transport);
