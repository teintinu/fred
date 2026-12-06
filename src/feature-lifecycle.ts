import type { FeaturePhase } from "./store";

export const FEATURE_PHASES: FeaturePhase[] = [
  "brainstorm",
  "prototipacao",
  "arquitetura",
  "planejamento",
  "implementacao",
  "deploy",
  "concluida",
];

export function featurePhaseIndex(phase: FeaturePhase): number {
  return FEATURE_PHASES.indexOf(phase);
}

export function canTransitionFeaturePhase(from: FeaturePhase, to: FeaturePhase): boolean {
  if (from === to) return true;
  const fromIndex = featurePhaseIndex(from);
  const toIndex = featurePhaseIndex(to);
  if (fromIndex < 0 || toIndex < 0) return false;
  return toIndex < fromIndex || toIndex === fromIndex + 1;
}
