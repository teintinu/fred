import { describe, expect, test } from "bun:test";
import { consolidateUtterance } from "../src/conversation";

describe("consolidação de fala", () => {
  test("mantém a correção final", () => {
    const result = consolidateUtterance("quero isso ou melhor quero aquilo");
    expect(result.changed).toBe(true);
    expect(result.final).toBe("quero aquilo");
  });

  test("reconhece na verdade e não quero", () => {
    expect(consolidateUtterance("quero a tela azul, na verdade quero a verde").final).toBe(
      "quero a verde",
    );
    expect(consolidateUtterance("não, quero a opção dois").final).toBe("a opção dois");
  });

  test("não inventa correção", () => {
    const result = consolidateUtterance("anotar no workspace Fred: ideia");
    expect(result.changed).toBe(false);
    expect(result.final).toBe("anotar no workspace Fred: ideia");
  });
});
