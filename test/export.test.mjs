import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exportSession } from "../dist/core/export.js";

const EXPORT_FIXTURE = fileURLToPath(new URL("./fixtures/muse-export", import.meta.url));

test("exportSession usa diretório temporário por default", async () => {
  const r = await exportSession({ session_id: "abc-123" }, { MUSE_COMMAND: EXPORT_FIXTURE });
  assert.ok(!r.path.startsWith("/repo/"));
  assert.ok(r.path.startsWith(tmpdir()));
  assert.ok(existsSync(r.path));
});
const scratch = () => realpathSync(mkdtempSync(join(tmpdir(), "muse-exp-")));

test("exportSession recusa out dentro do workspace", async () => {
  const ws = scratch();
  await assert.rejects(
    () => exportSession({ session_id: "abc", out: join(ws, "raw.json"), workspace: ws }, { MUSE_COMMAND: EXPORT_FIXTURE }),
    /workspace/,
  );
});
test("exportSession recusa out com .. que escapa para dentro do workspace", async () => {
  const ws = scratch();
  const other = scratch();
  await assert.rejects(
    () =>
      exportSession(
        { session_id: "abc", out: join(other, "..", basename(ws), "raw.json"), workspace: ws },
        { MUSE_COMMAND: EXPORT_FIXTURE },
      ),
    /workspace/,
  );
});
test("exportSession recusa out dentro de qualquer git work tree, mesmo fora do workspace", async () => {
  const repo = scratch();
  mkdirSync(join(repo, ".git"));
  mkdirSync(join(repo, "a", "b"), { recursive: true });
  await assert.rejects(
    () => exportSession({ session_id: "abc", out: join(repo, "a", "b", "raw.json") }, { MUSE_COMMAND: EXPORT_FIXTURE }),
    /git work tree/,
  );
  assert.ok(!existsSync(join(repo, "a", "b", "raw.json")));
});
test("exportSession recusa symlink que aponta para dentro de um repo", async () => {
  const repo = scratch();
  mkdirSync(join(repo, ".git"));
  const outside = scratch();
  symlinkSync(repo, join(outside, "link"));
  await assert.rejects(
    () => exportSession({ session_id: "abc", out: join(outside, "link", "raw.json") }, { MUSE_COMMAND: EXPORT_FIXTURE }),
    /git work tree/,
  );
});
test("exportSession aceita out explícito fora de repo e workspace", async () => {
  const dir = scratch();
  const r = await exportSession(
    { session_id: "abc", out: join(dir, "ok.json"), workspace: scratch() },
    { MUSE_COMMAND: EXPORT_FIXTURE },
  );
  assert.equal(r.path, join(dir, "ok.json"));
  assert.ok(existsSync(r.path));
});
