import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loginHealthy } from "../dist/core/login.js";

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
