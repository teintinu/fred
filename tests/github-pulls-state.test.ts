import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GitHubPullsService } from "../src/github-pulls";

let server: ReturnType<typeof Bun.serve>;
let base = "";

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/repos/teintinu/fred/pulls/51") {
        return Response.json({
          number: 51,
          html_url: "https://github.com/teintinu/fred/pull/51",
          title: "Especificação",
          state: "closed",
          merged: true,
          draft: false,
          base: { ref: "main" },
          head: { ref: "brainstorm/1" },
        });
      }
      if (url.pathname === "/repos/teintinu/fred/pulls/52") {
        return Response.json({
          number: 52,
          html_url: "https://github.com/teintinu/fred/pull/52",
          title: "Aberta",
          state: "open",
          merged: false,
          draft: true,
          base: { ref: "main" },
          head: { ref: "brainstorm/2" },
        });
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

function service() {
  return new GitHubPullsService(() => ({ token: "token", apiUrl: base }));
}

describe("estado de pull request", () => {
  test("identifica PR mergeado", async () => {
    const pr = await service().pullRequest("https://github.com/teintinu/fred/pull/51");
    expect(pr.merged).toBe(true);
    expect(pr.state).toBe("closed");
    expect(pr.baseRef).toBe("main");
  });

  test("identifica PR aberto e draft", async () => {
    const pr = await service().pullRequest("https://github.com/teintinu/fred/pull/52");
    expect(pr.merged).toBe(false);
    expect(pr.state).toBe("open");
    expect(pr.draft).toBe(true);
  });

  test("recusa URL inválida e token ausente", async () => {
    await expect(service().pullRequest("https://gitlab.com/a/b/pull/1")).rejects.toThrow("URL de PR inválida");
    await expect(
      new GitHubPullsService(() => ({ token: "", apiUrl: base })).pullRequest(
        "https://github.com/teintinu/fred/pull/51",
      ),
    ).rejects.toThrow("GitHub sem token");
  });
});
