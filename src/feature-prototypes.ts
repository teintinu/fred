import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FeaturePrototypeRecord, Store } from "./store";

export interface PrototypeVariant {
  id?: string;
  title: string;
  description?: string;
  action?: string;
}

export interface FeaturePrototypeInput {
  title: string;
  variants?: PrototypeVariant[];
  scenarios?: string[];
  personas?: string[];
}

export interface FeaturePrototypeView {
  id: number;
  featureId: number;
  title: string;
  status: string;
  chosenVariant: string;
  scenarios: string[];
  personas: string[];
  url: string;
  prUrl: string;
  prBranch: string;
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

function clean(value: string, max = 200): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function variants(input: FeaturePrototypeInput): Array<Required<PrototypeVariant> & { id: string }> {
  const provided = (input.variants ?? []).filter((variant) => clean(variant.title, 120));
  const base = provided.length
    ? provided.slice(0, 3)
    : [
        { title: "Fluxo direto", description: "Menos passos, decisão rápida." },
        { title: "Fluxo assistido", description: "Contexto e confirmação antes da ação." },
        { title: "Fluxo em lote", description: "Seleção múltipla e revisão no fim." },
      ];
  return base.map((variant, index) => ({
    id: /^[A-C]$/.test(variant.id ?? "") ? variant.id! : String.fromCharCode(65 + index),
    title: clean(variant.title, 120),
    description: clean(variant.description ?? "Alternativa para comparar com as demais.", 300),
    action: clean(variant.action ?? "Simular ação principal", 80),
  }));
}

function options(values: string[], fallback: string[]): string[] {
  const cleaned = values.map((value) => clean(value, 120)).filter(Boolean).slice(0, 12);
  return cleaned.length ? cleaned : fallback;
}

export function buildFeaturePrototypeHtml(input: FeaturePrototypeInput): string {
  const alternatives = variants(input);
  const personas = options(input.personas ?? [], ["Operador", "Gestor", "Visitante"]);
  const scenarios = options(input.scenarios ?? [], ["Fluxo principal", "Erro", "Estado vazio"]);
  const title = clean(input.title, 120) || "Protótipo da feature";
  const personaOptions = personas.map((value) => `<option>${escapeHtml(value)}</option>`).join("");
  const scenarioOptions = scenarios.map((value) => `<option>${escapeHtml(value)}</option>`).join("");
  const tabs = alternatives
    .map(
      (variant, index) =>
        `<button class="tab${index === 0 ? " active" : ""}" type="button" data-tab="${variant.id}" role="tab" aria-selected="${index === 0}">${variant.id} · ${escapeHtml(variant.title)}</button>`,
    )
    .join("");
  const panels = alternatives
    .map(
      (variant, index) => `
      <section class="panel${index === 0 ? " active" : ""}" data-panel="${variant.id}" role="tabpanel">
        <div class="panel-head">
          <div><span class="eyebrow">ALTERNATIVA ${variant.id}</span><h2>${escapeHtml(variant.title)}</h2></div>
          <span class="chip">${escapeHtml(personas[0] ?? "Persona")} · ${escapeHtml(scenarios[0] ?? "Cenário")}</span>
        </div>
        <p class="lead">${escapeHtml(variant.description)}</p>
        <div class="grid">
          <article class="card"><span class="eyebrow">ESTADO</span><strong>${escapeHtml(scenarios[0] ?? "Fluxo principal")}</strong><p>Dados fictícios para validar leitura, ação e confirmação.</p></article>
          <article class="card"><span class="eyebrow">PERSONA</span><strong>${escapeHtml(personas[0] ?? "Operador")}</strong><p>O seletor acima troca o contexto percebido sem recarregar a página.</p></article>
          <article class="card"><span class="eyebrow">AÇÃO</span><strong>${escapeHtml(variant.action)}</strong><p>O clique simula o caminho principal e mostra o retorno.</p></article>
        </div>
        <div class="actions">
          <button class="primary" type="button" data-action="${variant.id}">${escapeHtml(variant.action)}</button>
          <button class="ghost" type="button" data-choice="${variant.id}">Escolher alternativa ${variant.id}</button>
        </div>
        <p class="status" data-status="${variant.id}">Nenhuma interação ainda.</p>
      </section>`,
    )
    .join("");
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{--bg:#06090c;--panel:#0d151d;--line:rgba(255,255,255,.12);--text:#e9f2f6;--muted:#8ea3b0;--accent:#7cf7a0;--accent2:#67e8f9}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(900px 480px at 70% 0%,#132630,var(--bg) 65%);color:var(--text)}
.shell{max-width:1100px;margin:0 auto;padding:26px 20px 48px}.top{display:flex;justify-content:space-between;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:14px}
.brand{font-size:11px;letter-spacing:.16em;color:var(--accent);font-weight:700}.controls{display:flex;gap:8px;flex-wrap:wrap}
select{background:#0b131a;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font:inherit;font-size:12px}
h1{font-size:clamp(24px,4vw,38px);margin:24px 0 8px;letter-spacing:-.02em}.sub{color:var(--muted);font-size:13px;margin:0 0 20px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}.tab{background:transparent;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:8px 14px;font:inherit;font-size:12px;cursor:pointer}.tab.active{color:#06120a;background:var(--accent);border-color:transparent;font-weight:700}
.panel{display:none;border:1px solid var(--line);border-radius:16px;background:rgba(255,255,255,.025);padding:20px}.panel.active{display:block}
.panel-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.eyebrow{font-size:9px;letter-spacing:.15em;color:var(--muted)}h2{font-size:22px;margin:4px 0 0}.chip{font-size:10px;border:1px solid rgba(124,247,160,.3);color:var(--accent);border-radius:999px;padding:5px 9px;white-space:nowrap}
.lead{color:var(--muted);font-size:13px;line-height:1.6}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}.card{border:1px solid var(--line);border-radius:12px;padding:13px;background:var(--panel)}.card strong{display:block;margin:6px 0 4px;font-size:14px}.card p{margin:0;color:var(--muted);font-size:11.5px;line-height:1.5}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}button.primary,button.ghost{font:inherit;border-radius:9px;padding:10px 14px;cursor:pointer}button.primary{background:var(--accent);color:#06120a;border:0;font-weight:700}button.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}
.status{margin:14px 0 0;padding:10px 12px;border:1px dashed rgba(124,247,160,.3);border-radius:9px;color:var(--muted);font-size:12px}.status.on{color:var(--accent);border-color:var(--accent)}
footer{margin-top:24px;border-top:1px solid var(--line);padding-top:12px;color:var(--muted);font-size:10.5px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
@media(max-width:760px){.grid{grid-template-columns:1fr}.panel-head{display:block}.chip{display:inline-block;margin-top:8px}}
</style>
</head>
<body>
<div class="shell">
  <header class="top"><span class="brand">FRED · PROTÓTIPO DA FEATURE</span><div class="controls"><label><span class="eyebrow">PERSONA</span><select id="persona" aria-label="Persona">${personaOptions}</select></label><label><span class="eyebrow">CENÁRIO</span><select id="scenario" aria-label="Cenário">${scenarioOptions}</select></label></div></header>
  <h1>${escapeHtml(title)}</h1>
  <p class="sub">Compare as alternativas, escolha persona e cenário e registre a decisão no Fred.</p>
  <div class="tabs" role="tablist">${tabs}</div>
  ${panels}
  <footer><span>Documento de prototipação · dados fictícios</span><span>${new Date().toISOString().slice(0, 10)}</span></footer>
</div>
<script>
const tabs=[...document.querySelectorAll('[data-tab]')];
const panels=[...document.querySelectorAll('[data-panel]')];
function activate(id){tabs.forEach(tab=>{const on=tab.dataset.tab===id;tab.classList.toggle('active',on);tab.setAttribute('aria-selected',String(on))});panels.forEach(panel=>panel.classList.toggle('active',panel.dataset.panel===id));}
tabs.forEach(tab=>tab.addEventListener('click',()=>activate(tab.dataset.tab)));
document.querySelectorAll('[data-action]').forEach(button=>button.addEventListener('click',()=>{const status=document.querySelector('[data-status="'+button.dataset.action+'"]');if(status){status.textContent='Ação simulada para '+document.getElementById('persona').value+' em '+document.getElementById('scenario').value+'.';status.classList.add('on');}}));
document.querySelectorAll('[data-choice]').forEach(button=>button.addEventListener('click',()=>{const status=document.querySelector('[data-status="'+button.dataset.choice+'"]');if(status){status.textContent='Alternativa '+button.dataset.choice+' marcada. Confirme a escolha no Fred.';status.classList.add('on');}}));
</script>
</body>
</html>`;
}

export class FeaturePrototypeService {
  private readonly dir: string;

  constructor(
    private readonly store: Store,
    dataDir: string,
  ) {
    this.dir = join(dataDir, "feature-prototypes");
    mkdirSync(this.dir, { recursive: true });
  }

  create(featureId: number, input: FeaturePrototypeInput): FeaturePrototypeView {
    const title = clean(input.title, 120) || "Protótipo da feature";
    const html = buildFeaturePrototypeHtml({ ...input, title });
    const filename = `${randomUUID()}.html`;
    const path = join(this.dir, filename);
    writeFileSync(path, html, "utf8");
    const record = this.store.addFeaturePrototype({
      featureId,
      title,
      path,
      scenarios: JSON.stringify(options(input.scenarios ?? [], ["Fluxo principal", "Erro", "Estado vazio"])),
      personas: JSON.stringify(options(input.personas ?? [], ["Operador", "Gestor", "Visitante"])),
      variants: JSON.stringify(variants(input)),
    });
    this.store.addEvent("prototype", `Protótipo da feature criado: ${title}`, `Feature ${featureId}`);
    return this.view(record);
  }

  latest(featureId: number): FeaturePrototypeView | null {
    const record = this.store.latestFeaturePrototype(featureId);
    return record ? this.view(record) : null;
  }

  viewWithPr(featureId: number, prUrl: string, branch: string): FeaturePrototypeView | null {
    const latest = this.store.latestFeaturePrototype(featureId);
    if (!latest) return null;
    const record = this.store.setFeaturePrototypePr(latest.id, prUrl, branch);
    return record ? this.view(record) : null;
  }

  choose(featureId: number, variant: string): FeaturePrototypeView | null {
    const id = variant.trim().toUpperCase();
    if (!/^[A-C]$/.test(id)) return null;
    const record = this.store.chooseFeaturePrototype(featureId, id);
    if (!record) return null;
    this.store.addEvent("prototype", `Alternativa escolhida: ${id}`, `Feature ${featureId}`);
    return this.view(record);
  }

  approvedHtml(featureId: number): { record: FeaturePrototypeRecord; html: string } | null {
    const record = this.store.latestFeaturePrototype(featureId);
    if (!record || !record.chosenVariant) return null;
    try {
      const scenarios = JSON.parse(record.scenarios) as string[];
      const personas = JSON.parse(record.personas) as string[];
      const all = JSON.parse(record.variants) as Array<{ id: string; title: string; description: string; action: string }>;
      const chosen = all.filter((variant) => variant.id === record.chosenVariant);
      return {
        record,
        html: buildFeaturePrototypeHtml({
          title: record.title,
          variants: chosen.length ? chosen : all,
          scenarios,
          personas,
        }),
      };
    } catch {
      return null;
    }
  }

  content(id: number): { record: FeaturePrototypeRecord; html: string } | null {
    const record = this.store.getFeaturePrototype(id);
    if (!record || !existsSync(record.path)) return null;
    try {
      return { record, html: readFileSync(record.path, "utf8") };
    } catch {
      return null;
    }
  }

  private view(record: FeaturePrototypeRecord): FeaturePrototypeView {
    let scenarios: string[] = [];
    let personas: string[] = [];
    try {
      scenarios = JSON.parse(record.scenarios) as string[];
      personas = JSON.parse(record.personas) as string[];
    } catch {
      // listas inválidas ficam vazias
    }
    return {
      id: record.id,
      featureId: record.featureId,
      title: record.title,
      status: record.status,
      chosenVariant: record.chosenVariant,
      scenarios,
      personas,
      url: `/api/feature-prototypes/${record.id}/content`,
      prUrl: record.prUrl,
      prBranch: record.prBranch,
      createdAt: record.createdAt,
    };
  }
}
