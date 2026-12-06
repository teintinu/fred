import { describe, expect, test } from "bun:test";
import type { Feature, FeatureArchitecturePart } from "../src/store";
import { buildArchitectureYaml, buildConsolidationHtml, buildDependenciesSvg } from "../src/architecture-consolidation";

const feature = {
  id: 1,
  key: "F-001",
  title: "Cobrança <recorrente>",
  summary: "Resumo",
  stage: "arquitetura",
  phase: "arquitetura",
  status: "active",
  position: 1,
  repo: "fred",
  flag: "ff.cobranca",
  planningIssueNumber: 0,
  planningIssueUrl: "",
  milestoneNumber: 0,
  specPrUrl: "",
  prototypePrUrl: "",
  consolidationPrUrl: "",
  consolidationStatus: "none",
  createdAt: "2026-12-06T00:00:00Z",
  updatedAt: "2026-12-06T00:00:00Z",
} as Feature;

const parts = [
  { kind: "problem", content: "Problema", prUrl: "https://github.com/a/b/pull/1", path: "docs/features/F-001/architecture/problem.txt" },
  { kind: "solution", content: "Solução", prUrl: "https://github.com/a/b/pull/2", path: "docs/features/F-001/architecture/solution.txt" },
  { kind: "infrastructure", content: "Infra", prUrl: "https://github.com/a/b/pull/3", path: "docs/features/F-001/architecture/infrastructure.txt" },
] as FeatureArchitecturePart[];

describe("consolidação da arquitetura", () => {
  test("gera YAML com as três partes", () => {
    const yaml = buildArchitectureYaml(feature, parts);
    expect(yaml).toContain('id: "F-001"');
    expect(yaml).toContain("problem: \"docs/features/F-001/architecture/problem.txt\"");
    expect(yaml).toContain("infrastructure:");
  });

  test("gera SVG de dependências", () => {
    const svg = buildDependenciesSvg(feature);
    expect(svg).toContain("Problema");
    expect(svg).toContain("Solução");
    expect(svg).toContain("Infraestrutura");
  });

  test("gera HTML com abas, conteúdo e links", () => {
    const html = buildConsolidationHtml(feature, parts, "https://github.com/a/b/pull/9");
    expect(html).toContain("Problema");
    expect(html).toContain("Solução");
    expect(html).toContain("Infraestrutura");
    expect(html).toContain("Cobrança &lt;recorrente&gt;");
    expect(html).toContain("dependencies.svg");
    expect(html).toContain("pull/9");
  });
});
