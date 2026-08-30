import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  SessionManager,
  SettingsManager,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { cloneMessage } from "./context.js";
import { buildForkTaskPrompt, extractFinalReport } from "./report.js";
import { resolveTools } from "./tool-policy.js";
import { MAX_REPORT_CHARS, type ForkResult } from "./types.js";

export interface RunForkOptions {
  id: string;
  task: string;
  write: boolean;
  /** Effective working directory: shared parent cwd, or a worktree path. */
  cwd: string;
  /**
   * Shared-prefix context (root → fork base) already resolved from the parent
   * session. Every branch starts from the same array; each fork gets its own
   * deep-cloned copy so children can never mutate each other or the parent.
   */
  baseMessages: readonly AgentMessage[];
  model?: unknown;
  thinkingLevel?: unknown;
  modelRuntime: unknown;
  /** Lean children: load only the base system prompt + project AGENTS.md. */
  leanChildren: boolean;
  signal?: AbortSignal;
}

/**
 * Run one fork as an in-process AgentSession.
 *
 * The child is a fresh, in-memory session. We seed `agent.state.messages` with
 * the parent's shared prefix (zero-copy context, no JSONL round-trip, no
 * process spawn), then run `prompt()` with the task. Only the final assistant
 * report is returned to the caller.
 *
 * Concurrency note: LLM/tool work here is all async I/O, so several such child
 * sessions genuinely overlap on the single event loop. The parent's context
 * window only ever receives each child's final report.
 */
export async function runFork(opts: RunForkOptions): Promise<ForkResult> {
  const started = Date.now();
  let session: AgentSession | undefined;
  let unsubscribe: (() => void) | undefined;

  try {
    const loader = new DefaultResourceLoader({
      cwd: opts.cwd,
      agentDir: getAgentDir(),
      noExtensions: opts.leanChildren,
      noSkills: opts.leanChildren,
      noPromptTemplates: opts.leanChildren,
      noThemes: opts.leanChildren,
    });
    await loader.reload();

    const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false } });

    const created = await createAgentSession({
      cwd: opts.cwd,
      model: opts.model as never,
      thinkingLevel: opts.thinkingLevel as never,
      tools: resolveTools(opts.write),
      modelRuntime: opts.modelRuntime as never,
      resourceLoader: loader,
      settingsManager,
      sessionManager: SessionManager.inMemory(opts.cwd),
    });
    session = created.session;

    // Seed the shared prefix. Clone per fork so concurrent children and the
    // parent each own independent message objects.
    session.agent.state.messages = opts.baseMessages.map(cloneMessage);

    // Propagate cancellation to the child.
    const signal = opts.signal;
    const onAbort = (): void => {
      void session?.abort();
    };
    if (signal) {
      if (signal.aborted) void session.abort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }

    let toolCalls = 0;
    let turns = 0;
    unsubscribe = session.subscribe((ev) => {
      if (ev.type === "tool_execution_start") toolCalls += 1;
      else if (ev.type === "turn_end") turns += 1;
    });

    await session.prompt(buildForkTaskPrompt(opts.task));

    if (signal) signal.removeEventListener("abort", onAbort);

    const report = extractFinalReport(session.messages as AgentMessage[], MAX_REPORT_CHARS);
    const status = signal?.aborted ? "cancelled" : "completed";

    return {
      id: opts.id,
      task: opts.task,
      write: opts.write,
      status,
      report,
      toolCalls,
      turns,
      durationMs: Date.now() - started,
      worktreeUsed: opts.write,
    };
  } catch (err) {
    return {
      id: opts.id,
      task: opts.task,
      write: opts.write,
      status: "failed",
      toolCalls: 0,
      turns: 0,
      durationMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
      worktreeUsed: opts.write,
    };
  } finally {
    unsubscribe?.();
    session?.dispose();
  }
}
