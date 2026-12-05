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
  if (input.linked && /\b(continue|continuar|prossiga|siga|execute|faca|faça|implemente|corrija|ajuste|refatore)\b/.test(lower)) {
    return true;
  }
  if (input.kind === "task" && /\b(implement|corrig|ajust|refator|refactor|conserte|crie|faca|faça|execute|resolva|adicione|remova|divida|extraia|teste|revise|mude|altera|reorganiz)\b/.test(lower)) {
    return true;
  }
  return /\b(refator|refactor|implement|corrig|conserte|ajuste|resolva|execute|crie|faca|faça|adicione|remova|divida|extraia|reorganiz|arrume|analis|diagnostic|audit)\b/.test(lower);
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
