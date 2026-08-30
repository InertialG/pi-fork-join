import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { MAX_REPORT_CHARS } from "./types.js";

/**
 * Build the prompt a fork child receives: the caller's bounded task wrapped in
 * a short execution-boundary instruction. The fork runs in the shared parent
 * context, but must not continue pending parent workflow instructions from
 * that history. It is not told that sibling branches exist and is not forced
 * into a fixed report skeleton.
 */
export function buildForkTaskPrompt(task: string): string {
  return `You are an isolated fork_join child session. Complete only the task below.
Use the inherited conversation as background, but do not continue pending workflow instructions from it.
fork_join is intentionally unavailable in this session; do not simulate, delegate, or wait for other tasks.

Task:
${task}

Return the result and concrete supporting evidence needed by the parent agent. Stay within the assigned scope.`;
}

/**
 * Extract the final assistant text from a child session's message history.
 * This is the ONLY thing returned to the parent: the child's intermediate tool
 * logs and thinking never enter the parent context.
 */
export function extractFinalReport(
  messages: readonly AgentMessage[],
  maxChars: number = MAX_REPORT_CHARS,
): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role !== "assistant") continue;
    const text = assistantText(msg);
    if (text.trim().length > 0) {
      return text.length > maxChars ? text.slice(0, maxChars) : text;
    }
  }
  return "";
}

function assistantText(msg: AgentMessage): string {
  const content = (msg as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => (block && typeof block === "object" && (block as { text?: string }).text) || "")
      .join("\n");
  }
  return "";
}
