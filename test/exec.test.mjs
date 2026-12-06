import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { runExecCompletion, parseJsonl } from "../dist/core/exec.js";
import { redact } from "../dist/core/redact.js";

const FIX = fileURLToPath(new URL("./fixtures/bin/muse", import.meta.url));
const f = (MODE) => ({ MUSE_COMMAND: FIX, MODE });

test("runExecCompletion devolve o texto de run_terminal", async () => {
  const r = await runExecCompletion({ prompt: "oi" }, f("OK"));
  assert.equal(r.text, "resposta final");
  assert.equal(r.exit_code, 0);
});
test("cai para deltas concatenados quando run_terminal não tem texto", async () => {
  const r = await runExecCompletion({ prompt: "oi" }, f("DELTAS"));
  assert.equal(r.text, "abc");
});
test("ignora linhas corrompidas e eventos desconhecidos", async () => {
  const r = await runExecCompletion({ prompt: "oi" }, f("NOISY"));
  assert.equal(r.text, "resposta final");
});
test("terminal diferente de completed é erro", async () => {
  await assert.rejects(() => runExecCompletion({ prompt: "oi" }, f("FAIL_TURN")), /terminal/);
  assert.throws(() => parseJsonl('{"payload":{"kind":"run_terminal","terminal":"failed"}}'), /terminal=/);
});
test("session_id é best-effort, inclusive vindo do stderr", async () => {
  const r = await runExecCompletion({ prompt: "oi" }, f("STDERR_SID"));
  assert.equal(r.session_id, "01a22a65-3e2d-7330-ae8b-97ba435581c8");
});
test("session_id vem do payload do JSONL", () => {
  const p = parseJsonl('{"payload":{"kind":"run_output_delta","text":"x","sessionId":"abc"}}');
  assert.equal(p.session_id, "abc");
});
test("exit != 0 devolve error_tail redigido", async () => {
  const r = await runExecCompletion({ prompt: "oi" }, f("FAIL"));
  assert.equal(r.exit_code, 3);
  assert.ok(!r.error_tail.includes("supersecretvalue123"));
  assert.match(r.error_tail, /REDACTED/);
});
test("redact remove META_API_KEY do error_tail", () => {
  assert.ok(!redact("key=supersecretvalue123").includes("supersecretvalue123"));
  assert.ok(!redact("x sk-abcdefghijklmnop y").includes("sk-abcdefghijklmnop"));
  assert.ok(!redact("t gho_abcdefghijklmnop").includes("gho_abcdefghijklmnop"));
  assert.ok(!redact("tok=zzzsecret99", { MODEL_API_KEY: "zzzsecret99" }).includes("zzzsecret99"));
});
test("yolo=true devolve warning", async () => {
  const r = await runExecCompletion({ prompt: "oi", yolo: true }, f("OK"));
  assert.match(r.warning, /yolo/i);
});
test("redação acontece antes do corte do texto terminal", () => {
  const secret = "ZZsecretvalueQQ987654";
  const text = "a".repeat(490) + secret + " tail";
  const line = JSON.stringify({ payload: { kind: "run_terminal", terminal: "failed", text } });
  assert.throws(() => parseJsonl(line, { MODEL_API_KEY: secret }), (e) => !e.message.includes("ZZsecret"));
});
