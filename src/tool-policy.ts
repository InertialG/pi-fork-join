import { FULL_TOOLS, READ_ONLY_TOOLS } from "./types.js";

/**
 * Resolve the tool allowlist for a fork.
 *
 * Read-only forks (the default) deliberately exclude `edit`/`write`. Since no
 * fork can mutate the shared working tree, concurrent forks cannot clobber each
 * other regardless of scheduling. Write forks gain `edit`/`write`, but only run
 * against their own isolated git worktree.
 */
export function resolveTools(write: boolean): string[] {
  return write ? [...FULL_TOOLS] : [...READ_ONLY_TOOLS];
}
