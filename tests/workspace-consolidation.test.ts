import { describe, expect, test } from "bun:test";
import type { Feature, FeatureArchitecturePart, WorkspaceRecord } from "../src/store";
import {
  buildConsolidationLock,
  buildWorkspaceArchitectureHtml,
  buildWorkspaceDependenciesSvg,
  buildWorkspaceDepsYaml,
} from "../src/workspace-consolidation";

const workspace = {
  id: 1,
  name: "Fred",
  rootUrl: "https://github.com/teintinu/fred",
  branch: "main",
  path: "/tmp/fred",
  status: "ready",
  error: "",
  active: 1,
  createdAt: "",
  lastSyncedAt: "",
} as WorkspaceRecord;

const features = [
  {
    id: 1, key: "F-001", title: "Cobrança", summary: "Resumo", stage: "arquitetura",
    phase: "arquitetura", status: "active", position: 1, repo: "fred", flag: "ff.cobranca",
    planningIssueNumber: 0, planningIssueUrl: "", milestoneNumber: 0, specPrUrl: "",
    prototypePrUrl: "", consolidationPrUrl: "https://github.com/a/b/pull/1", consolidationStatus: "approved",
    createdAt: "", updatedAt: "",
  },
] as Feature[];

const parts = [
  { featureId: 1, kind: "problem", path: "docs/features/F-001/architecture/problem.txt" },
  { featureId: 1, kind: "solution", path: "docs/features/F-001/architecture/solution.txt" },
  { featureId: 1, kind: "infrastructure", path: "docs/features/F-001/architecture/infrastructure.txt" },
] as FeatureArchitecturePart[];

describe("consolidação do workspace", () => {
  test("gera YAML global", () => {
    const yaml = buildWorkspaceDepsYaml({ workspace, features, parts });
    expect(yaml).toContain('workspace: "Fred"');
    expect(yaml).toContain('id: "F-001"');
    expect(yaml).toContain("infrastructure:");
  });

  test("gera SVG e HTML", () => {
    expect(buildWorkspaceDependenciesSvg(features)).toContain("F-001");
    const html = buildWorkspaceArchitectureHtml({ workspace, features, parts });
    expect(html).toContain("Cobrança");
    expect(html).toContain("dependencies.svg");
  });

  test("gera lock", () => {
    expect(buildConsolidationLock({ workspace, features, parts })).toContain('- "F-001"');
  });
});
