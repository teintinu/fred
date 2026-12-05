import { describe, expect, test } from "bun:test";
import { extractHtml, localPrototypeHtml, sanitizeGeneratedHtml } from "../src/prototypes";
import type { AttachmentContext } from "../src/attachments";

const emptyContext: AttachmentContext = { text: "", images: [], videos: [], used: [] };

describe("protótipos gerados", () => {
  test("extrai HTML de bloco com cerca e remove script externo", () => {
    const raw = "```html\n<!doctype html><html><head><script src=\"https://x.test/a.js\"></script></head><body><h1>Oi</h1></body></html>\n```";
    const html = extractHtml(raw);
    expect(html).not.toBeNull();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<h1>Oi</h1>");
    expect(html).not.toContain("x.test");
  });

  test("sanitiza links e iframes externos", () => {
    const html = sanitizeGeneratedHtml('<html><body><link rel="stylesheet" href="x"><iframe src="y"></iframe><p>ok</p></body></html>');
    expect(html).not.toContain("<link");
    expect(html).not.toContain("<iframe");
    expect(html).toContain("<p>ok</p>");
  });

  test("fallback local escapa briefing e inclui anexos", () => {
    const html = localPrototypeHtml({
      prompt: "Criar <painel> de aprovação",
      context: { ...emptyContext, text: "Documento com <script>alert(1)</script>", used: [1] },
      title: "Painel",
      source: "local",
    });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("&lt;painel&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Protótipo");
  });

  test("texto inválido não vira HTML", () => {
    expect(extractHtml("não é html")).toBeNull();
  });
});
