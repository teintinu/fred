import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config";
import { buildCatalog, catalogForClient, resolveActive } from "../src/providers/registry";

const config = loadConfig({
  dataDir: "/tmp/fred-providers-test",
  accessCode: "test",
});

describe("catálogo de provedores", () => {
  test("voz padrão é o navegador e sempre existe", () => {
    const catalog = buildCatalog(config);
    const browser = catalog.voice.find((provider) => provider.descriptor.id === "browser");
    expect(browser?.descriptor.available).toBe(true);
  });

  test("provedores sem chave ficam indisponíveis com motivo", () => {
    const catalog = buildCatalog(config);
    for (const id of ["gemini-live", "openai-realtime", "grok-voice"]) {
      const provider = catalog.voice.find((item) => item.descriptor.id === id);
      expect(provider?.descriptor.available).toBe(false);
      expect(provider?.descriptor.reason).toContain("Defina");
    }
  });

  test("LLM sem chave cai no offline", () => {
    const catalog = buildCatalog(config);
    const active = resolveActive(catalog, {});
    expect(active.llm).toBe("offline");
    expect(active.voice).toBe("browser");
    expect(active.runtime).toBe("local");
  });

  test("GitHub e GitLab aparecem como capacidades de SCM", () => {
    const catalog = buildCatalog(config);
    expect(catalog.scm.map((provider) => provider.descriptor.id)).toEqual(["github", "gitlab"]);
    expect(catalog.issues.map((provider) => provider.descriptor.id)).toEqual([
      "github",
      "gitlab",
      "linear",
      "jira",
    ]);
  });

  test("catálogo público não expõe segredos", () => {
    const catalog = buildCatalog(config);
    const client = catalogForClient(catalog);
    const serialized = JSON.stringify(client);
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("token");
  });

  test("runtime OpenHands sem URL fica indisponível", () => {
    const catalog = buildCatalog(config);
    const openhands = catalog.runtime.find((provider) => provider.descriptor.id === "openhands");
    expect(openhands?.descriptor.available).toBe(false);
  });
});
