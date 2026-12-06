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
    for (const item of payload.features.slice(0, 20)) {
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
      system: `Você organiza um brainstorm de produto em features.
Responda somente com JSON, sem Markdown:
{"features":[{"title":"nome curto","summary":"valor em uma frase","details":"entendimento completo: problema, usuários, fluxo, regras, riscos e pontos em aberto"}]}
Regras:
- Só separe uma feature quando houver valor de negócio claro.
- Não crie feature para saudação, comando, dúvida isolada ou ideia vaga.
- Não repita features existentes.
- Liste todas as features claras, sem limite artificial. Se houver uma lista numerada na conversa, cubra cada item que for feature.
- Não transforme tarefa, comando, risco ou dúvida em feature.
- Se não houver feature clara, responda {"features":[]}.
Features existentes: ${input.existingTitles.length ? input.existingTitles.join("; ") : "nenhuma"}.`,
      messages: [
        ...input.history.slice(-16),
        {
          role: "user",
          content: `Mensagem atual do PO:\n${input.text}\n\nResposta do PM:\n${input.reply}\n\nSepare as features claras deste brainstorm.`,
        },
      ],
    });
    return parseFeatureCandidates(response);
  } catch {
    return [];
  }
}
