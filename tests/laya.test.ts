import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config";
import { LayaService } from "../src/laya";

let server: ReturnType<typeof Bun.serve>;
let service: LayaService;
let dir = "";

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/health") return Response.json({ status: "ok" });
      if (url.pathname === "/v1/systemone") {
        const body = (await request.json()) as { state: string };
        const choice = body.state.includes("Fred") ? "Fred" : "diff";
        return Response.json({ answers: { choice: { choice, route: "auto" } }, usage: {} });
      }
      return new Response("not found", { status: 404 });
    },
  });
  dir = mkdtempSync(join(tmpdir(), "fred-laya-"));
  const config = loadConfig({ dataDir: dir, accessCode: "test", sessionSecret: "test" });
  config.laya = { url: `http://127.0.0.1:${server.port}`, apiKey: "" };
  service = new LayaService(config);
});

afterAll(() => {
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

describe("cliente Laya", () => {
  test("saúde responde", async () => {
    const health = await service.health();
    expect(health.ok).toBe(true);
  });

  test("escolhe workspace entre opções", async () => {
    const chosen = await service.chooseWorkspace("usar Fred", [
      { id: 1, name: "Fred", rootUrl: "https://github.com/teintinu/fred.git" },
      { id: 2, name: "Outro", rootUrl: "https://github.com/org/outro.git" },
    ]);
    expect(chosen?.id).toBe(1);
  });

  test("classifica intenção", async () => {
    const intent = await service.classifyIntent("me mostre o diff");
    expect(intent).toBe("diff");
  });
});
