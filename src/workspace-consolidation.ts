import type { Feature, FeatureArchitecturePart, WorkspaceRecord } from "./store";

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

export interface WorkspaceArchitectureInput {
  workspace: WorkspaceRecord;
  features: Feature[];
  parts: FeatureArchitecturePart[];
}

export function buildWorkspaceDepsYaml(input: WorkspaceArchitectureInput): string {
  const byFeature = new Map<number, FeatureArchitecturePart[]>();
  for (const part of input.parts) {
    const list = byFeature.get(part.featureId) ?? [];
    list.push(part);
    byFeature.set(part.featureId, list);
  }
  return [
    "version: 1",
    `workspace: ${yaml(input.workspace.name)}`,
    "repositories: []",
    "features:",
    ...input.features.flatMap((feature) => {
      const parts = byFeature.get(feature.id) ?? [];
      return [
        `  - id: ${yaml(feature.key)}`,
        `    title: ${yaml(feature.title)}`,
        `    repository: ${yaml(feature.repo)}`,
        `    flag: ${yaml(feature.flag)}`,
        `    phase: ${yaml(feature.phase)}`,
        "    architecture:",
        ...parts.map((part) => `      ${part.kind}: ${yaml(part.path)}`),
      ];
    }),
    "",
  ].join("\n");
}

export function buildWorkspaceDependenciesSvg(features: Feature[]): string {
  const width = 900;
  const height = 110 + Math.max(1, features.length) * 86;
  const nodes = features
    .map((feature, index) => {
      const y = 82 + index * 86;
      return `<g><rect x="48" y="${y}" width="380" height="58" rx="12" fill="#0d151d" stroke="#2a3b47"/>
        <text x="68" y="${y + 24}" fill="#e9f2f6" font-family="system-ui" font-size="13">${escapeHtml(feature.key)} · ${escapeHtml(feature.title)}</text>
        <text x="68" y="${y + 44}" fill="#8ea3b0" font-family="system-ui" font-size="10">${escapeHtml(feature.phase)} · ${escapeHtml(feature.repo || "workspace")}</text>
        <line x1="430" y1="${y + 29}" x2="500" y2="${y + 29}" stroke="#7cf7a0" stroke-width="1.4" marker-end="url(#arrow)"/>
        <rect x="504" y="${y}" width="330" height="58" rx="12" fill="#0d151d" stroke="#2a3b47"/>
        <text x="524" y="${y + 24}" fill="#e9f2f6" font-family="system-ui" font-size="12">arquitetura consolidada</text>
        <text x="524" y="${y + 44}" fill="#8ea3b0" font-family="system-ui" font-size="10">problema · solução · infraestrutura</text></g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Arquitetura do workspace">
  <rect width="${width}" height="${height}" fill="#06090c"/>
  <text x="24" y="34" fill="#7cf7a0" font-family="system-ui" font-size="12" letter-spacing="2">ARQUITETURA DO WORKSPACE</text>
  <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#7cf7a0"/></marker></defs>
  ${nodes}
  <footer><text x="24" y="${height - 16}" fill="#8ea3b0" font-family="system-ui" font-size="10">gerado pelo Fred · visão global</text></footer>
</svg>`;
}

export function buildWorkspaceArchitectureHtml(input: WorkspaceArchitectureInput): string {
  const cards = input.features
    .map(
      (feature) => `<article class="card">
        <span class="eyebrow">${escapeHtml(feature.key)}</span>
        <h2>${escapeHtml(feature.title)}</h2>
        <p>${escapeHtml(feature.summary || "Feature com arquitetura consolidada.")}</p>
        <small>${escapeHtml(feature.phase)} · ${escapeHtml(feature.repo || "workspace")}</small>
        ${feature.consolidationPrUrl ? `<a href="${escapeHtml(feature.consolidationPrUrl)}">PR da consolidação</a>` : ""}
      </article>`,
    )
    .join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Arquitetura do workspace · ${escapeHtml(input.workspace.name)}</title>
<style>
:root{--bg:#06090c;--panel:#0d151d;--line:rgba(255,255,255,.12);--text:#e9f2f6;--muted:#8ea3b0;--accent:#7cf7a0}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(900px 480px at 75% 0%,#132630,var(--bg) 65%);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.shell{max-width:1080px;margin:0 auto;padding:30px 20px 50px}.top{display:flex;justify-content:space-between;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:14px}
.brand{font-size:10px;letter-spacing:.16em;color:var(--accent);font-weight:700}h1{font-size:clamp(26px,4vw,40px);margin:24px 0 6px}.sub{color:var(--muted);font-size:13px;margin:0 0 22px}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.card{border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.025);padding:16px}
.eyebrow{font-size:9px;letter-spacing:.14em;color:var(--accent)}h2{font-size:17px;margin:5px 0 7px}.card p{color:var(--muted);font-size:12px;line-height:1.55;margin:0 0 10px}.card small{color:var(--muted);font-size:10px}.card a{display:inline-block;margin-top:10px;color:var(--accent);font-size:11px}
.links{display:flex;gap:14px;flex-wrap:wrap;margin:20px 0;font-size:12px}.links a{color:var(--accent)}
footer{margin-top:24px;border-top:1px solid var(--line);padding-top:12px;color:var(--muted);font-size:10.5px}
@media(max-width:720px){.grid{grid-template-columns:1fr}}
</style></head><body><div class="shell">
<header class="top"><span class="brand">FRED · ARQUITETURA DO WORKSPACE</span><span>${escapeHtml(input.workspace.branch || "main")}</span></header>
<h1>${escapeHtml(input.workspace.name)}</h1>
<p class="sub">Visão consolidada das features, repositórios e dependências do workspace.</p>
<div class="links"><a href="dependencies.svg">grafo de dependências</a><a href="../../workspace-deps.yaml">workspace-deps.yaml</a></div>
<section class="grid">${cards || "<p>Nenhuma feature consolidada.</p>"}</section>
<footer>Gerado pelo Fred · ${new Date().toISOString().slice(0, 10)}</footer>
</div></body></html>`;
}

export function buildConsolidationLock(input: WorkspaceArchitectureInput): string {
  return [
    "version: 1",
    `workspace: ${yaml(input.workspace.name)}`,
    `generatedAt: ${yaml(new Date().toISOString())}`,
    "features:",
    ...input.features.map((feature) => `  - ${yaml(feature.key)}`),
    "",
  ].join("\n");
}
