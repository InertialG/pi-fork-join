import test from "node:test";
import assert from "node:assert/strict";
import { loadSource } from "./load-source.mjs";

let mod;
let cleanup;
test.before(async () => {
  const loaded = await loadSource("src/report.ts");
  mod = loaded.mod;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

test("buildForkTaskPrompt embeds the task and establishes the child boundary", () => {
  const prompt = mod.buildForkTaskPrompt("Review the migration for risk.");
  assert.ok(prompt.includes("Review the migration for risk."));
  assert.ok(prompt.includes("You are an isolated fork_join child session."));
  assert.ok(prompt.includes("do not continue pending workflow instructions"));
  assert.ok(prompt.includes("fork_join is intentionally unavailable"));
  assert.ok(prompt.includes("do not simulate, delegate, or wait for other tasks"));
  assert.ok(prompt.includes("Stay within the assigned scope."));
  // No forced report skeleton.
  for (const h of ["## Result", "## Output", "## Evidence", "## Learnings"]) {
    assert.ok(!prompt.includes(h), `prompt must not force ${h}`);
  }
  // No sibling count, position, or live parallel-status commentary.
  for (const meta of ["first child", "second child", "other branch is running", "tasks are running in parallel"]) {
    assert.ok(!prompt.includes(meta), `prompt must not include ${meta}`);
  }
});

test("extractFinalReport returns the last non-empty assistant message", () => {
  const messages = [
    { role: "user", content: "hi" },
    { role: "assistant", content: "first assistant" },
    { role: "toolResult", toolName: "read", content: "noise" },
    { role: "assistant", content: "## Result\nDone." },
  ];
  assert.equal(mod.extractFinalReport(messages), "## Result\nDone.");
});

test("extractFinalReport skips empty trailing assistant messages", () => {
  const messages = [
    { role: "user", content: "hi" },
    { role: "assistant", content: "" },
    { role: "assistant", content: "REAL REPORT" },
    { role: "assistant", content: "  " },
  ];
  assert.equal(mod.extractFinalReport(messages), "REAL REPORT");
});

test("extractFinalReport returns empty when no assistant text exists", () => {
  assert.equal(mod.extractFinalReport([{ role: "user", content: "x" }]), "");
  assert.equal(mod.extractFinalReport([]), "");
});

test("extractFinalReport truncates to maxChars", () => {
  const messages = [{ role: "assistant", content: "x".repeat(1000) }];
  const out = mod.extractFinalReport(messages, 100);
  assert.equal(out.length, 100);
});

test("extractFinalReport flattens content block arrays", () => {
  const messages = [
    { role: "assistant", content: [{ type: "text", text: "A" }, { type: "text", text: "B" }] },
  ];
  assert.equal(mod.extractFinalReport(messages), "A\nB");
});
