import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkspaceService, deriveRepoName, validateGitUrl } from "../src/workspaces";
import { Store } from "../src/store";
import { loadConfig } from "../src/config";

let dir = "";
let store: Store;
let service: WorkspaceService;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-workspaces-"));
  const config = loadConfig({ dataDir: dir, accessCode: "test", sessionSecret: "test" });
  store = new Store(dir);
  service = new WorkspaceService(store, config);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("workspaces", () => {
  test("aceita HTTPS e SSH e recusa URL inválida ou com credencial", () => {
    expect(validateGitUrl("https://github.com/org/repo.git")).toBe("https://github.com/org/repo.git");
    expect(validateGitUrl("git@github.com:org/repo.git")).toBe("git@github.com:org/repo.git");
    expect(() => validateGitUrl("file:///tmp/repo")).toThrow();
    expect(() => validateGitUrl("https://user:token@github.com/org/repo.git")).toThrow();
    expect(() => validateGitUrl("-u https://x")).toThrow();
  });

  test("deriva nome do repositório", () => {
    expect(deriveRepoName("https://github.com/org/fred.git")).toBe("fred");
    expect(deriveRepoName("git@github.com:org/fred.git")).toBe("fred");
  });

  test("registra workspace, ativa e lista sem clone", () => {
    const created = store.addWorkspace({
      name: "Teste",
      rootUrl: "https://github.com/org/repo.git",
      branch: "main",
      path: join(dir, "root"),
      status: "ready",
    });
    const active = service.setActive(created.id);
    expect(active.active).toBe(true);
    expect(service.list().some((item) => item.id === created.id)).toBe(true);
    expect(service.activeRoot()).toBe(join(dir, "root"));
  });

  test("limita caminho de workspace na remoção", () => {
    const created = store.addWorkspace({
      name: "Fora",
      rootUrl: "https://github.com/org/repo.git",
      branch: "",
      path: "/tmp/fora-do-fred/root",
      status: "ready",
    });
    expect(() => service.remove(created.id)).toThrow();
  });
});
