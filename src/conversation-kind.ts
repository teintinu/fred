export type ConversationKind = "brainstorm" | "task";

/**
 * A new conversation is a brainstorm unless the first message starts with an
 * operational command. The first message alone decides the kind.
 */
export function detectConversationKind(text: string): ConversationKind {
  const lower = String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!lower) return "brainstorm";
  if (/^(brainstorm|vamos pensar| ideia|ideias)\b/.test(lower)) return "brainstorm";
  if (
    /^(mostre|mostrar|abrir|abra|fechar|feche|instalar|configurar|ajustes|configuracao|usar workspace|ativar workspace|escolher workspace|trocar workspace|qual workspace|mande|envie|delegue|passe|implemente|resolver pendencias|revisar|revise|fazer merge|merge|publicar|deploy|criar tarefa|crie tarefa|adicionar tarefa|priorizar|status|pare|parar|abra o kanban|kanban|diff|grafico|prototipo|prototipos)\b/.test(lower)
  ) {
    return "task";
  }
  return "brainstorm";
}
