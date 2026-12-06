import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { resolveCommand } from "./command.js";
import { redact } from "./redact.js";

function insideWorkspace(path: string, workspace: string): boolean {
  const rel = relative(resolve(workspace), resolve(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export async function exportSession(
  input: { session_id: string; out?: string; workspace?: string },
  env: NodeJS.ProcessEnv = {},
): Promise<{ path: string }> {
  const fullEnv = { ...process.env, ...env };
  const out = resolve(input.out ?? join(tmpdir(), `muse-export-${randomUUID()}.json`));
  if (input.workspace && insideWorkspace(out, input.workspace)) {
    throw new Error("export path inside workspace is not allowed");
  }
  await new Promise<void>((res, rej) => {
    execFile(
      resolveCommand(fullEnv),
      ["export", "--session", input.session_id, "--out", out],
      { env: fullEnv },
      (err, _stdout, stderr) => {
        if (err) rej(new Error(redact(`muse export failed: ${stderr || err.message}`, fullEnv).slice(-800)));
        else res();
      },
    );
  });
  return { path: out };
}
