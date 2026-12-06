import { describe, expect, test } from "bun:test";
import { shouldDelegateToOpenHands } from "../src/openhands-delegation";

describe("delegação ao OpenHands", () => {
  test("não abre branch em brainstorm de refactor", () => {
    expect(
      shouldDelegateToOpenHands({
        text: "quero fazer um refactor de todo o fred usando o próprio fred",
        kind: "brainstorm",
        outcomeIntent: "planning.workspace",
        linked: false,
      }),
    ).toBe(false);
  });

  test("delega quando o PO manda executar", () => {
    expect(
      shouldDelegateToOpenHands({
        text: "execute o refactor da área de servidor",
        kind: "brainstorm",
        outcomeIntent: "planning.workspace",
        linked: false,
      }),
    ).toBe(true);
  });

  test("não delega conversa comum", () => {
    expect(
      shouldDelegateToOpenHands({
        text: "quero conversar sobre o onboarding do produto",
        kind: "brainstorm",
        outcomeIntent: "planning.workspace",
        linked: false,
      }),
    ).toBe(false);
  });

  test("não delega comando de canvas", () => {
    expect(
      shouldDelegateToOpenHands({
        text: "mostre o diff",
        kind: "task",
        outcomeIntent: "canvas.diff",
        linked: false,
      }),
    ).toBe(false);
  });
});
