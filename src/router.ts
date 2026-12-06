import type { Store, Feature } from "./store";
import type { ChatMessage, LlmProvider } from "./providers/types";
import { findMetric, listMetrics } from "./workspace";
import { planTopics } from "./topics";
import type { AttachmentContext } from "./attachments";
import { isCommandLike } from "./conversation-kind";
import type { ConversationContextMessage } from "./workspace-context";

export type CommandActionType =
  | "set_mode"
  | "open_canvas"
  | "close_canvas"
  | "reorder_feature"
  | "open_dialog"
  | "refresh_state"
  | "stop_audio"
  | "open_url";

export interface CommandAction {
  type: CommandActionType;
  value?: string;
  payload?: Record<string, unknown>;
}

export interface CommandResult {
  intent: string;
  reply: string;
  speech: string;
  actions: CommandAction[];
  source: "rules" | "llm" | "laya" | "openhands";
  delegated?: boolean;
  openhandsUrl?: string;
  delegationError?: string;
}

export interface MessageAnnotationContext {
  messageId: string;
  messageRole: string;
  messageContent: string;
  selectedText: string;
  comment: string;
}

export interface CommandDeps {
  store: Store;
  llm: LlmProvider | null;
  workspaceRoot: string;
  workspace?: { name: string; branch: string; rootUrl: string };
  attachments?: AttachmentContext;
  conversation?: { title: string; kind: string };
  history?: ConversationContextMessage[];
  workspaceContext?: string;
  annotations?: MessageAnnotationContext[];
}

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function result(
  intent: string,
  reply: string,
  actions: CommandAction[] = [],
  speech?: string,
): CommandResult {
  return { intent, reply, speech: speech ?? reply, actions, source: "rules" };
}

function findFeatureFuzzy(store: Store, query: string): Feature | null {
  const needle = normalize(query);
  if (!needle) return null;
  const features = store.listFeatures();
  const normalized = features.map((feature) => ({ feature, title: normalize(feature.title) }));
  return (
    normalized.find((entry) => entry.title === needle)?.feature ??
    normalized.find((entry) => entry.title.includes(needle))?.feature ??
    normalized.find((entry) => needle.includes(entry.title))?.feature ??
    null
  );
}

function featureList(store: Store): string {
  return store
    .listFeatures()
    .slice(0, 4)
    .map((feature) => feature.title)
    .join("; ");
}

function versionSummary(store: Store): string {
  const versions = store.listVersions().slice(0, 3);
  if (versions.length === 0) return "Nenhuma versão registrada ainda.";
  return versions
    .map((version) => `${version.tag} em ${version.env} (${version.status})`)
    .join("; ");
}

const HELP_LINES = [
  "mudar para modo voz ou modo texto",
  "mostre o diff ou o que mudou",
  "mostre um gráfico de cobertura de testes",
  "abra o kanban de features ou de tarefas",
  "coloque a feature nome no topo da fila",
  "abra os protótipos gerados",
  "promover versão v0.4.0-beta.1 para beta ou produção",
  "instalar o aplicativo",
  "criar workspace",
  "anotar no workspace nome: ideia",
  "abrir brainstorm",
  "trocar para o workspace nome ou alternar workspace",
  "replanejar uso de llms",
  "ajustes ou configurações",
];

function helpReply(): string {
  return `Posso fazer isto: ${HELP_LINES.join("; ")}.`;
}

export async function handleCommand(input: string, deps: CommandDeps): Promise<CommandResult> {
  const normalized = normalize(input);
  if (!normalized) {
    return result("empty", "Não ouvi nada. Pode repetir?", [
      { type: "open_canvas", value: "help" },
    ]);
  }

  if (/^(oi|ola|bom dia|boa tarde|boa noite|opa|e ai)\b/.test(normalized)) {
    return result("greeting", "Pronto. O que você quer ver ou decidir agora?", []);
  }

  if (
    /(mudar|trocar|alternar|voltar|ir)\s+(para\s+|pro\s+|pra\s+)?(o\s+)?modo\s+(de\s+)?(voz|texto)/.test(
      normalized,
    ) ||
    /^(modo\s+)?(voz|texto)$/.test(normalized) ||
    /quero\s+(o\s+)?modo\s+(voz|texto)/.test(normalized)
  ) {
    const mode = /\btexto\b/.test(normalized) ? "text" : "voice";
    return result(
      "mode.switch",
      mode === "text"
        ? "Modo texto. A interface completa do OpenHands fica no centro."
        : "Modo voz. O orbe volta ao centro e continua ouvindo.",
      [{ type: "set_mode", value: mode }],
    );
  }

  if (/\b(instalar|instalacao|instale|adicionar a tela inicial|baixar o app)\b/.test(normalized)) {
    return result(
      "pwa.install",
      "A instalação fica no configurador, seção Aplicativo. Abrindo lá.",
      [{ type: "open_canvas", value: "settings" }],
    );
  }

  if (/(promover|promova|promocao|publicar|publique)\b/.test(normalized) && /\b(beta|producao|prod)\b/.test(normalized)) {
    const tagMatch = input.match(/\b(v?\d+\.\d+\.\d+(?:-[0-9a-z.]+)?)/i);
    const env = /\b(beta)\b/.test(normalized) ? "beta" : "producao";
    if (!tagMatch) {
      return result("deploy.promote.missing-tag", "Qual tag devo promover? Por exemplo: v0.4.0-beta.1.", [
        { type: "open_dialog", value: "promote", payload: { env } },
      ]);
    }
    const tag = tagMatch[1].startsWith("v") ? tagMatch[1] : `v${tagMatch[1]}`;
    const record = deps.store.promoteVersion(tag, env);
    return result(
      "deploy.promote",
      `Promoção de ${tag} para ${env} registrada, aguardando sua aprovação explícita. O artefato é imutável e o deploy não acontece sozinho.`,
      [
        {
          type: "open_dialog",
          value: "promote",
          payload: { tag, env, status: record?.status ?? "aguardando aprovação do PO" },
        },
      ],
    );
  }

  if (/(status do deploy|versoes|o que esta em producao|onde esta a producao)/.test(normalized)) {
    const summary = versionSummary(deps.store);
    return result(
      "deploy.status",
      `Versões: ${summary}. Beta e produção só avançam com sua aprovação.`,
      [{ type: "open_canvas", value: "deploy" }],
    );
  }

  if (/\b(diff|diferencas|diferenca|o que mudou|mudancas|alteracoes|alteracao|compare)\b/.test(normalized)) {
    return result(
      "canvas.diff",
      "Abrindo o diff por repositório, lado a lado. Enquanto você olha, eu resumo cada mudança.",
      [{ type: "open_canvas", value: "diff" }],
    );
  }

  if (/\b(grafico|graficos|chart|indicador|indicadores)\b/.test(normalized)) {
    const query = normalized
      .replace(/.*?\bgraficos?\b\s*(de|do|da|dos|das)?\s*/, "")
      .replace(/[?.!]+$/, "")
      .trim();
    const metric = findMetric(query);
    if (!metric) {
      const available = listMetrics()
        .map((item) => item.label)
        .join("; ");
      return result(
        "canvas.chart.empty",
        available
          ? `Ainda não tenho esse indicador. Tenho: ${available}.`
          : "Nenhum indicador está conectado ao workspace ainda. O gráfico fica vazio até o coletor real entrar.",
        [{ type: "open_canvas", value: "chart" }],
      );
    }
    const last = metric.points.at(-1);
    return result(
      "canvas.chart",
      `Abrindo ${metric.label}. Último ponto: ${last?.value ?? 0}${metric.unit}. Vou destacar a tendência enquanto o gráfico aparece.`,
      [{ type: "open_canvas", value: "chart", payload: { metric: metric.id } }],
    );
  }

  if (/\b(prototipo|prototipos|vibe|maquete)\b/.test(normalized)) {
    return result(
      "canvas.prototype",
      "Abrindo protótipos. Não há modelo de exemplo: o palco mostra os protótipos gerados e permite criar um a partir dos anexos.",
      [{ type: "open_canvas", value: "prototype" }],
    );
  }

  if (/\b(kanban|quadro|board)\b/.test(normalized)) {
    const level = /\b(tarefa|tarefas|tecnico|tecnicas)\b/.test(normalized) ? "tasks" : "features";
    return result(
      "canvas.kanban",
      level === "tasks"
        ? "Abrindo o Kanban de tarefas técnicas, com papel, repositório e PR de cada cartão."
        : "Abrindo o Kanban de features, na ordem em que o Agente Gerente vai escalar os workers.",
      [{ type: "open_canvas", value: "kanban", payload: { level } }],
    );
  }

  if (
    /^(coloque|poe|ponha|bota|mova|move|priorize|prioriza|sobe|suba|leva|levar|traz|traga)\b/.test(
      normalized,
    ) &&
    /(topo|primeir|prioridade|fila)/.test(normalized)
  ) {
    let rest = normalized
      .replace(
        /^(coloque|poe|ponha|bota|mova|move|priorize|prioriza|sobe|suba|leva|levar|traz|traga)\s+/,
        "",
      )
      .replace(/^(a\s+|o\s+)?(feature|demanda|ideia|cartao)\s+/, "")
      .replace(/\s+(no|para o|para a|pro|pra)\s+(topo|primeiro).*$/, "")
      .replace(/\s+(no topo|primeiro|na frente).*$/, "")
      .trim();
    const feature = findFeatureFuzzy(deps.store, rest);
    if (!feature) {
      return result(
        "kanban.prioritize.missing",
        `Não achei essa feature. Tenho: ${featureList(deps.store)}. Abrindo o kanban para você escolher.`,
        [{ type: "open_canvas", value: "kanban", payload: { level: "features" } }],
      );
    }
    const moved = deps.store.moveFeatureToTop(feature.id);
    return result(
      "kanban.prioritize",
      `${feature.title} agora é a primeira da fila. O Agente Gerente foi instruído a reescalar os workers.`,
      [
        { type: "reorder_feature", payload: { id: feature.id, position: moved?.position ?? 1 } },
        { type: "refresh_state" },
      ],
    );
  }

  if (/(abrir openhands|openhands|modo texto|terminal|arvore de arquivos)/.test(normalized)) {
    return result(
      "runtime.openhands",
      "Abrindo o modo texto com a interface do OpenHands no centro.",
      [
        { type: "set_mode", value: "text" },
        { type: "open_canvas", value: "openhands" },
      ],
    );
  }

  if (/^(parar|pare|interromper|interrompa|silencio|silencio agora|chega)\b/.test(normalized)) {
    return result("voice.stop", "Interrompido. Segure o microfone para falar de novo.", [
      { type: "stop_audio" },
    ]);
  }

  if (/\b(anexo|anexos|briefing|documentos|arquivos)\b/.test(normalized) && isCommandLike(input)) {
    return result(
      "canvas.attachments",
      "Abrindo os anexos. Envie documentos, imagens ou vídeos e marque o que entra no próximo comando.",
      [{ type: "open_canvas", value: "attachments" }],
    );
  }

  if (/\b(fechar|fecha|voltar|retornar|sair do painel|fecha o painel)\b/.test(normalized)) {
    return result("canvas.close", "Fechando o palco visual. O orbe volta ao centro.", [
      { type: "close_canvas" },
    ]);
  }

  if (/\b(replanejar|programacao de llms|uso de llms|faixa de horario|horario dos llms)\b/.test(normalized)) {
    return result(
      "canvas.llm-schedule",
      "Abrindo o assistente de LLMs por horário. Ele compara a tabela de referência, sugere faixas e não envia tokens ao LLM.",
      [{ type: "open_canvas", value: "llm-schedule" }],
    );
  }

  if (/\b(brainstorm|anotacoes|anotacao)\b/.test(normalized)) {
    return result(
      "canvas.brainstorm",
      "Abrindo brainstorm e anotações. Sessões ativas ficam salvas para continuar depois.",
      [{ type: "open_canvas", value: "brainstorm" }],
    );
  }

  if (/\b(workspace|workspaces|repositorio raiz|submodulo|submodulos)\b/.test(normalized)) {
    return result(
      "canvas.workspaces",
      "Abrindo workspaces. Informe o link Git do projeto raiz e adicione submódulos dentro dele.",
      [{ type: "open_canvas", value: "workspaces" }],
    );
  }

  if (/\b(ajustes|configurador|configuracao|configuracoes|preferencias|provedores|integracoes)\b/.test(normalized)) {
    return result(
      "canvas.settings",
      "Abrindo o configurador. Aqui você troca provedores, modelos, chaves e integrações sem mexer no código.",
      [{ type: "open_canvas", value: "settings" }],
    );
  }

  if (/\b(ajuda|help|comandos|o que voce faz|como funciona)\b/.test(normalized)) {
    return result("help", helpReply(), [{ type: "open_canvas", value: "help" }]);
  }

  const topics = planTopics(input);
  if (topics) {
    return result(
      "topics.plan",
      `Esse pedido tem ${topics.length} tópicos. Vou tratar um por vez para não perder informação e atualizar a documentação a cada decisão. Abrindo o plano.`,
      [
        {
          type: "open_canvas",
          value: "topics",
          payload: { topics },
        },
      ],
    );
  }

  if (deps.llm) {
    try {
      const attachmentText = deps.attachments?.text
        ? `\n\nContexto dos anexos:\n${deps.attachments.text}`
        : "";
      const videoText = deps.attachments?.videos.length
        ? `\n\nVídeos anexados (não analisados em detalhe): ${deps.attachments.videos
            .map((video) => `${video.name} (${video.mime})`)
            .join(", ")}.`
        : "";
      const history: ChatMessage[] = (deps.history ?? [])
        .slice(-14)
        .map((message) => ({
          role: message.role === "user" ? "user" : "assistant",
          content: message.content.slice(0, 1_800),
        }));
      const reply = await deps.llm.complete({
        system:
          `Você é o PM sênior do Fred, copiloto de um PO de software. Responda em português do Brasil, com análise e decisão, sem inventar ações executadas.

${deps.annotations?.length ? `COMENTÁRIOS DO PO SOBRE TRECHOS DESTA CONVERSA (use o histórico e a mensagem original para interpretar; responda ao comentário):
${deps.annotations.map((item) => `- Mensagem ${item.messageId} (${item.messageRole}): "${item.messageContent.slice(0, 1200)}"
  Trecho: "${item.selectedText}"
  Comentário: "${item.comment}"`).join("\n")}` : ""}

${deps.workspaceContext ? `CONTEXTO DO WORKSPACE E DOCUMENTAÇÃO JÁ LIDOS PELO FRED:
${deps.workspaceContext}` : `Workspace ativo: ${deps.workspace ? `${deps.workspace.name} (${deps.workspace.branch || "branch padrão"})` : "nenhum"}.`}

REGRAS:
- Use o contexto acima. Nunca peça checkout, anexos, arquivos, documentação ou skills que já estejam no contexto.
- Não pergunte qual arquivo, módulo ou tópico priorizar quando o PO pediu "tudo", "todo o Fred" ou mandou ler todos.
- Se o pedido for um refactor amplo, organize o trabalho por áreas nomeadas (sem números), tome as decisões que a documentação já permite, aponte riscos e comece pela área de maior impacto.
- Entreviste o PO apenas com pergunta de alto valor e no máximo uma pergunta por resposta; se não houver pergunta necessária, avance com um plano e uma decisão.
- Depois de decidir o método, não pergunte "por onde começar": escolha o primeiro passo, diga o que fará e só peça aprovação quando houver risco real.
- Não ofereça alternativas que você mesmo pode decidir; escolha uma e justifique.
- Termine com a próxima ação concreta, não com uma pergunta, salvo quando a resposta for indispensável e não estiver na documentação.
- Não fale em "tópico 1", "tópico 2" nem numere assuntos; use nomes.
- Se o PO já explicou o objetivo, não peça que ele repita o escopo.
- Comece dizendo em uma frase que está no workspace ativo e qual é a branch, e que já leu a documentação e as skills.
- Responda em até 2.400 caracteres, direto, sem Markdown e sem listar comandos de canvas por padrão.
- Considere o histórico recente e não repita perguntas já respondidas.
- Nunca prometa deploy sem aprovação explícita do PO.`,
        messages: [
          ...history,
          {
            role: "user",
            content: `${input}${attachmentText}${videoText}`,
          },
        ],
        images: deps.attachments?.images,
      });
      return {
        intent: deps.workspaceContext ? "planning.workspace" : "llm.fallback",
        reply,
        speech: reply,
        actions: [],
        source: "llm",
      };
    } catch (error) {
      return result(
        "llm.error",
        `Não consegui falar com o provedor de linguagem (${(error as Error).message}). ${helpReply()}`,
        [{ type: "open_canvas", value: "help" }],
      );
    }
  }

  return result(
    "fallback",
    `Não encontrei um comando exato. ${helpReply()}`,
    [{ type: "open_canvas", value: "help" }],
  );
}
