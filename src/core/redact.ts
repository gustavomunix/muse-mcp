const SECRET_ENV_VARS = ["META_API_KEY", "MODEL_API_KEY", "ANTHROPIC_AUTH_TOKEN"];
const MARK = "[REDACTED]";

export function redact(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  for (const name of SECRET_ENV_VARS) {
    const value = env[name];
    if (value && value.length >= 4) out = out.split(value).join(MARK);
  }
  out = out.replace(/\b(?:sk|gho|ghp|ghs)[-_][A-Za-z0-9_-]{8,}/g, MARK);
  out = out.replace(
    /\b((?:[A-Za-z0-9]+[_-])*(?:api[_-]?key|key|token|secret|password)\s*[=:]\s*)["']?[^\s"',;]+["']?/gi,
    `$1${MARK}`,
  );
  return out;
}
