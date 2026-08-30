import { buildSessionContext, type SessionEntry } from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

/**
 * Minimal structural view of a session manager needed to resolve the fork base.
 *
 * `ctx.sessionManager` exposes more, but typing against a small structural
 * interface keeps this module decoupled and unit-testable.
 */
export interface ForkBaseSession {
  getBranch(): readonly SessionEntry[];
  getEntries(): SessionEntry[];
}

/**
 * True when a session entry is an assistant message containing a tool call
 * whose id matches `toolCallId`. Used to locate the current `fork_join` call.
 */
export function containsToolCall(entry: SessionEntry, toolCallId: string): boolean {
  if (entry.type !== "message") return false;
  const msg = entry.message;
  if (msg.role !== "assistant") return false;
  const content = (msg as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  return content.some((block) => {
    if (!block || typeof block !== "object") return false;
    const b = block as { type?: unknown; id?: unknown };
    return b.type === "toolCall" && b.id === toolCallId;
  });
}

/**
 * Locate the assistant message entry containing the current `fork_join` tool
 * call and return its `parentId` — the shared fork base for every branch.
 *
 * Walking the active branch from the end means the returned base is the entry
 * immediately *before* the `fork_join` call, so the call itself, its sibling
 * tasks, and any parallel-status text never enter a child context.
 *
 * Returns `null` when the call is the very first message (empty history), which
 * callers must interpret as "no prior context". Throws instead of silently
 * falling back to the current leaf when the call cannot be located or when the
 * id is ambiguous.
 */
export function findForkBaseEntryId(
  sessionManager: ForkBaseSession,
  toolCallId: string,
): string | null {
  const branch = sessionManager.getBranch();
  let parentId: string | null | undefined;
  let matches = 0;

  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i];
    if (!containsToolCall(entry, toolCallId)) continue;
    matches += 1;
    parentId = entry.parentId;
  }

  if (matches === 0) {
    throw new Error(`Cannot locate fork_join call entry: ${toolCallId}`);
  }
  if (matches > 1) {
    throw new Error(`Multiple fork_join call entries found for id: ${toolCallId}`);
  }
  return parentId ?? null;
}

/**
 * Resolve the shared-prefix context for all forks: every session entry from the
 * root up to (and including) the fork base, i.e. everything before the current
 * `fork_join` call.
 *
 * Uses Pi's own `buildSessionContext` so compaction, branch summaries, custom
 * messages, and entry-to-message conversion follow Pi's original rules — this
 * module never decides what history is "trustworthy" or drops prior fork
 * results. It only converts entries on the base path into LLM `AgentMessage`s.
 *
 * The base is validated to be on the active branch because `buildSessionContext`
 * silently falls back to the current leaf for an unknown id; that fallback would
 * re-leak the running `fork_join` call into children and is explicitly rejected.
 */
export function resolveForkBaseContext(
  sessionManager: ForkBaseSession,
  forkBaseId: string | null,
): AgentMessage[] {
  if (forkBaseId !== null) {
    const onBranch = sessionManager.getBranch().some((e) => e.id === forkBaseId);
    if (!onBranch) {
      throw new Error(`Fork base entry not on the active branch: ${forkBaseId}`);
    }
  }
  const context = buildSessionContext(sessionManager.getEntries(), forkBaseId);
  return context.messages;
}

/**
 * Deep-clone a message so a child session can never mutate the parent's
 * history (or a sibling's seeded copy).
 */
export function cloneMessage<T>(value: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch {
      /* fall through to JSON clone */
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}
