import { describe, expect, test } from "bun:test";
import {
  emptyBrief,
  mergeBrief,
  normalizeBrief,
  renderBriefText,
} from "../src/product-brief";

describe("documento de produto", () => {
  test("normaliza seções e preserva edição manual", () => {
    const auto = { productName: "Pêquáb", summary: "Mobilidade", rules: "Regra automática" };
    const manual = { rules: "Regra revisada pelo PO" };
    const merged = mergeBrief(normalizeBrief(auto), normalizeBrief(manual));
    expect(merged.productName).toBe("Pêquáb");
    expect(merged.rules).toBe("Regra revisada pelo PO");
  });

  test("renderiza texto plano com features", () => {
    const brief = { ...emptyBrief(), productName: "Pêquáb", objectives: "Reduzir custo" };
    const text = renderBriefText(brief, [{ title: "Custo por km", summary: "Calcular", details: "" }]);
    expect(text).toContain("NOME DO PRODUTO");
    expect(text).toContain("Pêquáb");
    expect(text).toContain("Custo por km");
  });
});
