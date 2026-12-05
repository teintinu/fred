import { describe, expect, test } from "bun:test";
import { artifactCriteria, inferArtifactKind, summarizeFile } from "../src/review";

const file = {
  filename: "docs/arquitetura.txt",
  status: "added",
  additions: 12,
  deletions: 0,
  patch: "+conteúdo",
};

describe("revisão por artefato", () => {
  test("infere especificação, arquitetura e protótipo pelo contexto", () => {
    expect(
      inferArtifactKind({
        title: "[Fred] Especificação do onboarding",
        body: "Entregável: especificação de requisitos",
        files: [file],
      }),
    ).toBe("spec");
    expect(
      inferArtifactKind({
        title: "[Fred] Arquitetura do executor",
        body: "Entregável: documento de arquitetura",
        files: [file],
      }),
    ).toBe("architecture");
    expect(
      inferArtifactKind({
        title: "[Fred] Protótipo do fluxo",
        body: "Entregável: protótipo descartável",
        files: [file],
      }),
    ).toBe("prototype");
  });

  test("cada artefato tem critérios próprios", () => {
    const code = artifactCriteria("code");
    const spec = artifactCriteria("spec");
    const architecture = artifactCriteria("architecture");
    const prototype = artifactCriteria("prototype");
    expect(code.checklist[0]).toContain("comportamento");
    expect(spec.checklist[0]).toContain("problema");
    expect(architecture.checklist[0]).toContain("fronteiras");
    expect(prototype.checklist[0]).toContain("hipótese");
    expect(summarizeFile(file, "spec")).toContain("especificação");
    expect(summarizeFile(file, "architecture")).toContain("arquitetura");
    expect(summarizeFile(file, "prototype")).toContain("Protótipo");
  });
});
