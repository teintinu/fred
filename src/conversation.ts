export interface Consolidation {
  original: string;
  final: string;
  changed: boolean;
  marker: string;
}

const MARKERS = [
  "ou melhor",
  "melhor ainda",
  "na verdade",
  "corrigindo",
  "em vez disso",
  "quero dizer",
  "não, quero",
  "nao, quero",
];

export function consolidateUtterance(text: string): Consolidation {
  const original = text.trim();
  const lower = original.toLowerCase();
  let best: { index: number; marker: string } | null = null;
  for (const marker of MARKERS) {
    const index = lower.lastIndexOf(marker.toLowerCase());
    if (index > (best?.index ?? -1)) best = { index, marker };
  }
  if (!best) return { original, final: original, changed: false, marker: "" };
  const offset = best.index + best.marker.length;
  let final = original.slice(offset).replace(/^[\s,;:.-]+/, "").trim();
  final = final.replace(/[.!?]+$/, "").trim();
  if (final.length < 3) return { original, final: original, changed: false, marker: "" };
  return {
    original,
    final,
    changed: final.toLowerCase() !== original.toLowerCase(),
    marker: best.marker,
  };
}
