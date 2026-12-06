import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { exportSession } from "../dist/core/export.js";

const EXPORT_FIXTURE = fileURLToPath(new URL("./fixtures/muse-export", import.meta.url));

test("exportSession usa diretório temporário por default", async () => {
  const r = await exportSession({ session_id: "abc-123" }, { MUSE_COMMAND: EXPORT_FIXTURE });
  assert.ok(!r.path.startsWith("/repo/"));
  assert.ok(r.path.startsWith(tmpdir()));
  assert.ok(existsSync(r.path));
});
test("exportSession recusa out dentro do workspace", async () => {
  await assert.rejects(
    () => exportSession({ session_id: "abc", out: "/repo/raw.json", workspace: "/repo" }),
    /workspace/,
  );
});
test("exportSession recusa out com .. que escapa para dentro do workspace", async () => {
  await assert.rejects(
    () => exportSession({ session_id: "abc", out: "/tmp/../repo/raw.json", workspace: "/repo" }),
    /workspace/,
  );
});
