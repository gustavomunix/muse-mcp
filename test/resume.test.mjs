import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resumeTurn } from "../dist/core/resume.js";

const CAPTURE_FIXTURE = fileURLToPath(new URL("./fixtures/muse-capture", import.meta.url));

test("resumeTurn passa --session-id com os mesmos flags", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "resume-test-")), "args.txt");
  const r = await resumeTurn(
    { prompt: "continue", session_id: "abc-123" },
    { MUSE_COMMAND: CAPTURE_FIXTURE, CAPTURE_FILE: file },
  );
  assert.equal(r.exit_code, 0);
  const capturedArgs = readFileSync(file, "utf8").split("\n");
  assert.ok(capturedArgs.includes("--session-id") && capturedArgs.includes("abc-123"));
  assert.ok(capturedArgs.includes("--disable-approval"));
  assert.ok(capturedArgs.includes("exec"));
});
