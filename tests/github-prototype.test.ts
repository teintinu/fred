import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GitHubPrototypePublisher, slugify } from "../src/github-prototype";

let server: ReturnType<typeof Bun.serve>;
let base = "";
let contents = false;

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/git/ref/heads/main")) {
        return Response.json({ object: { sha: "main-sha" } });
      }
      if (url.pathname.endsWith("/git/refs")) {
        return Response.json({ ref: "refs/heads/prototype/F-001" }, { status: 201 });
      }
      if (url.pathname.includes("/contents/") && request.method === "GET") {
        if (!contents) return Response.json({ message: "Not Found" }, { status: 404 });
        return Response.json({ sha: "file-sha" });
      }
      if (url.pathname.includes("/contents/") && request.method === "PUT") {
        contents = true;
        return Response.json({ content: { sha: "file-sha" } });
      }
      if (url.pathname.endsWith("/pulls") && request.method === "GET") {
        return Response.json([]);
      }
      if (url.pathname.endsWith("/pulls") && request.method === "POST") {
        return Response.json({ html_url: "https://github.com/teintinu/fred/pull/80" }, { status: 201 });
      }
      if (url.pathname.endsWith("/ready_for_review")) {
        return Response.json({ number: 80, draft: false });
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

function publisher() {
  return new GitHubPrototypePublisher(() => ({ token: "token", apiUrl: base }));
}

describe("publicação do protótipo", () => {
  test("normaliza slug", () => {
    expect(slugify("Cobrança recorrente!")).toBe("cobranca-recorrente");
  });

  test("cria branch, arquivo e PR draft", async () => {
    contents = false;
    const published = await publisher().publish({
      rootUrl: "https://github.com/teintinu/fred.git",
      path: "docs/features/F-001-prototipo/prototype/index.html",
      branch: "prototype/F-001",
      html: "<!doctype html><html></html>",
      title: "[F-001] Protótipo",
      body: "Corpo",
    });
    expect(published.prUrl).toBe("https://github.com/teintinu/fred/pull/80");
    expect(published.branch).toBe("prototype/F-001");
  });

  test("atualiza arquivo e marca o PR como pronto", async () => {
    const service = publisher();
    await service.updateFile({
      rootUrl: "https://github.com/teintinu/fred",
      path: "docs/features/F-001-prototipo/prototype/index.html",
      branch: "prototype/F-001",
      html: "<!doctype html><html>aprovado</html>",
      message: "prototype: escolha",
    });
    await service.markReady("https://github.com/teintinu/fred/pull/80");
  });
});
