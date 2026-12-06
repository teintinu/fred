function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function inlineMarkdown(value: string): string {
  let out = escapeHtml(value);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/(^|[\s(])_([^_\n]+)_/g, "$1<em>$2</em>");
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, '<a href="$2" rel="noreferrer noopener" target="_blank">$1</a>');
  return out;
}

export interface MarkdownResult {
  html: string;
}

export interface RendererOptions {
  mermaid?: (source: string) => string;
  prototype?: (source: string) => string;
}

function renderCodeBlock(language: string, source: string, options: RendererOptions): string {
  const lang = language.trim().toLowerCase();
  if (lang === "mermaid" && options.mermaid) return options.mermaid(source);
  if (lang === "prototype" && options.prototype) return options.prototype(source);
  return `<pre class="v2-code"><code data-language="${escapeHtml(lang)}">${escapeHtml(source)}</code></pre>`;
}

function renderTable(lines: string[]): string {
  const cells = (line: string) => line.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
  const head = cells(lines[0]!);
  const body = lines.slice(2).map(cells);
  return `<div class="v2-table-wrap"><table><thead><tr>${head.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead><tbody>${body
    .map((row) => `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table></div>`;
}

export function renderMarkdown(markdown: string, options: RendererOptions = {}): MarkdownResult {
  const lines = String(markdown ?? "").replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (/^```/.test(line)) {
      const language = line.slice(3).trim();
      const block: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index]!)) {
        block.push(lines[index]!);
        index += 1;
      }
      index += 1;
      out.push(renderCodeBlock(language, block.join("\n"), options));
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${inlineMarkdown(heading[2]!)}</h${level}>`);
      index += 1;
      continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>");
      index += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index]!)) {
        quote.push(lines[index]!.replace(/^>\s?/, ""));
        index += 1;
      }
      out.push(`<blockquote>${renderMarkdown(quote.join("\n"), options).html}</blockquote>`);
      continue;
    }
    if (/^\s*\|.+\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[index + 1] ?? "")) {
      const table: string[] = [line];
      index += 1;
      while (index < lines.length && /^\s*\|.+\|\s*$/.test(lines[index]!)) {
        table.push(lines[index]!);
        index += 1;
      }
      out.push(renderTable(table));
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index]!)) {
        items.push(lines[index]!.replace(/^\s*[-*+]\s+/, ""));
        index += 1;
      }
      out.push(`<ul>${items.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index]!)) {
        items.push(lines[index]!.replace(/^\s*\d+[.)]\s+/, ""));
        index += 1;
      }
      out.push(`<ol>${items.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</ol>`);
      continue;
    }
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const paragraph = [line.trim()];
    index += 1;
    while (
      index < lines.length &&
      lines[index]!.trim() &&
      !/^```/.test(lines[index]!) &&
      !/^(#{1,6})\s+/.test(lines[index]!) &&
      !/^>\s?/.test(lines[index]!) &&
      !/^\s*[-*+]\s+/.test(lines[index]!) &&
      !/^\s*\d+[.)]\s+/.test(lines[index]!) &&
      !/^\s*\|.+\|\s*$/.test(lines[index]!)
    ) {
      paragraph.push(lines[index]!.trim());
      index += 1;
    }
    out.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
  }
  return { html: out.join("\n") };
}

export function renderMermaid(source: string): string {
  const raw = source.replace(/\r/g, "").trim();
  if (!raw) return '<pre class="v2-diagram-error">Diagrama vazio.</pre>';
  const first = raw.split("\n")[0]!.trim().toLowerCase();
  if (first.startsWith("flowchart") || first.startsWith("graph")) return renderFlowchart(raw.split("\n").slice(1));
  if (first.startsWith("sequencediagram")) return renderSequence(raw.split("\n").slice(1));
  if (first.startsWith("statediagram")) return renderFlowchart(raw.split("\n").slice(1));
  return `<pre class="v2-diagram-error">Tipo Mermaid ainda não suportado: ${escapeHtml(first)}</pre>`;
}

function renderFlowchart(lines: string[]): string {
  const nodes = new Map<string, string>();
  const edges: Array<{ from: string; to: string; label: string }> = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    const edge = line.match(
      /^([A-Za-z0-9_]+)(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})?\s*-->(?:\|([^|]*)\|)?\s*([A-Za-z0-9_]+)(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})?/,
    );
    if (edge) {
      const from = edge[1]!;
      const to = edge[6]!;
      nodes.set(from, edge[2] ?? edge[3] ?? edge[4] ?? from);
      nodes.set(to, edge[7] ?? edge[8] ?? edge[9] ?? to);
      edges.push({ from, to, label: edge[5]?.trim() ?? "" });
      continue;
    }
    const node = line.match(/^([A-Za-z0-9_]+)(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})/);
    if (node) nodes.set(node[1]!, node[2] ?? node[3] ?? node[4] ?? node[1]!);
  }
  if (!nodes.size) return '<pre class="v2-diagram-error">Fluxograma sem nós.</pre>';
  const list = [...nodes.entries()];
  const width = 720;
  const row = 92;
  const height = 50 + list.length * row;
  const positions = new Map(list.map(([id], index) => [id, { x: 40 + (index % 2) * 330, y: 30 + index * row }]));
  const parts: string[] = [`<svg class="v2-diagram" viewBox="0 0 ${width} ${height}" role="img">`, '<defs><marker id="v2-arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="currentColor"/></marker></defs>'];
  for (const { from, to, label } of edges) {
    const a = positions.get(from)!;
    const b = positions.get(to)!;
    parts.push(`<line x1="${a.x + 120}" y1="${a.y + 24}" x2="${b.x}" y2="${b.y + 24}" stroke="currentColor" marker-end="url(#v2-arrow)"/>`);
    if (label) parts.push(`<text x="${(a.x + 120 + b.x) / 2}" y="${(a.y + b.y) / 2 + 15}" class="v2-edge-label">${escapeHtml(label)}</text>`);
  }
  for (const [id, label] of list) {
    const p = positions.get(id)!;
    parts.push(`<rect x="${p.x}" y="${p.y}" width="120" height="48" rx="8" class="v2-node"/><text x="${p.x + 60}" y="${p.y + 29}" text-anchor="middle" class="v2-node-label">${escapeHtml(label)}</text>`);
  }
  parts.push("</svg>");
  return `<figure class="v2-mermaid">${parts.join("")}</figure>`;
}

function renderSequence(lines: string[]): string {
  const participants: string[] = [];
  const messages: Array<{ from: string; to: string; text: string }> = [];
  for (const raw of lines) {
    const line = raw.trim();
    const participant = line.match(/^participant\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?/i);
    if (participant) {
      participants.push(participant[1]!);
      continue;
    }
    const message = line.match(/^([A-Za-z0-9_]+)\s*->>\s*([A-Za-z0-9_]+)\s*:\s*(.+)$/);
    if (message) messages.push({ from: message[1]!, to: message[2]!, text: message[3]! });
  }
  if (!participants.length) return '<pre class="v2-diagram-error">Sequência sem participantes.</pre>';
  const width = Math.max(520, participants.length * 170);
  const height = 100 + messages.length * 52;
  const x = new Map(participants.map((id, index) => [id, 80 + index * 170]));
  const parts: string[] = [`<svg class="v2-diagram" viewBox="0 0 ${width} ${height}" role="img">`];
  for (const participant of participants) {
    const px = x.get(participant)!;
    parts.push(`<rect x="${px - 54}" y="16" width="108" height="34" rx="6" class="v2-node"/><text x="${px}" y="38" text-anchor="middle" class="v2-node-label">${escapeHtml(participant)}</text><line x1="${px}" y1="50" x2="${px}" y2="${height - 20}" class="v2-lifeline"/>`);
  }
  messages.forEach((message, index) => {
    const y = 80 + index * 52;
    const from = x.get(message.from)!;
    const to = x.get(message.to)!;
    parts.push(`<line x1="${from}" y1="${y}" x2="${to}" y2="${y}" stroke="currentColor" marker-end="url(#v2-arrow)"/><text x="${(from + to) / 2}" y="${y - 7}" text-anchor="middle" class="v2-edge-label">${escapeHtml(message.text)}</text>`);
  });
  parts.push("</svg>");
  return `<figure class="v2-mermaid">${parts.join("")}</figure>`;
}

/* Pug subset: style, mixins, each/else, if/else, tags, attrs, text. */

interface PugNode {
  indent: number;
  text: string;
  children: PugNode[];
}

function parsePugTree(source: string): PugNode[] {
  const roots: PugNode[] = [];
  const stack: PugNode[] = [];
  for (const raw of source.replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^\s*/)?.[0].length ?? 0;
    const node: PugNode = { indent, text: raw.trim(), children: [] };
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop();
    if (stack.length) stack[stack.length - 1]!.children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

function splitArgs(value: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of value) {
    if (quote) {
      current += char;
      if (char === quote) quote = "";
    } else if (char === "'" || char === '"') {
      quote = char;
      current += char;
    } else if (char === "(" || char === "[" || char === "{") {
      depth += 1;
      current += char;
    } else if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      current += char;
    } else if (char === "," && depth === 0) {
      args.push(current.trim());
      current = "";
    } else current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

function resolvePath(context: Record<string, unknown>, expression: string): unknown {
  const trimmed = expression.trim();
  if (!trimmed) return undefined;
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    return trimmed.slice(1, -1);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  const ternary = trimmed.match(/^(.+?)\s*\?\s*(.+?)\s*:\s*(.+)$/);
  if (ternary) return truthy(evalPugExpr(ternary[1]!, context)) ? evalPugExpr(ternary[2]!, context) : evalPugExpr(ternary[3]!, context);
  if (trimmed.startsWith("!")) return !truthy(evalPugExpr(trimmed.slice(1), context));
  if (trimmed.includes("||")) return trimmed.split("||").some((part) => truthy(evalPugExpr(part, context)));
  if (trimmed.includes("&&")) return trimmed.split("&&").every((part) => truthy(evalPugExpr(part, context)));
  const comparison = trimmed.match(/^(.+?)\s*(===|==|!==|!=|>=|<=|>|<)\s*(.+)$/);
  if (comparison) {
    const left = evalPugExpr(comparison[1]!, context) as string | number | boolean;
    const right = evalPugExpr(comparison[3]!, context) as string | number | boolean;
    switch (comparison[2]) {
      case "===":
      case "==": return left === right;
      case "!==":
      case "!=": return left !== right;
      case ">=": return left >= right;
      case "<=": return left <= right;
      case ">": return left > right;
      case "<": return left < right;
    }
  }
  const path = trimmed.replace(/^\$\./, "").split(".");
  let current: unknown = context;
  for (const key of path) {
    if (current && typeof current === "object" && key in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[key];
    } else return undefined;
  }
  return current;
}

function evalPugExpr(expression: string, context: Record<string, unknown>): unknown {
  return resolvePath(context, expression);
}

function truthy(value: unknown): boolean {
  return Boolean(value);
}

function renderPugNodes(nodes: PugNode[], context: Record<string, unknown>, mixins: Map<string, { args: string[]; body: PugNode[] }>): string {
  const out: string[] = [];
  for (const node of nodes) {
    const text = node.text;
    if (/^style\.$/.test(text)) {
      out.push(`<style>${node.children.map((child) => child.text).join("\n")}</style>`);
      continue;
    }
    if (/^script\.$/.test(text)) {
      out.push(`<script>${node.children.map((child) => child.text).join("\n")}</script>`);
      continue;
    }
    if (text.startsWith("//")) continue;
    const mixin = text.match(/^mixin\s+([A-Za-z0-9_-]+)(?:\((.*)\))?$/);
    if (mixin) {
      mixins.set(mixin[1]!, { args: splitArgs(mixin[2] ?? ""), body: node.children });
      continue;
    }
    const call = text.match(/^\+([A-Za-z0-9_-]+)(?:\((.*)\))?$/);
    if (call) {
      const definition = mixins.get(call[1]!);
      if (definition) {
        const values = splitArgs(call[2] ?? "");
        const childContext = { ...context };
        definition.args.forEach((arg, index) => {
          childContext[arg] = evalPugExpr(values[index] ?? "undefined", context);
        });
        out.push(renderPugNodes(definition.body, childContext, mixins));
      }
      continue;
    }
    const each = text.match(/^each\s+([A-Za-z0-9_]+)(?:,\s*([A-Za-z0-9_]+))?\s+in\s+(.+)$/);
    if (each) {
      const list = evalPugExpr(each[3]!, context);
      const items = Array.isArray(list) ? list : [];
      for (let index = 0; index < items.length; index += 1) {
        const childContext: Record<string, unknown> = { ...context, [each[1]!]: items[index] };
        if (each[2]) childContext[each[2]] = index;
        out.push(renderPugNodes(node.children, childContext, mixins));
      }
      if (items.length === 0) {
        const elseIndex = node.children.findIndex((child) => child.text === "else");
        if (elseIndex >= 0) out.push(renderPugNodes(node.children.slice(elseIndex + 1), context, mixins));
      }
      continue;
    }
    if (text === "else") continue;
    const ifNode = text.match(/^if\s+(.+)$/);
    if (ifNode) {
      const branch = truthy(evalPugExpr(ifNode[1]!, context));
      if (branch) out.push(renderPugNodes(node.children, context, mixins));
      else {
        const elseIndex = node.children.findIndex((child) => child.text === "else");
        if (elseIndex >= 0) out.push(renderPugNodes(node.children.slice(elseIndex + 1), context, mixins));
      }
      continue;
    }
    const tag = text.match(/^([A-Za-z][A-Za-z0-9-]*)((?:\.[A-Za-z0-9_-]+)*)(?:\((.*?)\))?(=?)(.*)$/);
    if (!tag) {
      out.push(escapeHtml(text));
      continue;
    }
    const name = tag[1]!;
    const classes = tag[2]!.split(".").filter(Boolean);
    const attrs: Record<string, string> = {};
    for (const attr of splitArgs(tag[3] ?? "")) {
      const attrMatch = attr.match(/^([A-Za-z0-9_:-]+)(?:=(.+))?$/);
      if (!attrMatch) continue;
      const key = attrMatch[1]!;
      const value = attrMatch[2];
      if (value === undefined) attrs[key] = "";
      else {
        const evaluated = evalPugExpr(value, context);
        if (evaluated !== undefined && evaluated !== false && evaluated !== null) attrs[key] = String(evaluated);
      }
    }
    const classValue = attrs.class;
    if (classValue) classes.push(...classValue.split(/\s+/).filter(Boolean));
    delete attrs.class;
    const classAttr = classes.length ? ` class="${escapeHtml(classes.join(" "))}"` : "";
    const attrText = Object.entries(attrs)
      .map(([key, value]) => (value === "" ? ` ${key}` : ` ${key}="${escapeHtml(value)}"`))
      .join("");
    const content = tag[5]?.trim();
    let childContent = "";
    if (tag[4] === "=" && content) childContent = escapeHtml(evalPugExpr(content, context));
    else if (content) childContent = escapeHtml(content.replace(/^\.\s*/, ""));
    out.push(`<${name}${classAttr}${attrText}>${childContent}${node.children.length ? renderPugNodes(node.children, context, mixins) : ""}</${name}>`);
  }
  return out.join("");
}

export function renderPrototype(source: string): string {
  const tree = parsePugTree(source);
  const mixins = new Map<string, { args: string[]; body: PugNode[] }>();
  let data: Record<string, unknown> = {};
  const dataLine = source.match(/^\s*\/\/\s*data:\s*(\{[\s\S]*?\})\s*$/m);
  if (dataLine?.[1]) {
    try {
      data = JSON.parse(dataLine[1]) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }
  let services: Record<string, Record<string, unknown>> = {};
  const servicesLine = source.match(/^\s*\/\/\s*services:\s*(\{[\s\S]*?\})\s*$/m);
  if (servicesLine?.[1]) {
    try {
      services = JSON.parse(servicesLine[1]) as Record<string, Record<string, unknown>>;
    } catch {
      services = {};
    }
  }
  const html = renderPugNodes(tree, data, mixins);
  const serviceRuntime = Object.entries(services)
    .map(([name, methods]) => {
      const calls = Object.entries(methods)
        .map(([method, result]) => `${JSON.stringify(method)}: async () => (${JSON.stringify(result)})`)
        .join(",");
      return `window[${JSON.stringify(name)}] = {${calls}};`;
    })
    .join("\n");
  const document = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>body{font-family:Inter,system-ui,sans-serif;margin:0;padding:0;color:#18212b}${html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ""}</style></head><body>${html.replace(/<style>[\s\S]*?<\/style>/g, "")}<script>${serviceRuntime}</script></body></html>`;
  return `<iframe class="v2-prototype" sandbox="allow-scripts" title="Protótipo" srcdoc="${document.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>`;
}
