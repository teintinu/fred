import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-versions-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("releases e homologação", () => {
  test("registra release alfa com features", () => {
    const version = store.recordVersion({
      tag: "v0.5.0-alpha.1",
      env: "alfa",
      status: "implantado",
      features: ["F-001"],
    });
    expect(version.features).toEqual(["F-001"]);
    expect(version.homologationStatus).toBe("pending");
    expect(store.listVersions()[0]?.tag).toBe("v0.5.0-alpha.1");
  });

  test("homologa release", () => {
    const version = store.listVersions()[0]!;
    const approved = store.homologateVersion(version.id, "approved", "Testado no alfa");
    expect(approved?.homologationStatus).toBe("approved");
    expect(approved?.status).toBe("homologado");
    expect(approved?.note).toContain("Testado");
  });

  test("rollback registra nota e status", () => {
    const version = store.recordVersion({
      tag: "v0.5.0-beta.2",
      env: "beta",
      status: "implantado",
      features: ["F-001"],
    });
    const rolled = store.rollbackVersion(version.id, "Erro no smoke test");
    expect(rolled?.status).toBe("rollback");
    expect(rolled?.rollbackNote).toContain("smoke test");
    expect(rolled?.rolledBackAt).toBeTruthy();
  });

  test("promoção manual preserva features e não inicia rollout", () => {
    const promoted = store.promoteVersion("v0.5.0-beta.1", "beta", {
      features: ["F-001"],
      sourceTag: "v0.5.0-alpha.1",
    });
    expect(promoted?.status).toBe("aguardando aprovação do PO");
    expect(promoted?.sourceTag).toBe("v0.5.0-alpha.1");
    expect(promoted?.features).toEqual(["F-001"]);
    expect(promoted?.note).toContain("nenhum rollout");
  });
});
