import { Type } from "@sinclair/typebox";
import { ModelRuntime, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadConfig } from "./config.js";
import { findForkBaseEntryId, resolveForkBaseContext } from "./context.js";
import { runFork } from "./fork-runner.js";
import { renderForkJoinCall, renderForkJoinResult } from "./render.js";
import { mapLimit } from "./scheduler.js";
import {
  DEFAULT_MAX_CONCURRENCY,
  MAX_MAX_CONCURRENCY,
  MAX_TASKS,
  type ForkJoinToolDetails,
  type ForkResult,
  type ForkTaskSpec,
} from "./types.js";
import { createWorktree, detectRepoRoot, removeWorktree, type Worktree } from "./worktree.js";

const TaskParams = Type.Object({
  id: Type.String({
    description:
      "Unique id for this task, used to correlate results. Keep it short and meaningful (e.g. 'data', 'concurrency').",
  }),
  task: Type.String({
    description:
      "The bounded task for the fork. Make the local goal self-contained but do NOT re-explain the shared context the fork already inherits. Say where the fork's decision authority ends; ambiguities should be surfaced back rather than resolved unilaterally.",
  }),
  write: Type.Optional(
    Type.Boolean({
      description:
        "If true the fork may call edit/write and runs isolated in its own git worktree. If false (default) the fork has no edit/write tools and runs in the shared working directory. NOTE: read-only still includes bash, which can create/delete files; read-only prevents edit/write-tool races between parallel forks, it is NOT a filesystem sandbox. The parent retains final authority and must not rely on a read-only fork being unable to touch files.",
    }),
  ),
});

const ForkJoinParams = Type.Object({
  tasks: Type.Array(TaskParams, {
    minItems: 1,
    maxItems: MAX_TASKS,
    description: "Independent tasks to run in parallel forks. Tasks MUST be mutually independent; do not batch sequentially dependent steps.",
  }),
  maxConcurrency: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: MAX_MAX_CONCURRENCY,
      description: `Concurrent fork limit (default ${DEFAULT_MAX_CONCURRENCY}, max ${MAX_MAX_CONCURRENCY}).`,
    }),
  ),
  write: Type.Optional(
    Type.Boolean({
      description:
        "Default write flag inherited by tasks that do not set one explicitly. Default false.",
    }),
  ),
});

function formatJoinText(details: ForkJoinToolDetails): string {
  const lines: string[] = [`fork_join: ${details.results.length} task(s), ${details.durationMs}ms`];
  for (const r of details.results) {
    if (r.status === "completed" && r.report) {
      lines.push(`\n=== [${r.id}]${r.write ? " (worktree)" : ""} ===\n${r.report}`);
    } else {
      lines.push(`\n=== [${r.id}] ${r.status}${r.error ? `: ${r.error}` : ""} ===`);
    }
  }
  return lines.join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "fork_join",
    label: "Fork/Join",
    description:
      "Run several independent stages concurrently from the parent context before the current call. Spawn forks that share the conversation up to, but excluding, the assistant message containing the current fork_join call; the current call and sibling task descriptions are not visible inside a branch. Each fork runs its task and returns only its final dense report; the parent remains responsible for synthesis and final edits. Use it to offload context-heavy independent investigations (explore separate subsystems, compare competing explanations, run independent reviews, collect evidence in parallel). IMPORTANT: forks still run bash (read-only forks only drop edit/write), so a fork can create/delete files; this is not a sandbox. Do not delegate destructive or security-sensitive work to a fork without awareness.",
    promptSnippet: "Run independent stages concurrently from the parent context before the current call",
    promptGuidelines: [
      "Use fork_join when two or more stages can be completed independently.",
      "Put all independent stages in one fork_join call.",
      "Each fork_join task must state its own local objective.",
      "Do not tell one fork_join task that another task is currently running.",
      "Do not use fork_join when one task requires another task's result.",
      "Each task inherits the parent conversation up to, but excluding, the assistant message containing the current fork_join call; the current call and sibling task descriptions are not visible inside a branch.",
    ],
    parameters: ForkJoinParams,
    renderCall: renderForkJoinCall,
    renderResult: renderForkJoinResult,
    executionMode: "sequential",

    async execute(toolCallId, params, signal, _onUpdate, ctx) {
      const started = Date.now();
      const config = loadConfig(ctx.cwd);

      // Locate the current fork_join call and resolve the shared prefix once.
      // Every branch starts from the entry before this call; the call itself,
      // sibling tasks, and any parallel-status text never enter a child.
      // Location failure is a hard error, never a silent fallback to the leaf.
      const forkBaseId = findForkBaseEntryId(ctx.sessionManager, toolCallId);
      const baseMessages = resolveForkBaseContext(ctx.sessionManager, forkBaseId);
      const maxConcurrency = Math.min(
        params.maxConcurrency ?? config.defaultMaxConcurrency,
        MAX_MAX_CONCURRENCY,
      );
      const defaultWrite = params.write ?? false;

      const tasks: ForkTaskSpec[] = params.tasks.map((t) => ({
        id: t.id,
        task: t.task,
        write: t.write ?? defaultWrite,
      }));

      const modelRuntime = await ModelRuntime.create({ signal });
      const worktrees: Worktree[] = [];

      const results = await mapLimit(tasks, maxConcurrency, async (task): Promise<ForkResult> => {
        let cwd = ctx.cwd;
        let worktree: Worktree | undefined;

        if (task.write) {
          const root = await detectRepoRoot(ctx.cwd);
          if (!root) {
            return {
              id: task.id,
              task: task.task,
              write: true,
              status: "failed",
              toolCalls: 0,
              turns: 0,
              durationMs: 0,
              error:
                "write fork requires a git repository for worktree isolation; none found at the current directory.",
              worktreeUsed: false,
            };
          }
          try {
            worktree = await createWorktree(root);
          } catch (err) {
            return {
              id: task.id,
              task: task.task,
              write: true,
              status: "failed",
              toolCalls: 0,
              turns: 0,
              durationMs: 0,
              error: `worktree isolation failed: ${err instanceof Error ? err.message : String(err)}`,
              worktreeUsed: false,
            };
          }
          worktrees.push(worktree);
          cwd = worktree.path;
        }

        try {
          return await runFork({
            id: task.id,
            task: task.task,
            write: task.write,
            cwd,
            baseMessages,
            model: ctx.model,
            thinkingLevel: ctx.thinkingLevel,
            modelRuntime,
            leanChildren: config.leanChildren,
            signal,
          });
        } finally {
          if (worktree) await removeWorktree(worktree);
        }
      });

      const details: ForkJoinToolDetails = {
        status: "completed",
        results,
        durationMs: Date.now() - started,
        maxConcurrency,
      };

      return {
        content: [{ type: "text", text: formatJoinText(details) }],
        details,
      };
    },
  });
}
