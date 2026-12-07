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

const SID = "01a24dd2-3728-75d3-a425-363346850392";
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const waitFor = async (pred, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return pred();
};

test("terminal com erro não reenvia e devolve session_id", async () => {
  const countFile = newCount();
  const r = await runExecCompletion({ prompt: "oi" }, { MUSE_COMMAND: FIX, MODE: "FAIL_TURN", COUNT_FILE: countFile });
  assert.equal(r.exit_code, 1);
  assert.equal(r.session_id, SID);
  assert.match(r.hint, /do not call muse_exec again/);
  assert.equal(readCount(countFile), 1);
});

test("exit 1 depois de emitir session_id devolve session_id e hint, sem reenviar", async () => {
  const countFile = newCount();
  const r = await runExecCompletion({ prompt: "oi" }, { MUSE_COMMAND: FIX, MODE: "FAIL_SID", COUNT_FILE: countFile });
  assert.equal(r.exit_code, 1);
  assert.equal(r.session_id, SID);
  assert.match(r.error_tail, /step cap/);
  assert.match(r.hint, new RegExp(`muse_resume with session_id ${SID}`));
  assert.equal(readCount(countFile), 1);
});

test("timeout depois de emitir session_id devolve session_id, sem reenviar", async () => {
  const countFile = newCount();
  const r = await runExecCompletion(
    { prompt: "oi", timeout_ms: 300 },
    { MUSE_COMMAND: FIX, MODE: "SLOW_SID", COUNT_FILE: countFile },
  );
  assert.equal(r.exit_code, 124);
  assert.equal(r.timeout, true);
  assert.equal(r.session_id, SID);
  assert.match(r.hint, /muse_resume/);
  assert.equal(readCount(countFile), 1);
});

test("timeout mata o grupo inteiro e retorna mesmo com neto segurando stdout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "muse-gc-"));
  const gpid = join(dir, "gpid");
  const t0 = Date.now();
  const r = await runExecCompletion(
    { prompt: "oi", timeout_ms: 300 },
    { MUSE_COMMAND: FIX, MODE: "GRANDCHILD", GRANDCHILD_PID_FILE: gpid },
  );
  const elapsed = Date.now() - t0;
  assert.equal(r.exit_code, 124);
  assert.ok(elapsed < 300 + 2000 + 1000 + 1500, `demorou ${elapsed}ms`);
  const pid = Number(readFileSync(gpid, "utf8"));
  assert.ok(await waitFor(() => !alive(pid)), "neto sleep 30 continua vivo");
});

test("abort do signal mata o processo e não reenvia", async () => {
  const dir = mkdtempSync(join(tmpdir(), "muse-abort-"));
  const pidFile = join(dir, "pid");
  const countFile = join(dir, "count");
  const ac = new AbortController();
  const p = runExecCompletion(
    { prompt: "oi", timeout_ms: 60_000 },
    { MUSE_COMMAND: FIX, MODE: "SLOW_SID", PID_FILE: pidFile, COUNT_FILE: countFile },
    ac.signal,
  );
  assert.ok(await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, "utf8") !== ""));
  const pid = Number(readFileSync(pidFile, "utf8"));
  ac.abort();
  const r = await p;
  assert.equal(r.exit_code, 130);
  assert.equal(r.session_id, SID);
  assert.ok(await waitFor(() => !alive(pid)));
  assert.equal(readCount(countFile), 1);
});

test("signal já abortado não envia o turn", async () => {
  const countFile = newCount();
  const ac = new AbortController();
  ac.abort();
  const r = await runExecCompletion({ prompt: "oi" }, { MUSE_COMMAND: FIX, COUNT_FILE: countFile }, ac.signal);
  assert.equal(r.exit_code, 130);
  assert.equal(readCount(countFile), 0);
});
