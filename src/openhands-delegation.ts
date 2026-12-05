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
  return /\b(refator|refactor|implement|corrig|conserte|ajuste|resolva|execute|crie|faca|faça|adicione|remova|divida|extraia|reorganiz|arrume)\b/.test(lower);
}
