import type { Store } from "./store";
import { OpenHandsError, OpenHandsService } from "./openhands";

interface BridgeEvents {
  broadcast: (areas: string[], payload?: Record<string, unknown>) => void;
  addEvent: (kind: string, title: string, detail: string) => void;
}

const POLL_MS = 3_000;
const MAX_WAIT_MS = 15 * 60_000;

/**
 * Bridges one Fred conversation to one OpenHands conversation. Fred decides and
 * sends the brief; this class polls OpenHands and writes the result back into
 * the Fred conversation.
 */
export class OpenHandsBridge {
  private timers = new Map<number, ReturnType<typeof setInterval>>();
  private polling = new Set<number>();
  private startedAt = new Map<number, number>();
  private delivered = new Map<string, string>();
  private linking = new Set<number>();

  constructor(
    private readonly store: Store,
    private readonly openhands: OpenHandsService,
    private readonly events: BridgeEvents,
  ) {}

  async link(
    conversationId: number,
    brief: string,
    workingDir?: string,
  ): Promise<{ id: string; url: string; reused: boolean } | null> {
    const conversation = this.store.getConversation(conversationId);
    if (!conversation) return null;
    if (conversation.openhandsConversationId) {
      return {
        id: conversation.openhandsConversationId,
        url: conversation.openhandsUrl,
        reused: true,
      };
    }
    if (this.linking.has(conversationId)) return null;
    this.linking.add(conversationId);
    try {
      const created = await this.openhands.createConversation(brief, undefined, workingDir, false);
      this.store.updateConversation(conversationId, {
        openhandsConversationId: created.id,
        openhandsUrl: created.url,
        openhandsUpdatedAt: new Date().toISOString(),
      });
      this.events.addEvent(
        "openhands",
        "Conversa vinculada ao OpenHands",
        `${conversation.title}: ${created.url}`,
      );
      this.events.broadcast(["conversations", "conversation"], { conversationId });
      return { ...created, reused: false };
    } finally {
      this.linking.delete(conversationId);
    }
  }

  async delegate(
    conversationId: number,
    prompt: string,
    workingDir?: string,
  ): Promise<{ id: string; url: string; reused: boolean }> {
    const conversation = this.store.getConversation(conversationId);
    if (!conversation) throw new OpenHandsError("Conversa não encontrada.", "NOT_FOUND", 404);

    if (conversation.openhandsConversationId) {
      try {
        await this.openhands.sendMessage(conversation.openhandsConversationId, prompt);
      } catch (error) {
        if (error instanceof OpenHandsError && error.code === "BUSY") {
          throw new OpenHandsError(
            "O OpenHands ainda está executando a tarefa anterior. Aguarde o resultado antes de enviar outra.",
            "BUSY",
            409,
          );
        }
        throw error;
      }
      this.store.updateConversation(conversationId, {
        status: "working",
        openhandsUpdatedAt: new Date().toISOString(),
      });
      this.events.broadcast(["conversations", "conversation"], { conversationId });
      this.startPolling(conversationId, conversation.openhandsConversationId);
      return {
        id: conversation.openhandsConversationId,
        url: conversation.openhandsUrl,
        reused: true,
      };
    }

    const created = await this.openhands.createConversation(prompt, undefined, workingDir);
    this.store.updateConversation(conversationId, {
      status: "working",
      openhandsConversationId: created.id,
      openhandsUrl: created.url,
      openhandsUpdatedAt: new Date().toISOString(),
    });
    this.events.addEvent(
      "openhands",
      "Conversa enviada ao OpenHands",
      `${conversation.title}: ${created.url}`,
    );
    this.events.broadcast(["conversations", "conversation"], { conversationId });
    this.startPolling(conversationId, created.id);
    return { ...created, reused: false };
  }

  private stopPolling(conversationId: number): void {
    const timer = this.timers.get(conversationId);
    if (timer) clearInterval(timer);
    this.timers.delete(conversationId);
    this.polling.delete(conversationId);
    this.startedAt.delete(conversationId);
  }

  private startPolling(conversationId: number, openhandsId: string): void {
    this.stopPolling(conversationId);
    this.startedAt.set(conversationId, Date.now());
    const timer = setInterval(() => {
      void this.poll(conversationId, openhandsId);
    }, POLL_MS);
    this.timers.set(conversationId, timer);
    void this.poll(conversationId, openhandsId);
  }

  private async poll(conversationId: number, openhandsId: string): Promise<void> {
    if (this.polling.has(conversationId)) return;
    this.polling.add(conversationId);
    try {
      const started = this.startedAt.get(conversationId) ?? Date.now();
      if (Date.now() - started > MAX_WAIT_MS) {
        this.deliver(
          conversationId,
          "OpenHands ainda está executando depois de 15 minutos. A conversa continua disponível no painel do OpenHands.",
          "openhands.timeout",
        );
        return;
      }
      const info = await this.openhands.getConversation(openhandsId);
      if (!info) return;
      if (!["finished", "error", "stuck"].includes(info.execution_status)) return;

      let response = "";
      if (info.execution_status === "finished") {
        response = await this.openhands.finalResponse(openhandsId);
      }
      const text =
        response ||
        (info.execution_status === "finished"
          ? "OpenHands terminou sem uma resposta textual. Abra a conversa no OpenHands para ver os detalhes."
          : `OpenHands terminou com status ${info.execution_status}. Abra a conversa no OpenHands para ver os detalhes.`);
      this.deliver(conversationId, text, "openhands.result");
    } catch {
      // mantém o polling; falhas transitórias são normais
    } finally {
      this.polling.delete(conversationId);
    }
  }

  private deliver(conversationId: number, content: string, intent: string): void {
    const conversation = this.store.getConversation(conversationId);
    if (!conversation) {
      this.stopPolling(conversationId);
      return;
    }
    const key = `${conversation.openhandsConversationId}:${content}`;
    if (this.delivered.has(conversation.openhandsConversationId)) {
      const previous = this.delivered.get(conversation.openhandsConversationId);
      if (previous === content) {
        this.stopPolling(conversationId);
        return;
      }
    }
    this.delivered.set(conversation.openhandsConversationId, content);
    this.store.addConversationMessage({
      conversationId,
      role: "assistant",
      agentRole: "pm",
      content: content.slice(0, 8_000),
      mode: "text",
      intent,
    });
    this.store.updateConversation(conversationId, {
      status: "idle",
      openhandsUpdatedAt: new Date().toISOString(),
    });
    this.events.addEvent("openhands", "Resultado do OpenHands", content.slice(0, 240));
    this.events.broadcast(["conversations", "conversation"], { conversationId });
    this.stopPolling(conversationId);
  }

  stopAll(): void {
    for (const id of [...this.timers.keys()]) this.stopPolling(id);
  }
}
