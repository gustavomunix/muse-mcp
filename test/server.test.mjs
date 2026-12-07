import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const fx = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const INDEX = fileURLToPath(new URL("../dist/index.js", import.meta.url));

async function connect(museCommand, extraEnv = {}) {
  const client = new Client({ name: "test", version: "0.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [INDEX],
    env: { ...process.env, MUSE_COMMAND: museCommand, ...extraEnv },
  });
  await client.connect(transport);
  return client;
}

let client;
before(async () => {
  client = await connect(fx("muse-ok"));
});
after(async () => {
  await client?.close();
});

test("servidor expõe as quatro tools", async () => {
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["muse_exec", "muse_export", "muse_resume", "muse_status"]);
});

test("muse_status devolve version e login_healthy", async () => {
  const out = await client.callTool({ name: "muse_status", arguments: {} });
  assert.equal(out.isError, undefined);
  assert.equal(typeof JSON.parse(out.content[0].text).login_healthy, "boolean");
});

test("muse_status não quebra quando o binário não existe", async () => {
  const c = await connect("/nonexistent/muse-binary");
  try {
    const out = await c.callTool({ name: "muse_status", arguments: {} });
    assert.equal(out.isError, undefined);
    const body = JSON.parse(out.content[0].text);
    assert.equal(body.login_healthy, false);
    assert.equal(typeof body.version, "string");
  } finally {
    await c.close();
  }
});

test("muse_export recusa path dentro do cwd do servidor por padrão", async () => {
  const out = await client.callTool({
    name: "muse_export",
    arguments: { session_id: "abc", out: "./inside-workspace.json" },
  });
  assert.equal(out.isError, true);
});

const BIN = fx("bin/muse");
const SID = "01a24dd2-3728-75d3-a425-363346850392";
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const waitFor = async (pred, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return pred();
};

test("muse_export não expõe mais o parâmetro workspace", async () => {
  const tool = (await client.listTools()).tools.find((t) => t.name === "muse_export");
  assert.equal(tool.inputSchema.properties.workspace, undefined);
});

test("muse_exec com exit != 0 é isError e mantém session_id e hint", async () => {
  const c = await connect(BIN, { MODE: "FAIL_SID" });
  try {
    const out = await c.callTool({ name: "muse_exec", arguments: { prompt: "oi" } });
    assert.equal(out.isError, true);
    assert.equal(out.structuredContent.exit_code, 1);
    assert.equal(out.structuredContent.session_id, SID);
    assert.match(out.structuredContent.hint, /muse_resume/);
  } finally {
    await c.close();
  }
});

test("muse_exec com timeout é isError com timeout=true", async () => {
  const c = await connect(BIN, { MODE: "SLOW_SID" });
  try {
    const out = await c.callTool({ name: "muse_exec", arguments: { prompt: "oi", timeout_ms: 300 } });
    assert.equal(out.isError, true);
    assert.equal(out.structuredContent.timeout, true);
    assert.equal(out.structuredContent.exit_code, 124);
    assert.equal(out.structuredContent.session_id, SID);
  } finally {
    await c.close();
  }
});

test("muse_exec com sucesso não é isError", async () => {
  const c = await connect(BIN, { MODE: "OK" });
  try {
    const out = await c.callTool({ name: "muse_exec", arguments: { prompt: "oi" } });
    assert.equal(out.isError, undefined);
    assert.equal(out.structuredContent.text, "resposta final");
  } finally {
    await c.close();
  }
});

test("muse_exec recusa timeout_ms acima de 4 horas", async () => {
  const out = await client.callTool({ name: "muse_exec", arguments: { prompt: "oi", timeout_ms: 14_400_001 } });
  assert.equal(out.isError, true);
});

test("instruções mandam usar muse_resume em vez de repetir muse_exec", () => {
  assert.match(client.getInstructions(), /never call muse_exec again with the same task/);
});

for (const how of ["cancel", "close"]) {
  test(`${how} do cliente mata o processo muse em andamento`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "muse-srv-"));
    const pidFile = join(dir, "pid");
    const c = await connect(BIN, { MODE: "SLOW_SID", PID_FILE: pidFile });
    const ac = new AbortController();
    const call = c
      .callTool({ name: "muse_exec", arguments: { prompt: "oi", timeout_ms: 60_000 } }, { signal: ac.signal })
      .catch(() => {});
    try {
      assert.ok(await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, "utf8") !== ""));
      const pid = Number(readFileSync(pidFile, "utf8"));
      if (how === "cancel") ac.abort();
      else await c.close();
      assert.ok(await waitFor(() => !alive(pid)), `muse pid ${pid} sobreviveu ao ${how}`);
    } finally {
      ac.abort();
      await call;
      await c.close();
    }
  });
}
