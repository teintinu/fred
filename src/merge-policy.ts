import { spawnSync } from "node:child_process";
import type { MergePolicy, Store } from "./store";

export const MERGE_CONFIG_PATH = ".fred/config.yaml";
export const MERGE_SETTING_KEY = "planning.implementation_merge";

function validPolicy(value: unknown): value is MergePolicy {
  return value === "pm" || value === "po";
}

export function parseWorkspaceMergePolicy(content: string): MergePolicy | null {
  let inPlanning = false;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (/^planning:\s*$/.test(line)) {
      inPlanning = true;
      continue;
    }
    if (/^\S/.test(line)) inPlanning = false;
    const match = line.match(/^\s*implementation_merge:\s*(pm|po)\s*$/i);
    if (match && (inPlanning || /^implementation_merge:/.test(line.trim()))) {
      return match[1]!.toLowerCase() as MergePolicy;
    }
  }
  return null;
}

export function readWorkspaceMergePolicy(root: string, branch = "main"): MergePolicy | null {
  const result = spawnSync("git", ["-C", root, "show", `${branch}:${MERGE_CONFIG_PATH}`], {
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 200_000,
  });
  if (result.status !== 0 || !result.stdout) return null;
  return parseWorkspaceMergePolicy(result.stdout);
}

export function effectiveMergePolicy(
  store: Pick<Store, "getSetting">,
  root: string,
  branch = "main",
): { policy: MergePolicy; source: "workspace" | "global" | "default" } {
  const stored = store.getSetting(MERGE_SETTING_KEY);
  const global = validPolicy(stored) ? stored : "pm";
  const workspace = readWorkspaceMergePolicy(root, branch);
  if (workspace) return { policy: workspace, source: "workspace" };
  return { policy: global, source: stored ? "global" : "default" };
}

export function parseMergeCheckboxes(body: string): Map<string, boolean> {
  const found = new Map<string, boolean>();
  for (const raw of body.split(/\r?\n/)) {
    const match = raw.match(/^\s*-\s*\[([ xX])\]\s+(.+?)\s*$/);
    if (!match) continue;
    const title = match[2]!.trim();
    if (!title) continue;
    found.set(title, match[1]!.toLowerCase() === "x");
  }
  return found;
}

export function renderMergeCheckbox(input: {
  title: string;
  checked: boolean;
  reason?: string;
}): string {
  const reason = input.reason?.trim();
  return `- [${input.checked ? "x" : " "}] ${input.title}${reason ? `\n  Motivo: ${reason}` : ""}`;
}
