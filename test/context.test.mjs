import test from "node:test";
import assert from "node:assert/strict";
import { loadSource } from "./load-source.mjs";

// context.ts imports only `buildSessionContext` (value) plus type-only symbols
// from pi-coding-agent, so one small stub suffices.
const piCodingStub = `
  export function buildSessionContext(entries, leafId) {
    return { messages: [{ role: "user", content: "resolved", leafId }] };
  }
`;

let mod;
let cleanup;
test.before(async () => {
  const loaded = await loadSource("src/context.ts", {
    stubDeps: { "@earendil-works/pi-coding-agent": piCodingStub },
  });
  mod = loaded.mod;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

function makeEntry(id, parentId, message) {
  return { type: "message", id, parentId, timestamp: "0", message };
}

// Parent history:
//   user:   "COMMON"
//   ass't:  "A and B now run in parallel" + toolCall fork_join
const common = makeEntry("e0", null, { role: "user", content: "COMMON", timestamp: 0 });
const forkCall = makeEntry("e1", "e0", {
  role: "assistant",
  content: [
    { type: "text", text: "A and B now run in parallel" },
    { type: "toolCall", id: "fork-call", name: "fork_join", arguments: {} },
  ],
  timestamp: 1,
});

function makeSession(branch = [common, forkCall]) {
  return {
    getBranch: () => branch,
    getEntries: () => branch,
  };
}

test("findForkBaseEntryId returns the parent of the fork_join entry", () => {
  const sm = makeSession();
  assert.equal(mod.findForkBaseEntryId(sm, "fork-call"), "e0");
});

test("findForkBaseEntryId returns null when the call is the first message", () => {
  const rootCall = makeEntry("r0", null, {
    role: "assistant",
    content: [{ type: "toolCall", id: "fork-call", name: "fork_join", arguments: {} }],
    timestamp: 0,
  });
  const sm = makeSession([rootCall]);
  assert.equal(mod.findForkBaseEntryId(sm, "fork-call"), null);
});

test("findForkBaseEntryId throws when the call id is not found", () => {
  const sm = makeSession();
  assert.throws(
    () => mod.findForkBaseEntryId(sm, "missing"),
    /Cannot locate fork_join call entry: missing/,
  );
});

test("findForkBaseEntryId throws when multiple entries share the call id", () => {
  const dup = makeEntry("e2", "e1", {
    role: "assistant",
    content: [{ type: "toolCall", id: "fork-call", name: "fork_join", arguments: {} }],
    timestamp: 2,
  });
  const sm = makeSession([common, forkCall, dup]);
  assert.throws(
    () => mod.findForkBaseEntryId(sm, "fork-call"),
    /Multiple fork_join call entries found/,
  );
});

test("containsToolCall only matches assistant toolCall blocks", () => {
  assert.equal(mod.containsToolCall(forkCall, "fork-call"), true);
  assert.equal(mod.containsToolCall(forkCall, "other"), false);
  assert.equal(mod.containsToolCall(common, "fork-call"), false);
  // Non-message entries are never matches.
  assert.equal(
    mod.containsToolCall({ type: "custom", id: "x", parentId: null, timestamp: "0", customType: "t" }, "fork-call"),
    false,
  );
});

test("resolveForkBaseContext delegates to Pi's buildSessionContext", () => {
  const sm = makeSession();
  const messages = mod.resolveForkBaseContext(sm, "e0");
  assert.equal(messages[0].content, "resolved");
  assert.equal(messages[0].leafId, "e0");
});

test("resolveForkBaseContext passes null for empty-history base", () => {
  const sm = makeSession();
  const messages = mod.resolveForkBaseContext(sm, null);
  assert.equal(messages[0].leafId, null);
});

test("resolveForkBaseContext rejects a base not on the active branch", () => {
  const sm = makeSession([common]); // branch is [common] only
  assert.throws(
    () => mod.resolveForkBaseContext(sm, "e1"),
    /not on the active branch/,
  );
});
