import type { Feature, FeatureArchitecturePart } from "./store";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function yaml(value: string): string {
  return JSON.stringify(value);
}

export function buildArchitectureYaml(feature: Feature, parts: FeatureArchitecturePart[]): string {
  const byKind = new Map(parts.map((part) => [part.kind, part]));
  return [
    "version: 1",
    "feature:",
    `  id: ${yaml(feature.key || `draft-${feature.id}`)}`,
    `  title: ${yaml(feature.title)}`,
    `  phase: ${yaml(feature.phase)}`,
    `  repository: ${yaml(feature.repo)}`,
    `  flag: ${yaml(feature.flag)}`,
    "architecture:",
    ...(["problem", "solution", "infrastructure"] as const).map(
      (kind) => `  ${kind}: ${yaml(byKind.get(kind)?.path ?? "")}`,
    ),
    "repositories: []",
    "contexts: []",
    "dependsOn: []",
    "",
  ].join("\n");
}

export function buildDependenciesSvg(feature: Feature): string {
  const title = escapeHtml(feature.key || `F-${feature.id}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="220" viewBox="0 0 760 220" role="img" aria-label="Dependências da arquitetura">
  <rect width="760" height="220" fill="#06090c"/>
  <text x="28" y="34" fill="#7cf7a0" font-family="system-ui" font-size="12" letter-spacing="2">ARQUITETURA · ${title}</text>
  <g font-family="system-ui" font-size="13" fill="#e9f2f6" text-anchor="middle">
    <rect x="24" y="72" width="200" height="76" rx="12" fill="#0d151d" stroke="#2a3b47"/>
    <text x="124" y="104">Problema</text><text x="124" y="124" fill="#8ea3b0" font-size="10">o que resolver</text>
    <rect x="280" y="72" width="200" height="76" rx="12" fill="#0d151d" stroke="#2a3b47"/>
    <text x="380" y="104">Solução</text><text x="380" y="124" fill="#8ea3b0" font-size="10">como resolver</text>
    <rect x="536" y="72" width="200" height="76" rx="12" fill="#0d151d" stroke="#2a3b47"/>
    <text x="636" y="104">Infraestrutura</text><text x="636" y="124" fill="#8ea3b0" font-size="10">onde roda</text>
  </g>
  <g stroke="#7cf7a0" stroke-width="1.5" marker-end="url(#arrow)">
    <line x1="224" y1="110" x2="276" y2="110"/>
    <line x1="480" y1="110" x2="532" y2="110"/>
  </g>
  <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#7cf7a0"/></marker></defs>
  <text x="380" y="190" fill="#8ea3b0" font-family="system-ui" font-size="10" text-anchor="middle">cada parte tem PR e aprovação próprios</text>
</svg>`;
}

export function buildConsolidationHtml(
  feature: Feature,
  parts: FeatureArchitecturePart[],
  prototypeUrl: string,
): string {
  const labels = { problem: "Problema", solution: "Solução", infrastructure: "Infraestrutura" } as const;
  const tabs = parts
    .map(
      (part, index) =>
        `<button class="tab${index === 0 ? " active" : ""}" data-tab="${part.kind}" type="button">${labels[part.kind]}</button>`,
    )
    .join("");
  const panels = parts
    .map(
      (part, index) => `<section class="panel${index === 0 ? " active" : ""}" data-panel="${part.kind}">
        <h2>${labels[part.kind]}</h2>
        <pre>${escapeHtml(part.content)}</pre>
        <p class="hint">PR: ${escapeHtml(part.prUrl || "não publicado")}</p>
      </section>`,
    )
    .join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Arquitetura · ${escapeHtml(feature.key || feature.title)}</title>
<style>
:root{--bg:#06090c;--panel:#0d151d;--line:rgba(255,255,255,.12);--text:#e9f2f6;--muted:#8ea3b0;--accent:#7cf7a0}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(900px 480px at 75% 0%,#132630,var(--bg) 65%);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.shell{max-width:1040px;margin:0 auto;padding:28px 20px 48px}.top{display:flex;justify-content:space-between;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:14px}
.brand{font-size:10px;letter-spacing:.16em;color:var(--accent);font-weight:700}h1{font-size:clamp(24px,4vw,38px);margin:24px 0 6px}.sub{color:var(--muted);font-size:13px;margin:0 0 18px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}.tab{border:1px solid var(--line);background:transparent;color:var(--muted);border-radius:999px;padding:8px 14px;cursor:pointer;font:inherit;font-size:12px}.tab.active{background:var(--accent);color:#06120a;border-color:transparent;font-weight:700}
.panel{display:none;border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.025);padding:18px}.panel.active{display:block}h2{font-size:20px;margin:0 0 12px}
pre{white-space:pre-wrap;word-break:break-word;color:var(--muted);font:12px/1.65 ui-monospace,SFMono-Regular,Menlo,monospace;max-height:520px;overflow:auto;margin:0}
.hint{color:var(--muted);font-size:11px;margin:14px 0 0}.links{display:flex;gap:14px;flex-wrap:wrap;margin-top:18px;font-size:12px}.links a{color:var(--accent)}
footer{margin-top:24px;border-top:1px solid var(--line);padding-top:12px;color:var(--muted);font-size:10.5px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
</style></head><body><div class="shell">
<header class="top"><span class="brand">FRED · CONSOLIDAÇÃO DA ARQUITETURA</span><span class="hint">${escapeHtml(feature.status)} · ${escapeHtml(feature.phase)}</span></header>
<h1>${escapeHtml(feature.key || "Feature")} · ${escapeHtml(feature.title)}</h1>
<p class="sub">${escapeHtml(feature.summary || "Problema, solução e infraestrutura em uma visão consolidada.")}</p>
<div class="tabs">${tabs}</div>${panels}
<div class="links"><a href="dependencies.svg">grafo de dependências</a>${prototypeUrl ? `<a href="${escapeHtml(prototypeUrl)}">protótipo aprovado</a>` : ""}<a href="architecture.yaml">architecture.yaml</a></div>
<footer><span>Gerado pelo Fred · documento de arquitetura</span><span>${new Date().toISOString().slice(0, 10)}</span></footer>
</div><script>
const tabs=[...document.querySelectorAll('[data-tab]')],panels=[...document.querySelectorAll('[data-panel]')];
tabs.forEach(tab=>tab.addEventListener('click',()=>{tabs.forEach(t=>t.classList.toggle('active',t===tab));panels.forEach(p=>p.classList.toggle('active',p.dataset.panel===tab.dataset.tab));}));
</script></body></html>`;
}
