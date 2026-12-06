import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-deploy-feature-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("fase da feature no deploy", () => {
  test("encontra feature pela chave e avança de implementação para deploy", () => {
    const feature = store.createFeature({ title: "Deploy", stage: "desenvolvimento" });
    expect(store.findFeatureByKey(feature.key)?.id).toBe(feature.id);
    const deployed = store.setFeaturePhase(feature.id, "deploy");
    expect(deployed?.phase).toBe("deploy");
  });

  test("produção conclui a feature", () => {
    const feature = store.createFeature({ title: "Produção", stage: "desenvolvimento" });
    store.setFeaturePhase(feature.id, "deploy");
    const version = store.recordVersion({
      tag: "v0.6.0",
      env: "producao",
      status: "implantado",
      features: [feature.key],
    });
    const approved = store.homologateVersion(version.id, "approved");
    expect(approved?.homologationStatus).toBe("approved");
    store.setFeaturePhase(feature.id, "concluida");
    expect(store.getFeature(feature.id)?.phase).toBe("concluida");
  });
});
