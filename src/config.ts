import { existsSync, readFileSync } from "node:fs";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

const SETTINGS_KEY = "pi-fork-join";

export interface ForkJoinConfig {
  /** Default maxConcurrency when a call omits it. */
  defaultMaxConcurrency: number;
  /** Show fork cost as an extra dimmed footer status line. */
  costFooter: boolean;
  /** When true, children never load extensions/skills/prompts/themes. */
  leanChildren: boolean;
}

export const DEFAULT_CONFIG: ForkJoinConfig = {
  defaultMaxConcurrency: 4,
  costFooter: true,
  leanChildren: true,
};

function readNamespacedConfig(settingsPath: string): Partial<ForkJoinConfig> {
  if (!existsSync(settingsPath)) return {};
  try {
    const raw = JSON.parse(readFileSync(settingsPath, "utf-8")) as Record<string, unknown>;
    const nested = raw[SETTINGS_KEY];
    if (!nested || typeof nested !== "object" || Array.isArray(nested)) return {};
    const cfg = nested as Record<string, unknown>;
    const parsed: Partial<ForkJoinConfig> = {};
    if (typeof cfg.defaultMaxConcurrency === "number" && Number.isInteger(cfg.defaultMaxConcurrency)) {
      parsed.defaultMaxConcurrency = cfg.defaultMaxConcurrency;
    }
    if (typeof cfg.costFooter === "boolean") parsed.costFooter = cfg.costFooter;
    if (typeof cfg.leanChildren === "boolean") parsed.leanChildren = cfg.leanChildren;
    return parsed;
  } catch {
    return {};
  }
}

/** Load the `pi-fork-join` settings namespace, merging global + project (project wins). */
export function loadConfig(cwd: string): ForkJoinConfig {
  const agentDir = getAgentDir();
  const global = readNamespacedConfig(agentDir + "/settings.json");
  const project = readNamespacedConfig(cwd + "/.pi/settings.json");
  return { ...DEFAULT_CONFIG, ...global, ...project };
}
