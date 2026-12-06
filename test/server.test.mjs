import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const fx = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const INDEX = fileURLToPath(new URL("../dist/index.js", import.meta.url));

async function connect(museCommand) {
  const client = new Client({ name: "test", version: "0.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [INDEX],
    env: { ...process.env, MUSE_COMMAND: museCommand },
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
