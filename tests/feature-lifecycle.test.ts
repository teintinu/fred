import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-feature-lifecycle-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("ciclo de vida da feature", () => {
  test("feature draft não recebe identificação antes da aprovação", () => {
    const feature = store.createDraftFeature({
      title: "Feature em descoberta",
      summary: "Ainda sem merge de especificação.",
      repo: "workspace",
    });

    expect(feature.status).toBe("draft");
    expect(feature.key).toBe("");
    expect(feature.phase).toBe("brainstorm");
  });

  test("aprovação atribui identificação e inicia prototipação", () => {
    const draft = store.createDraftFeature({ title: "Feature aprovada" });
    const approved = store.approveFeature(draft.id)!;

    expect(approved.status).toBe("active");
    expect(approved.key).toBe(`F-${String(draft.id).padStart(3, "0")}`);
    expect(approved.phase).toBe("prototipacao");
    expect(approved.stage).toBe("prototipacao");
  });

  test("fases avançam sem perder a identificação", () => {
    const draft = store.createDraftFeature({ title: "Feature com fases" });
    const approved = store.approveFeature(draft.id)!;
    const architecture = store.setFeaturePhase(approved.id, "arquitetura")!;
    const implementation = store.setFeaturePhase(approved.id, "implementacao")!;

    expect(architecture.key).toBe(approved.key);
    expect(architecture.phase).toBe("arquitetura");
    expect(implementation.phase).toBe("implementacao");
  });

  test("conversa pode ser vinculada a uma feature", () => {
    const draft = store.createDraftFeature({ title: "Feature com conversa" });
    const conversation = store.createConversation(1, "Conversa da feature");
    const updated = store.updateConversation(conversation.id, { featureId: draft.id })!;

    expect(updated.featureId).toBe(draft.id);
    expect(store.listConversations(1).find((item) => item.id === conversation.id)?.featureId).toBe(draft.id);
  });

  test("feature criada diretamente continua recebendo identificação", () => {
    const feature = store.createFeature({ title: "Feature legada", stage: "desenvolvimento" });

    expect(feature.status).toBe("active");
    expect(feature.key).toMatch(/^F-\d{3,}$/);
    expect(feature.phase).toBe("implementacao");
  });
});
