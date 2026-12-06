import { describe, expect, test } from "bun:test";
import { parsePmResponse } from "../src/v2/worker-response";

describe("resposta do PM no worker v2", () => {
  test("interpreta JSON válido e proposta", () => {
    const parsed = parsePmResponse(
      JSON.stringify({ reply: "Entendi.", proposal: { before: "antigo", after: "novo" } }),
    );
    expect(parsed.reply).toBe("Entendi.");
    expect(parsed.proposal?.after).toBe("novo");
  });

  test("recupera JSON com quebras de linha cruas", () => {
    const parsed = parsePmResponse(
      '{"reply":"Linha um\nLinha dois","proposal":{"before":"A","after":"B"}}',
    );
    expect(parsed.reply).toContain("Linha um");
    expect(parsed.reply).toContain("Linha dois");
    expect(parsed.proposal?.before).toBe("A");
  });
});
