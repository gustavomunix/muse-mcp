import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { resolveCommand } from "./command.js";
import { redact } from "./redact.js";

function inside(path: string, root: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function insideGitWorkTree(dir: string): boolean {
  let cur = dir;
  for (;;) {
    if (existsSync(join(cur, ".git"))) return true;
    const parent = dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

// Resolves symlinks in the parent directory so a link cannot smuggle the file into a repo.
function realTarget(out: string): string {
  let dir: string;
  try {
    dir = realpathSync(dirname(out));
  } catch {
    throw new Error(`export directory does not exist: ${dirname(out)}`);
  }
  return join(dir, basename(out));
}

export async function exportSession(
  input: { session_id: string; out?: string; workspace?: string },
  env: NodeJS.ProcessEnv = {},
): Promise<{ path: string }> {
  const fullEnv = { ...process.env, ...env };
  const out = realTarget(resolve(input.out ?? join(tmpdir(), `muse-export-${randomUUID()}.json`)));
  if (input.workspace) {
    let ws = resolve(input.workspace);
    try {
      ws = realpathSync(ws);
    } catch {
      // nonexistent workspace: compare the lexical path
    }
    if (inside(out, ws)) throw new Error("export path inside workspace is not allowed");
  }
  if (insideGitWorkTree(dirname(out))) {
    throw new Error("export path inside a git work tree is not allowed");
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
