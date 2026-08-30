import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const execFileAsync = promisify(execFile);

export interface Worktree {
  /** Repository top-level directory (from `git rev-parse --show-toplevel`). */
  root: string;
  /** The worktree's working directory. */
  path: string;
}

/**
 * Detect the git repository top-level for `cwd`. Returns null when not inside
 * a git repository (or git is unavailable). Used to decide whether write-fork
 * worktree isolation is possible.
 */
export async function detectRepoRoot(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", cwd, "rev-parse", "--show-toplevel"],
      { timeout: 5000 },
    );
    const trimmed = stdout.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Create a detached git worktree at HEAD in a fresh temp directory.
 *
 * A worktree shares the repository's git objects but has its own working tree,
 * so a write fork can edit files without racing the parent (or other forks).
 * It intentionally forks from the last commit: uncommitted parent changes are
 * NOT carried in. This is the documented isolation contract for write forks.
 *
 * The worktree is created on a detached HEAD (no new branch ref is needed
 * because forks report changes back rather than pushing a branch).
 */
export async function createWorktree(root: string): Promise<Worktree> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-fork-join-"));
  await execFileAsync(
    "git",
    ["-C", root, "worktree", "add", "--detach", dir],
    { timeout: 15_000 },
  );
  return { root, path: dir };
}

/**
 * Remove a worktree, then best-effort delete the temp dir.
 * Swallows cleanup errors so a failed join does not mask real fork failures.
 */
export async function removeWorktree(wt: Worktree): Promise<void> {
  try {
    await execFileAsync(
      "git",
      ["-C", wt.root, "worktree", "remove", "--force", wt.path],
      { timeout: 15_000 },
    );
  } catch {
    /* ignore */
  }
  try {
    await fs.promises.rm(wt.path, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
