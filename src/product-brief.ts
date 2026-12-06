import type { ChatMessage, LlmProvider } from "./providers/types";

export interface BriefSection {
  id: string;
  label: string;
  hint: string;
}

export const BRIEF_SECTIONS: BriefSection[] = [
  { id: "productName", label: "Nome do produto", hint: "Nome, marca ou codinome." },
  { id: "summary", label: "Resumo", hint: "O que é o produto em poucas linhas." },
  { id: "vision", label: "Visão", hint: "O futuro que o produto quer criar." },
  { id: "objectives", label: "Objetivos", hint: "Resultados de negócio e de usuário." },
  { id: "roles", label: "Perfis e papéis", hint: "Quem usa, quem opera e quem decide." },
  { id: "problems", label: "Problemas", hint: "Dores e oportunidades observadas." },
  { id: "solutions", label: "Soluções possíveis", hint: "Alternativas, hipóteses e caminhos." },
  { id: "rules", label: "Regras de negócio", hint: "Regras, permissões e restrições." },
  { id: "technicalNotes", label: "Leitura técnica", hint: "Arquitetura, dados, integrações e riscos técnicos." },
  { id: "constraints", label: "Restrições", hint: "Técnicas, legais, de custo e de prazo." },
  { id: "metrics", label: "Métricas de sucesso", hint: "Como saber se está funcionando." },
  { id: "risks", label: "Riscos", hint: "O que pode dar errado." },
  { id: "research", label: "Pesquisas e estudos", hint: "O que precisa ser investigado nas próximas fases." },
  { id: "openQuestions", label: "Pontos em aberto", hint: "Dúvidas que ainda não têm resposta." },
  { id: "decisions", label: "Decisões", hint: "Escolhas já feitas pelo PO." },
  { id: "glossary", label: "Glossário", hint: "Termos próprios do produto." },
  { id: "nextSteps", label: "Próximos passos", hint: "O que fazer depois do brainstorm." },
];

export type BriefSections = Record<string, string>;

export function emptyBrief(): BriefSections {
  return Object.fromEntries(BRIEF_SECTIONS.map((section) => [section.id, ""]));
}

export function normalizeBrief(input: unknown): BriefSections {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const result = emptyBrief();
  for (const section of BRIEF_SECTIONS) {
    const value = source[section.id];
    if (typeof value === "string") result[section.id] = value.replace(/\r/g, "").trim().slice(0, 12_000);
  }
  return result;
}

export function mergeBrief(auto: BriefSections, manual: BriefSections): BriefSections {
  const result = normalizeBrief(auto);
  for (const section of BRIEF_SECTIONS) {
    if (manual[section.id]?.trim()) result[section.id] = manual[section.id]!.trim();
  }
  return result;
}

export function briefHasContent(brief: BriefSections): boolean {
  return Object.values(brief).some((value) => value.trim().length > 0);
}

export function renderBriefText(brief: BriefSections, features: Array<{ title: string; summary: string; details: string }>): string {
  const lines: string[] = ["DOCUMENTO DE PRODUTO", `ATUALIZADO EM: ${new Date().toISOString()}`, ""];
  for (const section of BRIEF_SECTIONS) {
    const value = brief[section.id]?.trim();
    if (!value) continue;
    lines.push(`${section.label.toUpperCase()}`, value, "");
  }
  if (features.length) {
    lines.push("FEATURES MAPEADAS");
    for (const feature of features) {
      lines.push(`- ${feature.title}`);
      if (feature.summary) lines.push(`  ${feature.summary}`);
      if (feature.details) lines.push(`  ${feature.details}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

export function fallbackBrief(input: {
  title: string;
  reply: string;
  features: Array<{ title: string; summary: string }>;
  previous?: BriefSections;
}): BriefSections {
  const previous = input.previous ?? emptyBrief();
  const result = normalizeBrief(previous);
  if (!result.productName) result.productName = input.title.replace(/^#+\s*/, "").split(/[·|]/)[0]?.trim() ?? "";
  if (!result.summary) result.summary = input.reply.replace(/\s+/g, " ").slice(0, 1_200);
  if (!result.objectives && input.features.length) {
    result.objectives = input.features.map((feature) => feature.title).join("; ");
  }
  if (!result.openQuestions) {
    result.openQuestions = "O brainstorm segue aberto; as dúvidas serão registradas aqui.";
  }
  return result;
}

export async function generateProductBrief(input: {
  llm: LlmProvider | null;
  title: string;
  history: ChatMessage[];
  text: string;
  reply: string;
  features: Array<{ title: string; summary: string }>;
  previous: BriefSections;
}): Promise<BriefSections> {
  if (!input.llm) {
    return fallbackBrief({
      title: input.title,
      reply: input.reply,
      features: input.features,
      previous: input.previous,
    });
  }
  const schema = BRIEF_SECTIONS.map((section) => `"${section.id}": "${section.hint}"`).join(", ");
  try {
    const raw = await input.llm.complete({
      system: `Você é o PM do Fred e um conselho técnico ao lado do PO.
Atualize o DOCUMENTO DE PRODUTO deste brainstorm. Ele alimenta prototipação, arquitetura, planejamento e implementação.
Responda somente JSON, sem Markdown, neste formato:
{${schema}}
Regras:
- Preserve o que já estiver correto no documento anterior.
- Acrescente informação nova da conversa: nome, visão, objetivos, resumo, perfis, papéis, regras, problemas, soluções possíveis, restrições, métricas, riscos, pesquisas, dúvidas, decisões, glossário e próximos passos.
- Registre hipóteses e alternativas; não declare nada consolidado sem decisão explícita do PO.
- Onde faltar informação, mantenha vazio ou descreva a dúvida em openQuestions.
- Não invente fatos que não estejam na conversa.
- Não escreva código, Markdown ou listas de comandos.`,
      messages: [
        ...input.history.slice(-20),
        {
          role: "user",
          content: `Documento anterior:\n${JSON.stringify(input.previous).slice(0, 20_000)}\n\nMensagem atual do PO:\n${input.text.slice(0, 8_000)}\n\nResposta do PM:\n${input.reply.slice(0, 8_000)}\n\nFeatures já mapeadas:\n${input.features.map((feature) => `- ${feature.title}: ${feature.summary}`).join("\n")}`,
        },
      ],
    });
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) {
      return fallbackBrief({ title: input.title, reply: input.reply, features: input.features, previous: input.previous });
    }
    const parsed = normalizeBrief(JSON.parse(raw.slice(start, end + 1)));
    const merged = normalizeBrief(input.previous);
    for (const section of BRIEF_SECTIONS) {
      if (parsed[section.id]?.trim()) merged[section.id] = parsed[section.id]!;
    }
    return merged;
  } catch {
    return fallbackBrief({ title: input.title, reply: input.reply, features: input.features, previous: input.previous });
  }
}
