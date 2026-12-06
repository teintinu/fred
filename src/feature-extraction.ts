import type { ChatMessage, LlmProvider } from "./providers/types";

export interface FeatureCandidate {
  title: string;
  summary: string;
  details: string;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parseFeatureCandidates(raw: string): FeatureCandidate[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  try {
    const payload = JSON.parse(raw.slice(start, end + 1)) as { features?: unknown };
    if (!Array.isArray(payload.features)) return [];
    const seen = new Set<string>();
    const result: FeatureCandidate[] = [];
    for (const item of payload.features.slice(0, 40)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const title = text(row.title, 160);
      const summary = text(row.summary, 500);
      if (!title || !summary) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ title, summary, details: text(row.details, 4_000) });
    }
    return result;
  } catch {
    return [];
  }
}

export async function extractFeatureCandidates(input: {
  llm: LlmProvider | null;
  text: string;
  reply: string;
  history: ChatMessage[];
  existingTitles: string[];
}): Promise<FeatureCandidate[]> {
  if (!input.llm) return [];
  try {
    const response = await input.llm.complete({
      system: `Você mapeia possibilidades de produto em um brainstorm exploratório.
Responda somente com JSON, sem Markdown:
{"features":[{"title":"nome curto","summary":"hipótese ou valor em uma frase","details":"entendimento: problema, usuários, fluxo, regras, riscos e pontos em aberto"}]}
Regras:
- Liste todas as features, capacidades, hipóteses e ideias de produto mencionadas, mesmo que ainda vagas.
- Não exija valor de negócio claro nem decisão fechada; este é o momento de explorar.
- Não descarte uma possibilidade por falta de prioridade ou de escopo.
- Não crie item para saudação, comando, risco isolado ou dúvida sem capacidade de produto.
- Não repita features existentes.
- Liste todos os itens claros da conversa, sem limite artificial; se houver lista numerada, cubra cada item que for capacidade de produto.
- Se não houver nenhuma possibilidade de produto, responda {"features":[]}.
Features existentes: ${input.existingTitles.length ? input.existingTitles.join("; ") : "nenhuma"}.`,
      messages: [
        ...input.history.slice(-16),
        {
          role: "user",
          content: `Mensagem atual do PO:\n${input.text}\n\nResposta do PM:\n${input.reply}\n\nMapeie todas as features, capacidades e hipóteses deste brainstorm, inclusive as que ainda são possibilidades.`,
        },
      ],
    });
    return parseFeatureCandidates(response);
  } catch {
    return [];
  }
}

const GENERIC_HEADINGS = new Set([
  "introducao",
  "introdução",
  "objetivo",
  "objetivos",
  "escopo",
  "fora de escopo",
  "visao",
  "visão",
  "documento de visao",
  "documento de visão",
  "especificacoes de negocio",
  "especificações de negócio",
  "problema",
  "solucao",
  "solução",
  "publico",
  "público",
  "perfis",
  "personas",
  "metricas",
  "métricas",
  "riscos",
  "roadmap",
  "conclusao",
  "conclusão",
  "sumario",
  "sumário",
  "historico",
  "histórico",
  "anexos",
  "glossario",
  "glossário",
  "arquitetura",
  "api",
  "modelo de dados",
  "tabelas",
  "requisitos",
  "consideracoes",
  "considerações",
  "proximos passos",
  "próximos passos",
]);

function cleanCandidateTitle(value: string): string {
  return value
    .replace(/^#{1,6}\s*/, "")
    .replace(/^\d+[.)]\s*/, "")
    .replace(/^[-*+]\s*/, "")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?]+$/, "")
    .trim()
    .slice(0, 160);
}

function looksGeneric(title: string): boolean {
  return GENERIC_HEADINGS.has(title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

export function extractFeatureCandidatesFromStructure(text: string): FeatureCandidate[] {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n");
  const headings: Array<{ title: string; start: number }> = [];
  const numbered: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (!line) continue;
    const heading = line.match(/^#{2,4}\s+(.+)$/);
    if (heading?.[1]) {
      const title = cleanCandidateTitle(heading[1]);
      if (title && !looksGeneric(title)) headings.push({ title, start: index });
      continue;
    }
    if (/^\d+[.)]\s+\S/.test(line)) {
      const title = cleanCandidateTitle(line);
      if (title && !looksGeneric(title) && title.length >= 4) numbered.push(title);
    }
  }
  const candidates: FeatureCandidate[] = [];
  if (headings.length >= 2) {
    for (let index = 0; index < headings.length; index += 1) {
      const current = headings[index]!;
      const next = headings[index + 1]?.start ?? lines.length;
      const body = lines
        .slice(current.start + 1, next)
        .join("\n")
        .trim()
        .slice(0, 4_000);
      const summary = body.split(/\n\s*\n/)[0]?.replace(/[`*_~]/g, "").replace(/\s+/g, " ").trim().slice(0, 500) ?? "";
      candidates.push({ title: current.title, summary, details: body });
    }
  } else {
    for (const title of numbered.slice(0, 40)) candidates.push({ title, summary: "", details: "" });
  }
  return candidates;
}

export function mergeFeatureCandidates(
  primary: FeatureCandidate[],
  fallback: FeatureCandidate[],
): FeatureCandidate[] {
  const seen = new Set<string>();
  const merged: FeatureCandidate[] = [];
  for (const candidate of [...primary, ...fallback]) {
    const key = candidate.title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(candidate);
    if (merged.length >= 40) break;
  }
  return merged;
}
