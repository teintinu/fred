import { describe, expect, test } from "bun:test";
import { parsePrUrl, summarizeFile } from "../src/review";

describe("revisão de PR", () => {
  test("valida URL de PR do GitHub", () => {
    expect(parsePrUrl("https://github.com/teintinu/fred/pull/49")).toEqual({
      owner: "teintinu",
      repo: "fred",
      number: 49,
      url: "https://github.com/teintinu/fred/pull/49",
    });
    expect(parsePrUrl("https://example.com/teintinu/fred/pull/49")).toBeNull();
    expect(parsePrUrl("https://github.com/teintinu/fred")).toBeNull();
  });

  test("resume a mudança em linguagem humana", () => {
    const summary = summarizeFile({
      filename: "src/review.ts",
      status: "added",
      additions: 12,
      deletions: 0,
      patch: "+export function review() {\n+  return true;\n+}",
    });
    expect(summary).toContain("Novo trecho");
    expect(summary).toContain("12 linha(s) adicionada(s)");
    expect(summary).not.toContain("export function review");
  });
});
