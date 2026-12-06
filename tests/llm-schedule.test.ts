import { describe, expect, test } from "bun:test";
import { localMinutes, parseSchedule, resolveSchedule, suggestSchedule } from "../src/llm-schedule";

const schedule = parseSchedule(
  JSON.stringify({
    version: 1,
    timezone: "America/Sao_Paulo",
    defaultProvider: "deepseek",
    rules: [
      { id: "manha", from: "08:00", to: "12:00", provider: "deepseek", reason: "manhã" },
      { id: "tarde", from: "12:00", to: "18:00", provider: "gemini", reason: "tarde" },
    ],
  }),
);

describe("programação de LLMs", () => {
  test("lê e valida JSON", () => {
    expect(schedule?.rules).toHaveLength(2);
    expect(parseSchedule("{}")).toBeNull();
    expect(parseSchedule('{"version":1,"rules":[{"from":"25:00","to":"26:00","provider":"x"}]}')).toBeNull();
  });

  test("resolve pela hora local", () => {
    expect(localMinutes(new Date("2026-12-05T15:00:00Z"))).toBe(12 * 60);
    const at = resolveSchedule(schedule, new Date("2026-12-05T15:00:00Z"), ["deepseek", "gemini"]);
    expect(at?.provider).toBe("gemini");
    expect(at?.ruleId).toBe("tarde");
    const morning = resolveSchedule(schedule, new Date("2026-12-05T11:00:00Z"), ["deepseek"]);
    expect(morning?.provider).toBe("deepseek");
  });

  test("fallback para provedor disponível", () => {
    const at = resolveSchedule(schedule, new Date("2026-12-05T15:00:00Z"), ["deepseek"]);
    expect(at?.provider).toBe("deepseek");
  });

  test("sugestão funciona com uma única chave", () => {
    const suggestion = suggestSchedule(["deepseek"]);
    expect(suggestion.rules.length).toBeGreaterThan(0);
    expect(suggestion.rules.every((rule) => rule.provider === "deepseek")).toBe(true);
    expect(suggestion.rules[0]?.from).toBe("00:00");
    expect(suggestion.rules.at(-1)?.to).toBe("23:59");
  });
});
