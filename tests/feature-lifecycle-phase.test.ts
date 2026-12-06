import { describe, expect, test } from "bun:test";
import { canTransitionFeaturePhase, FEATURE_PHASES, featurePhaseIndex } from "../src/feature-lifecycle";

describe("transições de fase da feature", () => {
  test("avança apenas uma fase por vez", () => {
    expect(canTransitionFeaturePhase("brainstorm", "prototipacao")).toBe(true);
    expect(canTransitionFeaturePhase("prototipacao", "arquitetura")).toBe(true);
    expect(canTransitionFeaturePhase("arquitetura", "planejamento")).toBe(true);
    expect(canTransitionFeaturePhase("planejamento", "implementacao")).toBe(true);
    expect(canTransitionFeaturePhase("implementacao", "deploy")).toBe(true);
    expect(canTransitionFeaturePhase("deploy", "concluida")).toBe(true);
  });

  test("recusa pular fase para frente", () => {
    expect(canTransitionFeaturePhase("brainstorm", "arquitetura")).toBe(false);
    expect(canTransitionFeaturePhase("arquitetura", "implementacao")).toBe(false);
    expect(canTransitionFeaturePhase("implementacao", "concluida")).toBe(false);
  });

  test("permite retorno para qualquer fase anterior", () => {
    expect(canTransitionFeaturePhase("deploy", "prototipacao")).toBe(true);
    expect(canTransitionFeaturePhase("implementacao", "brainstorm")).toBe(true);
    expect(canTransitionFeaturePhase("concluida", "arquitetura")).toBe(true);
  });

  test("mantém a mesma fase e a ordem oficial", () => {
    expect(canTransitionFeaturePhase("arquitetura", "arquitetura")).toBe(true);
    expect(featurePhaseIndex("brainstorm")).toBe(0);
    expect(featurePhaseIndex("concluida")).toBe(FEATURE_PHASES.length - 1);
  });
});
