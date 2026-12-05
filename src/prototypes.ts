import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AttachmentContext } from "./attachments";
import type { GeneratedPrototypeRecord, Store } from "./store";

export interface GeneratedPrototypeView {
  id: number;
  title: string;
  source: string;
  url: string;
  prompt: string;
  createdAt: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function firstSentence(value: string, max = 70): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean) return "Protótipo sem título";
  const sentence = clean.split(/(?<=[.!?])\s/)[0] ?? clean;
  return sentence.length > max ? `${sentence.slice(0, max - 1)}...` : sentence;
}

export function sanitizeGeneratedHtml(raw: string): string {
  let html = raw.trim();
  html = html.replace(/^```(?:html)?\s*/i, "").replace(/```\s*$/i, "");
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["'][^"']*["'][^>]*>\s*<\/script>/gi, "");
  html = html.replace(/<link\b[^>]*>/gi, "");
  html = html.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "");
  html = html.replace(/<iframe\b[^>]*\/?>/gi, "");
  html = html.replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, "");
  html = html.replace(/<embed\b[^>]*\/?>/gi, "");
  html = html.replace(/<base\b[^>]*\/?>/gi, "");
  html = html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  if (html.length > 300_000) html = html.slice(0, 300_000);
  if (!/<html[\s>]/i.test(html)) {
    html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Protótipo</title></head><body>${html}</body></html>`;
  }
  if (!/^<!doctype html>/i.test(html)) {
    html = `<!doctype html>\n${html.replace(/^<!doctype[^>]*>/i, "")}`;
  }
  return html;
}

export function extractHtml(raw: string): string | null {
  const cleaned = raw.trim().replace(/^```(?:html)?\s*/i, "").replace(/```\s*$/i, "");
  const lower = cleaned.toLowerCase();
  const doctype = lower.indexOf("<!doctype");
  const htmlStart = lower.indexOf("<html");
  const start = doctype >= 0 ? doctype : htmlStart;
  if (start < 0) {
    if (!/<body[\s>]/i.test(cleaned)) return null;
    return sanitizeGeneratedHtml(cleaned);
  }
  const end = lower.lastIndexOf("</html>");
  const slice = end > start ? cleaned.slice(start, end + 7) : cleaned.slice(start);
  return slice.trim().length > 80 ? sanitizeGeneratedHtml(slice) : null;
}

export function buildPrototypePrompt(context: AttachmentContext, prompt: string, videoNames: string[] = []): string {
  const attachments = context.text ? `\n\nConteúdo dos anexos:\n${context.text}` : "";
  const videos = videoNames.length ? `\nVídeos anexados (referência, não analisados): ${videoNames.join(", ")}.` : "";
  return `Briefing: ${prompt}\n\nCrie um protótipo de produto a partir do briefing abaixo. O protótipo deve ser uma página HTML autocontida, responsiva, em português do Brasil, com tema escuro e acento verde. Use dados fictícios coerentes. Não use recursos externos, imagens remotas, fontes externas, fetch, localStorage ou navegação. Inclua estados de tela, pelo menos uma interação visual simples e um botão que simule a ação principal. Devolva somente o documento HTML completo, começando em <!doctype html>.${attachments}${videos}`;
}

export function localPrototypeHtml(input: {
  prompt: string;
  context: AttachmentContext;
  title?: string;
  source?: string;
}): string {
  const title = input.title || firstSentence(input.prompt);
  const objective = input.prompt.trim() || "Explorar o fluxo principal do produto.";
  const attachments = input.context?.used?.length
    ? input.context.text
    : "Nenhum anexo foi incluído. O protótipo usa apenas o objetivo descrito.";
  const videoNames = (input.context?.videos ?? []).map((video) => video.name);
  const badge = input.source === "llm" ? "protótipo assistido" : "protótipo local";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { --bg:#06090c; --panel:#0d151d; --panel2:#111d27; --line:rgba(255,255,255,.1); --text:#e9f2f6; --muted:#8ea3b0; --accent:#7cf7a0; --warn:#f7c77c; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,"Segoe UI",sans-serif; background:radial-gradient(900px 500px at 60% 0%,#12222b,var(--bg) 65%); color:var(--text); }
  .shell { max-width:1040px; margin:0 auto; padding:28px 22px 48px; }
  .top { display:flex; justify-content:space-between; align-items:center; gap:16px; border-bottom:1px solid var(--line); padding-bottom:16px; }
  .brand { display:flex; align-items:center; gap:10px; font-weight:700; letter-spacing:.14em; font-size:13px; }
  .orb { width:24px; height:24px; border-radius:8px; background:conic-gradient(from 140deg,var(--accent),#66e3d2,#1d5f55,var(--accent)); box-shadow:0 0 22px rgba(124,247,160,.3); }
  .badge { font-size:9px; letter-spacing:.14em; text-transform:uppercase; color:var(--accent); border:1px solid rgba(124,247,160,.3); background:rgba(124,247,160,.07); border-radius:999px; padding:4px 8px; }
  h1 { font-size:clamp(24px,4vw,40px); line-height:1.08; margin:34px 0 12px; max-width:780px; letter-spacing:-.02em; }
  .lead { color:var(--muted); max-width:700px; line-height:1.6; font-size:14px; }
  .actions { display:flex; gap:8px; flex-wrap:wrap; margin:22px 0 34px; }
  button { font:inherit; cursor:pointer; border-radius:9px; padding:10px 16px; border:1px solid var(--line); background:rgba(255,255,255,.04); color:var(--text); }
  button.primary { background:var(--accent); color:#06120a; border-color:transparent; font-weight:700; }
  .grid { display:grid; grid-template-columns:1.2fr .8fr; gap:16px; }
  .panel { border:1px solid var(--line); border-radius:14px; background:rgba(255,255,255,.025); padding:18px; }
  .panel h2 { margin:0 0 10px; font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted); }
  .panel p { color:var(--muted); font-size:12.5px; line-height:1.6; margin:0 0 8px; }
  .steps { display:grid; gap:8px; margin-top:10px; }
  .step { display:grid; grid-template-columns:26px 1fr; gap:10px; align-items:start; border:1px solid var(--line); border-radius:10px; padding:10px; }
  .step b { display:grid; place-items:center; width:24px; height:24px; border-radius:8px; background:rgba(124,247,160,.1); color:var(--accent); font-size:10px; }
  .cards { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; margin-top:12px; }
  .card { border:1px solid var(--line); border-radius:10px; padding:12px; background:var(--panel); }
  .card strong { display:block; font-size:12px; margin-bottom:4px; }
  .card small { color:var(--muted); font-size:10.5px; line-height:1.4; }
  .status { margin-top:14px; padding:10px 12px; border-radius:9px; border:1px dashed rgba(124,247,160,.3); color:var(--muted); font-size:12px; }
  .status.on { color:var(--accent); border-color:var(--accent); }
  .files { margin-top:8px; padding-left:18px; color:var(--muted); font-size:12px; line-height:1.7; }
  footer { margin-top:28px; border-top:1px solid var(--line); padding-top:12px; color:var(--muted); font-size:10.5px; display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  @media (max-width:760px) { .grid { grid-template-columns:1fr; } .cards { grid-template-columns:1fr; } }
</style>
</head>
<body>
<div class="shell">
  <header class="top">
    <div class="brand"><span class="orb"></span> FRED · PROTÓTIPO</div>
    <span class="badge">${badge}</span>
  </header>
  <h1>${escapeHtml(title)}</h1>
  <p class="lead">${escapeHtml(objective)}</p>
  <div class="actions">
    <button class="primary" id="main-action">Simular ação principal</button>
    <button id="secondary-action">Ver detalhes</button>
  </div>
  <div class="grid">
    <section class="panel">
      <h2>Fluxo proposto</h2>
      <div class="steps">
        <div class="step"><b>01</b><div><strong>Entender</strong><p>O PO descreve o problema e anexa o material de apoio.</p></div></div>
        <div class="step"><b>02</b><div><strong>Comparar</strong><p>O time recebe as alternativas e o PO escolhe o caminho.</p></div></div>
        <div class="step"><b>03</b><div><strong>Decidir</strong><p>A escolha vira entrega pequena com critério de aceite.</p></div></div>
      </div>
      <p class="status" id="status">Nenhuma interação ainda.</p>
    </section>
    <aside class="panel">
      <h2>Briefing</h2>
      <p>${escapeHtml(attachments.slice(0, 700))}</p>
      ${videoNames.length ? `<h2>Vídeos</h2><ul class="files">${videoNames.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul>` : ""}
      <h2>Componentes</h2>
      <div class="cards">
        <div class="card"><strong>Entrada</strong><small>Briefing, anexos e objetivo.</small></div>
        <div class="card"><strong>Palco</strong><small>Protótipo e comparação lado a lado.</small></div>
        <div class="card"><strong>Decisão</strong><small>Escolha explícita do PO.</small></div>
        <div class="card"><strong>Registro</strong><small>Decisão e documentação no mesmo fluxo.</small></div>
      </div>
    </aside>
  </div>
  <footer><span>Protótipo descartável gerado pelo Fred · ${badge}</span><span>${new Date().toISOString().slice(0, 10)}</span></footer>
</div>
<script>
  const status = document.getElementById('status');
  document.getElementById('main-action').addEventListener('click', () => {
    status.textContent = 'Ação simulada: o fluxo principal foi disparado e aguarda a decisão do PO.';
    status.classList.add('on');
  });
  document.getElementById('secondary-action').addEventListener('click', () => {
    status.textContent = 'Detalhes do briefing: ${escapeHtml(title).replace(/'/g, "\\'")}';
    status.classList.remove('on');
  });
</script>
</body>
</html>`;
}

export class PrototypeService {
  private readonly dir: string;

  constructor(
    private readonly store: Store,
    dataDir: string,
  ) {
    this.dir = join(dataDir, "generated");
    mkdirSync(this.dir, { recursive: true });
  }

  save(input: {
    title: string;
    prompt: string;
    source: string;
    attachmentIds: number[];
    html: string;
  }): GeneratedPrototypeView {
    const filename = `${randomUUID()}.html`;
    const path = join(this.dir, filename);
    writeFileSync(path, sanitizeGeneratedHtml(input.html), "utf8");
    const record = this.store.addGeneratedPrototype({
      title: input.title,
      prompt: input.prompt.slice(0, 4_000),
      source: input.source,
      attachmentIds: input.attachmentIds.join(","),
      path,
    });
    this.store.addEvent(
      "prototype",
      `Protótipo gerado: ${record.title}`,
      `${input.source === "llm" ? "Com LLM" : "Modo local"} · ${input.attachmentIds.length} anexo(s).`,
    );
    return this.view(record);
  }

  list(): GeneratedPrototypeView[] {
    return this.store.listGeneratedPrototypes().map((record) => this.view(record));
  }

  content(id: number): { record: GeneratedPrototypeRecord; html: string } | null {
    const record = this.store.getGeneratedPrototype(id);
    if (!record || !existsSync(record.path)) return null;
    try {
      return { record, html: readFileSync(record.path, "utf8") };
    } catch {
      return null;
    }
  }

  remove(id: number): boolean {
    const record = this.store.getGeneratedPrototype(id);
    if (!record) return false;
    try {
      if (existsSync(record.path)) unlinkSync(record.path);
    } catch {
      // arquivo já removido
    }
    this.store.deleteGeneratedPrototype(id);
    return true;
  }

  private view(record: GeneratedPrototypeRecord): GeneratedPrototypeView {
    return {
      id: record.id,
      title: record.title,
      source: record.source,
      prompt: record.prompt,
      createdAt: record.createdAt,
      url: `/api/prototypes/${record.id}/content`,
    };
  }
}
