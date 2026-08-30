import { Text } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { ForkJoinToolDetails, ForkResult } from "./types.js";

/** Compact one-line header for the fork_join tool call. */
export function renderForkJoinCall(
  args: { tasks?: { id?: string; write?: boolean }[] },
  theme: Theme,
  _context: unknown,
): Text {
  const n = args.tasks?.length ?? 0;
  const writes = (args.tasks ?? []).filter((t) => t.write).length;
  const text = new Text("", 0, 0);
  let content = theme.fg("toolTitle", theme.bold("fork_join "));
  content += theme.fg("accent", `${n}`);
  content += " forks";
  if (writes > 0) content += theme.fg("dim", ` (${writes} write/worktree)`);
  text.setText(content);
  return text;
}

/** Renders fork results with per-fork status lines; expanded shows reports. */
export function renderForkJoinResult(
  result: { details?: ForkJoinToolDetails; isError?: boolean },
  options: { expanded: boolean },
  theme: Theme,
  _context: unknown,
): Text {
  const text = new Text("", 0, 0);
  const details = result.details;
  if (!details) {
    text.setText(theme.fg("dim", "fork_join: no details"));
    return text;
  }
  const lines: string[] = [];
  for (const r of details.results) {
    lines.push(renderResultLine(r, theme));
    if (options.expanded && r.report) {
      lines.push(...r.report.split("\n").slice(0, 20).map((l) => `  ${l}`));
    }
  }
  const total = details.results.length;
  const done = details.results.filter((r) => r.status === "completed").length;
  lines.push(theme.fg("dim", `${done}/${total} completed in ${details.durationMs}ms`));
  text.setText(lines.join("\n"));
  return text;
}

function renderResultLine(r: ForkResult, theme: Theme): string {
  const color: "success" | "warning" | "error" =
    r.status === "completed" ? "success" : r.status === "cancelled" ? "warning" : "error";
  let line = `${theme.fg("accent", r.id)} ${theme.fg(color, r.status)}`;
  if (r.write) line += theme.fg("dim", " (worktree)");
  line += theme.fg("dim", ` · ${r.turns}t ${r.toolCalls}tc ${r.durationMs}ms`);
  if (r.error) line += theme.fg("error", ` ${r.error}`);
  return line;
}
