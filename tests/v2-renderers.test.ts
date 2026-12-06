import { describe, expect, test } from "bun:test";
import { renderMarkdown, renderMermaid, renderPrototype } from "../src/v2/renderers";

describe("renderers v2", () => {
  test("markdown sem HTML bruto", () => {
    const result = renderMarkdown("# Título\n\nTexto **forte** e <script>alert(1)</script>.");
    expect(result.html).toContain("<h1>Título</h1>");
    expect(result.html).toContain("<strong>forte</strong>");
    expect(result.html).not.toContain("<script>");
  });

  test("flowchart vira SVG", () => {
    const html = renderMermaid("flowchart TD\nA[Início] --> B[Fim]");
    expect(html).toContain("<svg");
    expect(html).toContain("Início");
  });

  test("pug com each e mixin", () => {
    const html = renderPrototype(`style.
  .todo { color: red; }
mixin item(todo)
  li= todo.title
ul
  each todo in todos
    +item(todo)
// data: {"todos":[{"title":"Um"},{"title":"Dois"}]}`);
    expect(html).toContain("<iframe");
    expect(html).toContain("Um");
    expect(html).toContain("Dois");
  });
});
