import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runExecCompletion } from "../dist/core/exec.js";

const FIX = fileURLToPath(new URL("./fixtures/bin/muse", import.meta.url));
const readCount = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).length : 0);
const newCount = () => join(mkdtempSync(join(tmpdir(), "muse-count-")), "count");

test("timeout mata o processo, devolve 124 e nunca reenvia", async () => {
  const countFile = newCount();
  const r = await runExecCompletion(
    { prompt: "oi", timeout_ms: 500 },
    { MUSE_COMMAND: FIX, MODE: "SLOW", COUNT_FILE: countFile },
  );
  assert.equal(r.exit_code, 124);
  assert.equal(r.timeout, true);
  assert.equal(readCount(countFile), 1);
});

test("falha com exit != 0 não reenvia o turn", async () => {
  const countFile = newCount();
  const r = await runExecCompletion(
    { prompt: "oi" },
    { MUSE_COMMAND: FIX, MODE: "FAIL", COUNT_FILE: countFile },
  );
  assert.equal(r.exit_code, 3);
  assert.equal(readCount(countFile), 1);
});

test("terminal com erro não reenvia o turn", async () => {
  const countFile = newCount();
  await assert.rejects(() =>
    runExecCompletion({ prompt: "oi" }, { MUSE_COMMAND: FIX, MODE: "FAIL_TURN", COUNT_FILE: countFile }),
  );
  assert.equal(readCount(countFile), 1);
});
