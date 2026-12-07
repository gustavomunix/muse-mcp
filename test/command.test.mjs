import test from "node:test";
import assert from "node:assert/strict";
import { resolveCommand, buildExecArgs } from "../dist/core/command.js";

test("resolveCommand honra MUSE_COMMAND, depois MUSE_BIN, depois PATH", () => {
  assert.equal(resolveCommand({ MUSE_COMMAND: "/fake/a" }), "/fake/a");
  assert.equal(resolveCommand({ MUSE_BIN: "/fake/b" }), "/fake/b");
  assert.equal(resolveCommand({ PATH: "/nonexistent" }), "muse");
});

test("buildExecArgs mantém sandbox e nunca inclui flags de escape", () => {
  const args = buildExecArgs({ prompt: "x" }, { promptFile: "/tmp/p.md", cwd: "/repo" });
  assert.ok(args.includes("--disable-approval"));
  for (const bad of ["--yolo", "--disable-sandbox", "--no-session-log", "--trust-workspace", "--allow-all"]) {
    assert.ok(!args.includes(bad), `não deve conter ${bad}`);
  }
  assert.ok(args.includes("--contributor-mode") && args.includes("off"));
  assert.ok(args.includes("--workspace") && args.includes("/repo"));
  assert.ok(args.includes("--prompt-file") && args.includes("/tmp/p.md"));
});

test("buildExecArgs troca --disable-approval por --yolo só com yolo=true", () => {
  const args = buildExecArgs({ prompt: "x", yolo: true }, { promptFile: "/tmp/p.md", cwd: "/repo" });
  assert.ok(args.includes("--yolo"));
  assert.ok(!args.includes("--disable-approval"));
});

test("buildExecArgs passa modelo, esforço e teto de passos", () => {
  const args = buildExecArgs(
    { prompt: "x", model: "muse-spark-1.3-contributor", reasoning_effort: "high", max_model_steps: 80 },
    { promptFile: "/tmp/p.md", cwd: "/repo" });
  assert.deepEqual(args.slice(0, 2), ["exec", "--json"]);
  assert.ok(args.includes("muse-spark-1.3-contributor"));
  assert.ok(args.includes("high") && args.includes("80"));
});
