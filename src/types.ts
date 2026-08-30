/**
 * Shared types for the pi-fork-join extension.
 */

export type ForkStatus = "completed" | "failed" | "cancelled";

/** A single task to run in an isolated fork. */
export interface ForkTaskSpec {
  id: string;
  task: string;
  /** If true, the fork may edit/write files and is isolated in a git worktree. */
  write: boolean;
}

/** Per-fork runtime state while it runs. */
export interface ForkTaskRuntime extends ForkTaskSpec {
  /** Effective working directory (shared parent cwd, or a git worktree path for write forks). */
  cwd: string;
  worktreePath?: string;
}

/** Result collected from a completed/failed fork. */
export interface ForkResult {
  id: string;
  task: string;
  write: boolean;
  status: ForkStatus;
  /** Final assistant report text (truncated). Absent on failure. */
  report?: string;
  toolCalls: number;
  turns: number;
  durationMs: number;
  error?: string;
  /** True when the fork ran inside its own git worktree. */
  worktreeUsed: boolean;
  /** Non-fatal note, e.g. worktree fallback happened. */
  isolationWarning?: string;
}

export interface ForkJoinToolDetails {
  status: "completed";
  results: ForkResult[];
  durationMs: number;
  maxConcurrency: number;
}

export const DEFAULT_MAX_CONCURRENCY = 4;
export const MAX_MAX_CONCURRENCY = 8;
export const MAX_TASKS = 8;
export const MAX_REPORT_CHARS = 16_000;

/** Tools available to a read-only fork. No edit/write, so no concurrent-clobber race. */
export const READ_ONLY_TOOLS = ["read", "bash", "grep", "find", "ls"] as const;
/** Tools additionally enabled for a write fork (isolated in a git worktree). */
export const WRITE_TOOLS = ["edit", "write"] as const;
export const FULL_TOOLS = [...READ_ONLY_TOOLS, ...WRITE_TOOLS];
