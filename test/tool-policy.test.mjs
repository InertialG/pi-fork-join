import test from "node:test";
import assert from "node:assert/strict";
import { loadSource } from "./load-source.mjs";

let mod;
let cleanup;
test.before(async () => {
  const loaded = await loadSource("src/tool-policy.ts");
  mod = loaded.mod;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

test("read-only forks never get edit/write", () => {
  const tools = mod.resolveTools(false);
  assert.ok(tools.includes("read"));
  assert.ok(!tools.includes("edit"), "read-only must not include edit");
  assert.ok(!tools.includes("write"), "read-only must not include write");
  assert.ok(tools.includes("bash"), "read-only keeps bash for investigation");
});

test("write forks get edit/write", () => {
  const tools = mod.resolveTools(true);
  assert.ok(tools.includes("edit"));
  assert.ok(tools.includes("write"));
  assert.ok(tools.includes("read"));
});
