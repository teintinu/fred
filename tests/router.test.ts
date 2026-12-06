import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import { handleCommand } from "../src/router";
import { findProvider, buildCatalog } from "../src/providers/registry";
import { loadConfig } from "../src/config";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-router-"));
  store = new Store(dir);
  store.createFeature({
    title: "Voz em tempo real com palco visual",
    stage: "desenvolvimento",
    repo: "web-frontend",
    flag: "ff.voice-orb",
  });
  store.createFeature({
    title: "Integrações abstratas por fornecedor",
    stage: "arquitetura",
    repo: "core-sdk",
    flag: "ff.provider-registry",
  });
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function deps() {
  const config = loadConfig({ dataDir: dir });
  const catalog = buildCatalog(config);
  return {
    store,
    llm: findProvider(catalog.llm, "offline"),
    workspaceRoot: join(dir, "workspace"),
  };
}

describe("roteador de comandos", () => {
  test("abre o diff", async () => {
    const result = await handleCommand("mostre o diff do backend", deps());
    expect(result.intent).toBe("canvas.diff");
    expect(result.actions[0]).toEqual({ type: "open_canvas", value: "diff" });
  });

  test("gráfico sem coletor abre o painel vazio", async () => {
    const result = await handleCommand("me mostre um gráfico de cobertura de testes", deps());
    expect(result.intent).toBe("canvas.chart.empty");
    expect(result.actions[0]).toEqual({ type: "open_canvas", value: "chart" });
    expect(result.reply).toContain("Nenhum indicador");
  });

  test("gráfico desconhecido também informa ausência de coletor", async () => {
    const result = await handleCommand("gráfico de pizza", deps());
    expect(result.intent).toBe("canvas.chart.empty");
    expect(result.reply).toContain("Nenhum indicador");
  });

  test("abre o kanban de tarefas", async () => {
    const result = await handleCommand("abra o kanban de tarefas técnicas", deps());
    expect(result.intent).toBe("canvas.kanban");
    expect(result.actions[0]?.payload?.level).toBe("tasks");
  });

  test("prioriza a feature encontrada por voz", async () => {
    const result = await handleCommand("coloque a feature voz em tempo real no topo", deps());
    expect(result.intent).toBe("kanban.prioritize");
    const top = store.listFeatures()[0];
    expect(top?.title).toContain("Voz em tempo real");
    expect(top?.position).toBe(1);
  });

  test("feature inexistente pede escolha no kanban", async () => {
    const result = await handleCommand("coloque a feature xyz inexistente no topo", deps());
    expect(result.intent).toBe("kanban.prioritize.missing");
    expect(result.actions[0]).toEqual({
      type: "open_canvas",
      value: "kanban",
      payload: { level: "features" },
    });
  });

  test("registra promoção sem deployar", async () => {
    const result = await handleCommand("promover versão v0.4.0-beta.1 para beta", deps());
    expect(result.intent).toBe("deploy.promote");
    expect(result.reply).toContain("aguardando sua aprovação");
    expect(store.listVersions().some((version) => version.tag === "v0.4.0-beta.1")).toBe(true);
  });

  test("troca de modo", async () => {
    const result = await handleCommand("mudar para modo texto", deps());
    expect(result.intent).toBe("mode.switch");
    expect(result.actions[0]).toEqual({ type: "set_mode", value: "text" });
  });

  test("abre a instalação do PWA", async () => {
    const result = await handleCommand("instalar o aplicativo", deps());
    expect(result.intent).toBe("pwa.install");
    expect(result.actions[0]).toEqual({ type: "open_canvas", value: "settings" });
  });

  test("fecha o palco visual", async () => {
    const result = await handleCommand("fecha o painel", deps());
    expect(result.intent).toBe("canvas.close");
    expect(result.actions[0]).toEqual({ type: "close_canvas" });
  });

  test("abre o assistente de LLMs por horário", async () => {
    const result = await handleCommand("replanejar uso de llms", deps());
    expect(result.intent).toBe("canvas.llm-schedule");
    expect(result.actions[0]).toEqual({ type: "open_canvas", value: "llm-schedule" });
  });

  test("abre o canvas de workspaces", async () => {
    const result = await handleCommand("criar workspace com o repositório raiz", deps());
    expect(result.intent).toBe("canvas.workspaces");
    expect(result.actions[0]).toEqual({ type: "open_canvas", value: "workspaces" });
  });

  test("prompt longo é dividido em tópicos antes do LLM", async () => {
    const longText = Array.from({ length: 10 }, (_, index) =>
      `Tópico ${index + 1}: preciso discutir o fluxo de aprovação, os riscos e a documentação consolidada desta decisão com calma.`,
    ).join("\n\n");
    const result = await handleCommand(longText, deps());
    expect(result.intent).toBe("topics.plan");
    expect(result.actions[0]?.value).toBe("topics");
    const topics = result.actions[0]?.payload?.topics as unknown[];
    expect(topics.length).toBeGreaterThan(1);
  });

  test("anexos e parada de áudio têm comandos próprios", async () => {
    const attachments = await handleCommand("abrir anexos do briefing", deps());
    expect(attachments.intent).toBe("canvas.attachments");
    const stop = await handleCommand("parar", deps());
    expect(stop.intent).toBe("voice.stop");
    expect(stop.actions[0]).toEqual({ type: "stop_audio" });
  });

  test("usa o LLM de fallback sem inventar ações", async () => {
    const result = await handleCommand("qual é a capital da França", deps());
    expect(result.intent).toBe("llm.fallback");
    expect(result.actions).toHaveLength(0);
  });
});
