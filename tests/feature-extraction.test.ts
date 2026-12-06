import { describe, expect, test } from "bun:test";
import { parseFeatureCandidates } from "../src/feature-extraction";

describe("extração de features", () => {
  test("interpreta JSON e remove duplicatas", () => {
    const features = parseFeatureCandidates(`\`\`\`json
{"features":[
  {"title":"Custo por km","summary":"Calcular custo real","details":"Problema e fluxo"},
  {"title":"Custo por km","summary":"Duplicada","details":""},
  {"title":"Fretes","summary":"Orçamento e rastreio","details":"B2B"}
]}
\`\`\``);
    expect(features).toHaveLength(2);
    expect(features[0]?.title).toBe("Custo por km");
    expect(features[1]?.summary).toContain("Orçamento");
  });

  test("devolve vazio sem JSON válido", () => {
    expect(parseFeatureCandidates("não há features")).toEqual([]);
  });
});

test("não corta uma lista longa de features", () => {
  const features = Array.from({ length: 13 }, (_, index) => ({
    title: `Feature ${index + 1}`,
    summary: `Resumo ${index + 1}`,
    details: "",
  }));
  const parsed = parseFeatureCandidates(JSON.stringify({ features }));
  expect(parsed).toHaveLength(13);
});
