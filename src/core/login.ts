import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveCommand } from "./command.js";

const execFileAsync = promisify(execFile);

// Informative only: a PAYG user may have no subscription allowance, so this never throws.
export async function loginHealthy(
  timeoutMs = 10_000,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  try {
    await execFileAsync(resolveCommand(env), ["usage"], {
      timeout: timeoutMs,
      env: { ...process.env, ...env },
    });
    return true;
  } catch {
    return false;
  }
}

export async function getVersion(
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 10_000,
): Promise<string> {
  const { stdout } = await execFileAsync(resolveCommand(env), ["--version"], {
    timeout: timeoutMs,
    env: { ...process.env, ...env },
  });
  return stdout.trim();
}

export async function listModels(
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 10_000,
): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync(resolveCommand(env), ["exec", "--list-models"], {
      timeout: timeoutMs,
      env: { ...process.env, ...env },
    });
    return stdout
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((id) => id.startsWith("muse-"));
  } catch {
    return [];
  }
}
