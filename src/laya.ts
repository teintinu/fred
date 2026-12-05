import type { AppConfig } from "./config";

export interface LayaWorkspace {
  id: number;
  name: string;
  rootUrl: string;
}

export class LayaService {
  private config: AppConfig;
  private lastFailure = 0;

  constructor(config: AppConfig) {
    this.config = config;
  }

  configure(config: AppConfig): void {
    this.config = config;
  }

  get enabled(): boolean {
    return Boolean(this.config.laya.url);
  }

  private get baseUrl(): string {
    return this.config.laya.url.replace(/\/+$/, "");
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    if (!this.enabled) return { ok: false, detail: "Laya sem URL configurada." };
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(2_000),
      });
      return { ok: response.ok, detail: `HTTP ${response.status}` };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }

  async chooseWorkspace(text: string, workspaces: LayaWorkspace[]): Promise<LayaWorkspace | null> {
    if (!this.enabled || workspaces.length < 2) return null;
    const criteria: Record<string, string> = {};
    const byLabel = new Map<string, LayaWorkspace>();
    for (const workspace of workspaces) {
      const label = byLabel.has(workspace.name) ? `${workspace.name} #${workspace.id}` : workspace.name;
      byLabel.set(label, workspace);
      criteria[label] = `${workspace.name} (${workspace.rootUrl})`;
    }
    const choice = await this.choice(
      `Pedido do PO: ${text}. Qual workspace deve ficar ativo?`,
      "Escolha o workspace que combina com o pedido do PO.",
      criteria,
    );
    return choice ? (byLabel.get(choice) ?? null) : null;
  }

  async classifyIntent(text: string): Promise<string | null> {
    if (!this.enabled) return null;
    const criteria: Record<string, string> = {
      diff: "ver diff, mudanças, arquivos alterados",
      kanban: "kanban, features, tarefas, fila, prioridade",
      chart: "gráfico, métrica, indicador, cobertura",
      prototype: "protótipo, prototipação, maquete, gerar tela",
      workspace: "workspace, repositório raiz, submódulo, trocar projeto",
      brainstorm: "anotar ideia, brainstorm, anotação, continuar depois",
      settings: "configuração, ajustes, chaves, tokens, provedores",
      install: "instalar aplicativo, PWA, tela inicial",
      help: "ajuda, o que você sabe fazer, comandos",
      mode_text: "mudar para modo texto, digitar",
      mode_voice: "mudar para modo voz, falar",
      chat: "conversa comum, pergunta sem ação visual clara",
    };
    return this.choice(text, "Qual é a intenção do pedido do PO?", criteria);
  }

  private async choice(
    state: string,
    instructions: string,
    criteria: Record<string, string>,
  ): Promise<string | null> {
    if (!this.enabled || Date.now() - this.lastFailure < 30_000) return null;
    try {
      const response = await fetch(`${this.baseUrl}/v1/systemone`, {
        method: "POST",
        headers: { ...this.headers(), "content-type": "application/json" },
        body: JSON.stringify({
          state,
          questions: {
            choice: {
              type: "choice",
              instructions,
              criteria,
            },
          },
        }),
        signal: AbortSignal.timeout(2_500),
      });
      if (!response.ok) {
        this.lastFailure = Date.now();
        return null;
      }
      const payload = (await response.json()) as {
        answers?: { choice?: { choice?: unknown; route?: unknown; abstain?: unknown } };
      };
      const answer = payload.answers?.choice;
      if (!answer || typeof answer.choice !== "string") return null;
      if (answer.abstain === true || answer.route === "review") return null;
      return Object.hasOwn(criteria, answer.choice) ? answer.choice : null;
    } catch {
      this.lastFailure = Date.now();
      return null;
    }
  }

  private headers(): Record<string, string> {
    return this.config.laya.apiKey
      ? { authorization: `Bearer ${this.config.laya.apiKey}`, accept: "application/json" }
      : { accept: "application/json" };
  }
}
