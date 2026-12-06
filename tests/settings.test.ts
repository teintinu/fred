import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config";
import { applySettings } from "../src/settings";

const dir = mkdtempSync(join(tmpdir(), "fred-settings-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("configurador JSON", () => {
  test("provedores em JSON sobrepõem chave, base e modelo", () => {
    const base = loadConfig({ dataDir: dir, accessCode: "test", sessionSecret: "test" });
    const config = applySettings(base, {
      LLM_PROVIDER_KEYS_JSON: JSON.stringify({
        deepseek: {
          apiKey: "chave-de-teste",
          baseUrl: "https://exemplo.test/v1",
          model: "modelo-teste",
        },
      }),
      LLM_SCHEDULE_JSON: JSON.stringify({
        version: 1,
        timezone: "America/Sao_Paulo",
        defaultProvider: "deepseek",
        rules: [],
      }),
    });
    expect(config.llm.deepseek.apiKey).toBe("chave-de-teste");
    expect(config.llm.deepseek.baseUrl).toBe("https://exemplo.test/v1");
    expect(config.llm.deepseek.model).toBe("modelo-teste");
    expect(config.llmScheduleJson).toContain('"defaultProvider":"deepseek"');
  });

  test("JSON inválido de provedores é ignorado sem derrubar a configuração", () => {
    const base = loadConfig({ dataDir: dir, accessCode: "test", sessionSecret: "test" });
    const config = applySettings(base, { LLM_PROVIDER_KEYS_JSON: "não é json" });
    expect(config.llm.deepseek.apiKey).toBe(base.llm.deepseek.apiKey);
  });
});
