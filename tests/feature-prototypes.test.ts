import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import { buildFeaturePrototypeHtml, FeaturePrototypeService } from "../src/feature-prototypes";

let dir = "";
let store: Store;
let service: FeaturePrototypeService;
let featureId = 0;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-feature-prototype-"));
  store = new Store(dir);
  service = new FeaturePrototypeService(store, dir);
  const feature = store.createFeature({ title: "Comparar alternativas", stage: "prototipacao" });
  featureId = feature.id;
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("protótipo da feature", () => {
  test("um único HTML tem abas, cenários e personas", () => {
    const html = buildFeaturePrototypeHtml({
      title: "Escolher um fluxo",
      variants: [
        { title: "Direto", description: "Menos passos" },
        { title: "Assistido", description: "Confirmação antes da ação" },
        { title: "Em lote", description: "Revisão no fim" },
      ],
      scenarios: ["Sucesso", "Erro"],
      personas: ["Operador", "Gestor"],
    });
    expect(html).toContain('data-tab="A"');
    expect(html).toContain('data-tab="B"');
    expect(html).toContain('data-tab="C"');
    expect(html).toContain('id="scenario"');
    expect(html).toContain('id="persona"');
    expect(html).toContain("Operador");
    expect(html).toContain("Sucesso");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");
  });

  test("cria, recupera e serve o HTML", () => {
    const prototype = service.create(featureId, {
      title: "Fluxo de aprovação",
      scenarios: ["Aprovado", "Reprovado"],
      personas: ["PO", "QA"],
    });
    expect(prototype.status).toBe("draft");
    expect(service.latest(featureId)?.id).toBe(prototype.id);
    const content = service.content(prototype.id);
    expect(content?.html).toContain("Fluxo de aprovação");
    expect(content?.html).toContain("PO");
  });

  test("escolha registra a alternativa e recusa valor inválido", () => {
    const chosen = service.choose(featureId, "b");
    expect(chosen?.status).toBe("chosen");
    expect(chosen?.chosenVariant).toBe("B");
    expect(service.choose(featureId, "D")).toBeNull();
  });

  test("HTML aprovado remove as alternativas rejeitadas", () => {
    const approved = service.approvedHtml(featureId);
    expect(approved?.html).toContain('data-tab="B"');
    expect(approved?.html).not.toContain('data-tab="A"');
    expect(approved?.html).not.toContain('data-tab="C"');
  });
});
