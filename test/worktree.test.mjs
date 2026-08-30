import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSource } from "./load-source.mjs";

function gitAvailable() {
  try {
    execFileSync("git", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const hasGit = gitAvailable();

function runGit(dir, args) {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf-8" }).trim();
}

let mod;
let cleanup;
test.before(async () => {
  const loaded = await loadSource("src/worktree.ts");
  mod = loaded.mod;
  cleanup = loaded.cleanup;
});
test.after(() => cleanup());

test("detectRepoRoot returns null outside a git repo", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-wt-"));
  try {
    const root = await mod.detectRepoRoot(tmp);
    assert.equal(root, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("worktree create/remove round-trips inside a git repo", { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-wt-"));
  runGit(tmp, ["init", "-q", "-b", "main"]);
  runGit(tmp, ["config", "user.email", "test@example.com"]);
  runGit(tmp, ["config", "user.name", "test"]);
  fs.writeFileSync(path.join(tmp, "a.txt"), "hello\n");
  runGit(tmp, ["add", "."]);
  runGit(tmp, ["commit", "-q", "-m", "initial"]);

  try {
    const root = await mod.detectRepoRoot(tmp);
    assert.equal(path.resolve(root), path.resolve(tmp));

    const wt = await mod.createWorktree(root);
    assert.ok(fs.existsSync(wt.path), "worktree dir must exist");
    assert.ok(fs.existsSync(path.join(wt.path, "a.txt")), "worktree inherits committed files");
    assert.equal(path.resolve(runGit(wt.path, ["rev-parse", "--show-toplevel"])), path.resolve(wt.path));

    // A write in the worktree must not touch the parent working tree.
    fs.writeFileSync(path.join(wt.path, "changed.txt"), "worktree-only\n");
    assert.ok(!fs.existsSync(path.join(tmp, "changed.txt")), "worktree edits must not leak to parent");

    await mod.removeWorktree(wt);
    assert.ok(!fs.existsSync(wt.path), "worktree dir must be removed after cleanup");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("createWorktree is independent per call (two worktrees do not share working trees)", { skip: !hasGit }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fj-wt-"));
  runGit(tmp, ["init", "-q", "-b", "main"]);
  runGit(tmp, ["config", "user.email", "test@example.com"]);
  runGit(tmp, ["config", "user.name", "test"]);
  fs.writeFileSync(path.join(tmp, "a.txt"), "hello\n");
  runGit(tmp, ["add", "."]);
  runGit(tmp, ["commit", "-q", "-m", "initial"]);

  const wt1 = await mod.createWorktree(tmp);
  const wt2 = await mod.createWorktree(tmp);
  try {
    fs.writeFileSync(path.join(wt1.path, "only-one.txt"), "x");
    assert.ok(!fs.existsSync(path.join(wt2.path, "only-one.txt")), "fork A file must not appear in fork B");
    fs.writeFileSync(path.join(wt2.path, "only-two.txt"), "x");
    assert.ok(!fs.existsSync(path.join(wt1.path, "only-two.txt")));
  } finally {
    await mod.removeWorktree(wt1);
    await mod.removeWorktree(wt2);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
