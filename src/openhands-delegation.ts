export function shouldDelegateToOpenHands(input: {
  text: string;
  kind?: string;
  outcomeIntent?: string;
  linked: boolean;
}): boolean {
  const lower = String(input.text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const eligibleIntent = ["planning.workspace", "llm.fallback"].includes(input.outcomeIntent ?? "");
  if (!eligibleIntent) return false;
  const explicitExecution =
    /^(implemente|implementar|execute|executar|refatore|refatorar|corrija|corrigir|ajuste|ajustar|resolva|resolver|aplique|aplicar|comece|comecar|inicie|iniciar|faca|faça|fazer|mãos à obra|maos a obra|pode (fazer|implementar|executar|refatorar|corrigir|seguir))/i.test(
      lower.trim(),
    ) || /^(continue|continuar|prossiga|siga|vá em frente|va em frente)\b/i.test(lower.trim());
  if (!explicitExecution) return false;
  if (input.linked) return true;
  if (input.kind === "task") return true;
  return /\b(refator|refactor|implement|corrig|conserte|ajuste|resolva|execute|crie|faca|faça|adicione|remova|divida|extraia|reorganiz|arrume|analis|diagnostic|audit)/.test(lower);
}


const FRED_ONLY_INTENTS = /^(canvas|workspace|pending|review|laya\.canvas|help|greeting|openhands\.delegated)/;
const FRED_ONLY_USER = /^(abra|abrir|mostre|mostrar|qual workspace|usar workspace|ativar workspace|escolher workspace|trocar workspace|resolver pendencias|pendencias|configurar|instalar|ajustes|abra o kanban|kanban|diff|grafico|prototipo|prototipos)\b/;

/** Messages that belong to the project conversation, not to Fred-only UI. */
export function shouldMirrorToOpenHands(message: {
  role: string;
  content: string;
  intent?: string;
}): boolean {
  if (!["user", "assistant", "decision"].includes(message.role)) return false;
  if (message.intent && FRED_ONLY_INTENTS.test(message.intent)) return false;
  const normalized = String(message.content ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (message.role === "user" && FRED_ONLY_USER.test(normalized)) return false;
  return true;
}
