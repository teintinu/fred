import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "../src/markdown";

describe("markdown do Fred", () => {
  test("renderiza títulos, listas e código sem HTML bruto", () => {
    const html = renderMarkdown("# Título\n\n- um\n- dois\n\n```ts\nconst x = 1;\n```\n\n<script>alert(1)</script>");
    expect(html).toContain("<h1>Título</h1>");
    expect(html).toContain("<ul><li>um</li><li>dois</li></ul>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});
