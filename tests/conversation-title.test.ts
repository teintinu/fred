import { describe, expect, test } from "bun:test";
import { conversationTitleFromText } from "../src/conversation-title";

describe("título da conversa", () => {
  test("remove cabeçalho, Markdown e segundo título", () => {
    expect(conversationTitleFromText("# Especificações de Negócio - Pêquab ## Documento")).toBe(
      "Especificações de Negócio - Pêquab",
    );
  });

  test("usa a primeira linha útil e limita o tamanho", () => {
    expect(conversationTitleFromText("\n\n**Ajustar** o cálculo de custo por km\nsegunda linha")).toBe(
      "Ajustar o cálculo de custo por km",
    );
    expect(conversationTitleFromText("palavra ".repeat(30)).length).toBeLessThanOrEqual(65);
  });
});
