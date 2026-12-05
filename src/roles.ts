export interface AgentRole {
  id: string;
  prefix: string;
  name: string;
  mission: string;
}

export const AGENT_ROLES: AgentRole[] = [
  {
    id: "pm",
    prefix: "PM",
    name: "Product Manager",
    mission:
      "Conduz prioridades, escopo, decisões de produto e a conversa com o PO; coordena os demais papéis.",
  },
  {
    id: "dba",
    prefix: "DBA",
    name: "Database Administrator",
    mission:
      "Modelagem, desempenho e segurança dos bancos; cuida da qualidade das migrações e das histórias de schema-change.",
  },
  {
    id: "ux",
    prefix: "UX",
    name: "UX Designer",
    mission:
      "Jornada, usabilidade, pesquisa e experiência geral do usuário.",
  },
  {
    id: "ui",
    prefix: "UI",
    name: "UI Designer",
    mission:
      "Elementos visuais, telas, tipografia e sistema de design.",
  },
  {
    id: "pd",
    prefix: "PD",
    name: "Product Designer",
    mission:
      "Design híbrido de produto: pesquisa e estratégia de UX somadas à interface de UI.",
  },
  {
    id: "secops",
    prefix: "SecOps",
    name: "Security Operations",
    mission:
      "Segurança de aplicação em todo o ciclo de desenvolvimento.",
  },
  {
    id: "sre",
    prefix: "SRE",
    name: "Site Reliability Engineer",
    mission:
      "Disponibilidade, confiabilidade, monitoração e desempenho em produção.",
  },
  {
    id: "de",
    prefix: "DE",
    name: "Data Engineer",
    mission:
      "Pipelines e infraestrutura para coletar e processar grandes volumes de dados.",
  },
  {
    id: "ds",
    prefix: "DS",
    name: "Data Scientist",
    mission:
      "Modelos estatísticos, aprendizado de máquina e análise preditiva.",
  },
  {
    id: "da",
    prefix: "DA",
    name: "Data Analyst",
    mission:
      "Métricas de uso e negócio, relatórios que apoiam decisões de PO e PM.",
  },
];

const ROLE_BY_ID = new Map(AGENT_ROLES.map((role) => [role.id, role]));

const ROLE_ALIASES: Array<[RegExp, string]> = [
  [/\b(product manager|gerente de produto|product owner|\bpm\b)/, "pm"],
  [/\b(dba|banco de dados|database|sql|migra[cç][aã]o|schema|modelagem de dados)\b/, "dba"],
  [/\b(ux|experi[eê]ncia do usu[aá]rio|jornada|usabilidade|pesquisa com usu[aá]rio)\b/, "ux"],
  [/\b(ui|interface visual|tela|tipografia|design system|sistema de design)\b/, "ui"],
  [/\b(product design|design de produto|\bpd\b)\b/, "pd"],
  [/\b(secops|seguran[cç]a|security|owasp|vulnerabilidade|amea[cç]a|credencial)\b/, "secops"],
  [/\b(sre|confiabilidade|disponibilidade|monitora[cç][aã]o|kubernetes|infraestrutura|deploy|produ[cç][aã]o)\b/, "sre"],
  [/\b(data engineer|engenharia de dados|pipeline|etl|airflow|spark|big data)\b/, "de"],
  [/\b(data scientist|ci[eê]ncia de dados|machine learning|modelo preditivo|estat[ií]stica|\bds\b)\b/, "ds"],
  [/\b(data analyst|analista de dados|m[eé]trica|dashboard|relat[oó]rio|analytics|\bda\b)\b/, "da"],
];

export function getAgentRole(id: string | undefined): AgentRole {
  return ROLE_BY_ID.get(id ?? "") ?? ROLE_BY_ID.get("pm")!;
}

export function detectAgentRole(text: string, fallback = "pm"): string {
  const lower = String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!lower.trim()) return fallback;
  for (const [pattern, id] of ROLE_ALIASES) {
    if (pattern.test(lower)) return id;
  }
  return getAgentRole(fallback).id;
}
