import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LlmProvider } from "./providers/types";
import type { ConversationMessageRecord, ConversationRecord } from "./store";

interface BrainstormGithub {
  token: string;
  apiUrl: string;
}

interface BrainstormFeature {
  id: number;
  key: string;
  title: string;
  summary: string;
}

interface ConcludedBrainstorm {
  url: string;
  branch: string;
  path: string;
  paths: string[];
  spec: string;
}

function plain(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/[*_`#>]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "brainstorm";
}

export function buildFeatureIndex(
  existing: string,
  features: BrainstormFeature[],
): string {
  const rows = new Map<string, string>();
  for (const line of existing.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("INDICE") || trimmed.startsWith("ATUALIZADO") || trimmed.startsWith("ID |")) continue;
    const id = trimmed.split("|")[0]?.trim() ?? "";
    if (id) rows.set(id, trimmed);
  }
  for (const feature of features) {
    const id = String(feature.id);
    rows.set(
      id,
      [
        id,
        feature.key || `draft-${feature.id}`,
        feature.title,
        "brainstorm",
        feature.key ? "active" : "draft",
        featureSpecPath(feature),
      ].join(" | "),
    );
  }
  return [
    "INDICE DE FEATURES",
    `ATUALIZADO EM: ${new Date().toISOString()}`,
    "ID | CHAVE | TITULO | FASE | STATUS | CAMINHO",
    ...[...rows.entries()].sort(([a], [b]) => Number(a) - Number(b)).map(([, line]) => line),
    "",
  ].join("\n");
}

export function featureSpecPath(feature: BrainstormFeature): string {
  const folder = feature.key || `draft-${feature.id}`;
  return `docs/features/${folder}-${slug(feature.title)}/spec.pt-BR.txt`;
}

function parseRepo(url: string): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

export class BrainstormService {
  constructor(
    private readonly dataDir: string,
    private readonly github: () => BrainstormGithub,
  ) {}

  private draftPath(conversationId: number): string {
    return join(this.dataDir, "brainstorm", `conversation-${conversationId}.txt`);
  }

  updateDraft(conversation: ConversationRecord, messages: ConversationMessageRecord[]): string {
    const path = this.draftPath(conversation.id);
    mkdirSync(join(this.dataDir, "brainstorm"), { recursive: true });
    const transcript = messages
      .slice(-30)
      .map((message) => `${message.role === "user" ? "PO" : "FRED"}: ${plain(message.content).slice(0, 2_000)}`)
      .join("\n\n");
    const content = plain(`ESPECIFICACAO EM RASCUNHO
CONVERSA: ${conversation.title}
ATUALIZADA EM: ${new Date().toISOString()}

1. PEDIDO E CONTEXTO
${transcript}

2. PONTOS EM ABERTO
A consolidar quando o PO concluir o brainstorm.
`);
    writeFileSync(path, content, "utf8");
    return content;
  }

  readDraft(conversationId: number): string {
    const path = this.draftPath(conversationId);
    return existsSync(path) ? readFileSync(path, "utf8") : "";
  }

  async conclude(input: {
    conversation: ConversationRecord;
    workspaceRootUrl: string;
    llm: LlmProvider | null;
    features?: BrainstormFeature[];
    briefText?: string;
  }): Promise<ConcludedBrainstorm> {
    const github = this.github();
    if (!github.token) throw new Error("GitHub sem token para abrir o PR da especificação.");
    const repo = parseRepo(input.workspaceRootUrl);
    if (!repo) throw new Error("Remoto do workspace não é GitHub.");

    const draft = this.readDraft(input.conversation.id);
    if (!draft.trim()) throw new Error("Não há rascunho de especificação para concluir.");

    let spec = draft;
    const source = [input.briefText?.trim(), draft].filter(Boolean).join("\n\nTRANSCRICAO DO BRAINSTORM:\n");
    if (input.llm) {
      try {
        spec = await input.llm.complete({
          system:
            "Transforme o documento de produto e o brainstorm abaixo em uma especificação em texto plano, em português do Brasil, sem Markdown. Use as seções: PROBLEMA, OBJETIVO, ESCOPO, FORA DE ESCOPO, PERFIS, REGRAS, DECISOES, CRITERIOS DE ACEITE, RISCOS, PESQUISAS e PONTOS EM ABERTO. Não invente decisão que não esteja no texto.",
          messages: [{ role: "user", content: source.slice(0, 32_000) }],
        });
      } catch {
        // mantém o rascunho
      }
    }
    spec = plain(spec).slice(0, 30_000);
    const features = (input.features ?? []).slice(0, 20);
    const files = features.length
      ? features.map((feature) => ({
          path: featureSpecPath(feature),
          content: plain(`FEATURE: ${feature.key || `draft-${feature.id}`}
TITULO: ${feature.title}
FASE: brainstorm
STATUS: draft

${feature.summary ? `RESUMO: ${feature.summary}\n\n` : ""}${spec}`),
        }))
      : [{ path: `docs/brainstorm/${slug(input.conversation.title)}.txt`, content: spec }];
    const path = files[0]!.path;
    const branch = `brainstorm/${input.conversation.id}-${slug(input.conversation.title)}`;
    const api = github.apiUrl.replace(/\/+$/, "");
    const headers = {
      authorization: `Bearer ${github.token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "fred-app",
    };

    const mainResponse = await fetch(`${api}/repos/${repo.owner}/${repo.repo}/git/ref/heads/main`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!mainResponse.ok) throw new Error(`GitHub não devolveu a ref de main (HTTP ${mainResponse.status}).`);
    const main = (await mainResponse.json()) as { object?: { sha?: string } };
    const mainSha = main.object?.sha;
    if (!mainSha) throw new Error("GitHub não devolveu o SHA de main.");

    const refResponse = await fetch(`${api}/repos/${repo.owner}/${repo.repo}/git/refs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: mainSha }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!refResponse.ok) {
      const detail = (await refResponse.text()).slice(0, 300);
      throw new Error(`GitHub não criou a branch do brainstorm (HTTP ${refResponse.status}): ${detail}`);
    }

    const indexPath = "docs/features/INDEX.txt";
    const indexResponse = await fetch(
      `${api}/repos/${repo.owner}/${repo.repo}/contents/${indexPath.split("/").map(encodeURIComponent).join("/")}?ref=main`,
      { headers, signal: AbortSignal.timeout(15_000) },
    );
    let indexSha = "";
    let existingIndex = "";
    if (indexResponse.ok) {
      const indexPayload = (await indexResponse.json()) as { content?: string; sha?: string };
      indexSha = typeof indexPayload.sha === "string" ? indexPayload.sha : "";
      if (typeof indexPayload.content === "string") {
        existingIndex = Buffer.from(indexPayload.content.replace(/\n/g, ""), "base64").toString("utf8");
      }
    } else if (indexResponse.status !== 404) {
      throw new Error(`GitHub não leu o índice de features (HTTP ${indexResponse.status}).`);
    }
    const filesWithIndex = features.length
      ? [...files, { path: indexPath, content: buildFeatureIndex(existingIndex, features), sha: indexSha }]
      : files;
    const pathsWithIndex = filesWithIndex.map((file) => file.path);
    for (const file of filesWithIndex) {
      const contentResponse = await fetch(
        `${api}/repos/${repo.owner}/${repo.repo}/contents/${file.path.split("/").map(encodeURIComponent).join("/")}`,
        {
          method: "PUT",
          headers,
          body: JSON.stringify({
            message: `brainstorm: ${input.conversation.title}`,
            content: Buffer.from(file.content, "utf8").toString("base64"),
            branch,
            ...("sha" in file && file.sha ? { sha: file.sha } : {}),
          }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!contentResponse.ok) {
        const detail = (await contentResponse.text()).slice(0, 300);
        throw new Error(`GitHub não gravou a especificação (HTTP ${contentResponse.status}): ${detail}`);
      }
    }

    const prResponse = await fetch(`${api}/repos/${repo.owner}/${repo.repo}/pulls`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: `[Fred] Especificação: ${input.conversation.title}`,
        head: branch,
        base: "main",
        draft: true,
        body: plain(`Especificação consolidada do brainstorm "${input.conversation.title}".
Este PR contém apenas a especificação, não código de produto.
Aprovação e merge são do PO ou do fluxo de review do Fred.

Arquivos: ${pathsWithIndex.join(", ")}`),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!prResponse.ok) {
      const detail = (await prResponse.text()).slice(0, 300);
      throw new Error(`GitHub não abriu o PR da especificação (HTTP ${prResponse.status}): ${detail}`);
    }
    const pr = (await prResponse.json()) as { html_url?: unknown };
    if (typeof pr.html_url !== "string") throw new Error("GitHub não devolveu a URL do PR.");
    return { url: pr.html_url, branch, path, paths: pathsWithIndex, spec };
  }
}
