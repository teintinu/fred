import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Store } from "../src/store";
import {
  effectiveMergePolicy,
  parseMergeCheckboxes,
  parseWorkspaceMergePolicy,
  readWorkspaceMergePolicy,
  renderMergeCheckbox,
} from "../src/merge-policy";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-merge-policy-"));
  store = new Store(dir);
  const root = join(dir, "repo");
  spawnSync("git", ["init", "-q", root]);
  spawnSync("git", ["-C", root, "config", "user.email", "test@example.com"]);
  spawnSync("git", ["-C", root, "config", "user.name", "Test"], {});
  writeFileSync(join(root, "README"), "teste");
  spawnSync("git", ["-C", root, "add", "."]);
  spawnSync("git", ["-C", root, "commit", "-qm", "init"]);
  spawnSync("git", ["-C", root, "checkout", "-qb", "main"]);
  writeFileSync(join(root, ".fred-config-temp"), "x");
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("política de merge", () => {
  test("interpreta configuração do workspace", () => {
    expect(parseWorkspaceMergePolicy("planning:\n  implementation_merge: po\n")).toBe("po");
    expect(parseWorkspaceMergePolicy("implementation_merge: pm\n")).toBe("pm");
    expect(parseWorkspaceMergePolicy("planning:\n  another: pm\n")).toBeNull();
  });

  test("workspace sobrescreve global", () => {
    store.setSetting("planning.implementation_merge", "pm");
    const root = join(dir, "repo");
    writeFileSync(join(root, ".fred-config-temp"), "x");
    const effectiveGlobal = effectiveMergePolicy(store, root, "main");
    expect(effectiveGlobal).toEqual({ policy: "pm", source: "global" });
    expect(readWorkspaceMergePolicy(root, "main")).toBeNull();
  });

  test("interpreta checkboxes por título", () => {
    const body = [
      "## Merge automático pelo PM",
      "- [x] Criar endpoint",
      "- [ ] Alterar migração",
      "  Motivo: risco",
    ].join("\n");
    const parsed = parseMergeCheckboxes(body);
    expect(parsed.get("Criar endpoint")).toBe(true);
    expect(parsed.get("Alterar migração")).toBe(false);
    expect(renderMergeCheckbox({ title: "Tarefa", checked: true })).toBe("- [x] Tarefa");
  });
});
