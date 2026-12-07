import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { getVersion, listModels, loginHealthy } from "../dist/core/login.js";

const fx = (n) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const FIXTURE_GOOD = fx("muse-ok");
const FIXTURE_FAIL = fx("muse-fail");
const FIXTURE_SLOW = fx("muse-sleep");

test("loginHealthy é true quando muse usage sai 0 e false quando sai 1", async () => {
  assert.equal(await loginHealthy(2000, { MUSE_COMMAND: FIXTURE_GOOD }), true);
  assert.equal(await loginHealthy(2000, { MUSE_COMMAND: FIXTURE_FAIL }), false);
});
test("loginHealthy é false em timeout, sem lançar", async () => {
  assert.equal(await loginHealthy(10, { MUSE_COMMAND: FIXTURE_SLOW }), false);
});
test("getVersion e listModels respeitam timeout", async () => {
  const t0 = Date.now();
  await assert.rejects(() => getVersion({ MUSE_COMMAND: FIXTURE_SLOW }, 50));
  assert.deepEqual(await listModels({ MUSE_COMMAND: FIXTURE_SLOW }, 50), []);
  assert.ok(Date.now() - t0 < 900, "timeout não foi aplicado");
});
test("listModels extrai os IDs da saída real de muse exec --list-models", async () => {
  assert.deepEqual(await listModels({ MUSE_COMMAND: fx("muse-list") }), [
    "muse-wonder-1.0",
    "muse-wonder-1.0-contributor",
    "muse-wonder-full-1.0-contributor",
    "muse-wonder-full-1.0",
    "muse-ember-1.0",
    "muse-spark-1.3",
    "muse-spark-1.3-contributor",
    "muse-spark-1.2",
    "muse-spark-1.2-contributor",
  ]);
});
