import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSource } from "./load-source.mjs";

let loadConfig;
let cleanup;

test.before(async () => {
  const stub = `export function getAgentDir() { return process.env.PI_FORK_JOIN_TEST_AGENT_DIR; }\n`;
  const loaded = await loadSource("src/config.ts", {
    stubDeps: { "@earendil-works/pi-coding-agent": stub },
  });
  loadConfig = loaded.mod.loadConfig;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

function withEnv(dir, fn) {
  const prev = process.env.PI_FORK_JOIN_TEST_AGENT_DIR;
  process.env.PI_FORK_JOIN_TEST_AGENT_DIR = dir;
  try {
    fn();
  } finally {
    if (prev === undefined) delete process.env.PI_FORK_JOIN_TEST_AGENT_DIR;
    else process.env.PI_FORK_JOIN_TEST_AGENT_DIR = prev;
  }
}

test("loadConfig uses defaults with no settings files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-cfg-"));
  withEnv(tmp, () => {
    assert.deepEqual(loadConfig(tmp), {
      defaultMaxConcurrency: 4,
      costFooter: true,
      leanChildren: true,
    });
  });
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("loadConfig merges project over global and clamps defaultMaxConcurrency", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-cfg-"));
  const agentDir = path.join(tmp, "agent");
  const project = path.join(tmp, "project");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(path.join(project, ".pi"), { recursive: true });
  fs.writeFileSync(
    path.join(agentDir, "settings.json"),
    JSON.stringify({ "pi-fork-join": { defaultMaxConcurrency: 2, costFooter: false } }),
  );
  fs.writeFileSync(
    path.join(project, ".pi", "settings.json"),
    JSON.stringify({ "pi-fork-join": { defaultMaxConcurrency: 99 } }),
  );
  withEnv(agentDir, () => {
    const cfg = loadConfig(project);
    assert.equal(cfg.defaultMaxConcurrency, 99);
    assert.equal(cfg.costFooter, false);
    assert.equal(cfg.leanChildren, true);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("loadConfig ignores non-integer and non-boolean values", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-cfg-"));
  const agentDir = path.join(tmp, "agent");
  const project = path.join(tmp, "project");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(path.join(project, ".pi"), { recursive: true });
  fs.writeFileSync(
    path.join(agentDir, "settings.json"),
    JSON.stringify({
      "pi-fork-join": {
        defaultMaxConcurrency: "four",
        costFooter: "yes",
        leanChildren: false,
      },
    }),
  );
  withEnv(agentDir, () => {
    const cfg = loadConfig(project);
    assert.equal(cfg.defaultMaxConcurrency, 4);
    assert.equal(cfg.costFooter, true);
    assert.equal(cfg.leanChildren, false);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
});
