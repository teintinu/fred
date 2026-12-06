import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GitHubIssues, GitHubIssuesError, parseGitHubRepo } from "../src/github-issues";

interface RecordedRequest {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
  authorization: string;
}

let server: ReturnType<typeof Bun.serve>;
let base = "";
let requests: RecordedRequest[] = [];
let nextIssue = 7;

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const text = await request.text();
      const body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      requests.push({
        method: request.method,
        path: url.pathname,
        body,
        authorization: request.headers.get("authorization") ?? "",
      });
      if (url.pathname.endsWith("/milestones") && request.method === "POST") {
        return Response.json({
          number: 3,
          title: body?.title ?? "",
          html_url: `${base}/milestone/3`,
          state: "open",
        });
      }
      if (url.pathname.endsWith("/issues") && request.method === "POST") {
        return Response.json({
          number: nextIssue,
          title: body?.title ?? "",
          body: body?.body ?? "",
          html_url: `${base}/issues/${nextIssue}`,
          state: "open",
          labels: (body?.labels as unknown[]) ?? [],
          milestone: body?.milestone ? { number: body.milestone } : null,
          created_at: "2026-12-06T00:00:00Z",
          updated_at: "2026-12-06T00:00:00Z",
        });
      }
      if (/\/issues\/\d+$/.test(url.pathname) && request.method === "GET") {
        if (url.pathname.endsWith("/999")) {
          return Response.json({ message: "Not Found" }, { status: 404 });
        }
        return Response.json({
          number: Number(url.pathname.split("/").pop()),
          title: "Issue existente",
          body: "corpo",
          html_url: `${base}/issues/7`,
          state: "open",
          state_reason: "",
          labels: [{ name: "phase:planejamento" }],
          created_at: "2026-12-06T00:00:00Z",
          updated_at: "2026-12-06T00:00:00Z",
        });
      }
      if (/\/issues\/\d+$/.test(url.pathname) && request.method === "PATCH") {
        return Response.json({
          number: Number(url.pathname.split("/").pop()),
          title: "Issue existente",
          body: "corpo",
          html_url: `${base}/issues/7`,
          state: "closed",
          state_reason: body?.state_reason ?? "",
          labels: [],
          created_at: "2026-12-06T00:00:00Z",
          updated_at: "2026-12-06T01:00:00Z",
        });
      }
      return Response.json({ message: "não encontrado" }, { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

function client(token = "token-de-teste") {
  return new GitHubIssues(() => ({ token, apiUrl: base }));
}

describe("GitHub Issues", () => {
  test("reconhece HTTPS e SSH", () => {
    expect(parseGitHubRepo("https://github.com/teintinu/fred.git")).toEqual({ owner: "teintinu", repo: "fred" });
    expect(parseGitHubRepo("git@github.com:teintinu/fred.git")).toEqual({ owner: "teintinu", repo: "fred" });
    expect(parseGitHubRepo("https://gitlab.com/teintinu/fred")).toBeNull();
  });

  test("cria milestone com autenticação", async () => {
    requests = [];
    const milestone = await client().createMilestone("https://github.com/teintinu/fred", {
      title: "F-001 · Feature",
      description: "Planejamento",
    });
    expect(milestone.number).toBe(3);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.path).toBe("/repos/teintinu/fred/milestones");
    expect(requests[0]?.authorization).toBe("Bearer token-de-teste");
    expect(requests[0]?.body?.title).toBe("F-001 · Feature");
  });

  test("cria issue com labels e milestone", async () => {
    requests = [];
    const issue = await client().createIssue("https://github.com/teintinu/fred", {
      title: "[F-001] Planejamento",
      body: "Plano",
      labels: ["phase:planejamento", "feature:F-001"],
      milestone: 3,
    });
    expect(issue.number).toBe(7);
    expect(issue.labels).toEqual(["phase:planejamento", "feature:F-001"]);
    expect(issue.milestone).toBe(3);
    expect(requests[0]?.body?.labels).toEqual(["phase:planejamento", "feature:F-001"]);
  });

  test("lê e fecha issue com motivo", async () => {
    const issue = await client().getIssue("https://github.com/teintinu/fred", 7);
    expect(issue.state).toBe("open");
    expect(issue.labels).toEqual(["phase:planejamento"]);

    requests = [];
    const closed = await client().closeIssue("https://github.com/teintinu/fred", 7, "completed");
    expect(closed.state).toBe("closed");
    expect(closed.stateReason).toBe("completed");
    expect(requests[0]?.method).toBe("PATCH");
    expect(requests[0]?.body?.state_reason).toBe("completed");
  });

  test("recusa token ausente e repositório não GitHub", async () => {
    await expect(client("").getIssue("https://github.com/teintinu/fred", 7)).rejects.toMatchObject({
      code: "NO_TOKEN",
    } satisfies Partial<GitHubIssuesError>);
    await expect(client().getIssue("https://gitlab.com/teintinu/fred", 7)).rejects.toMatchObject({
      code: "NOT_GITHUB",
    } satisfies Partial<GitHubIssuesError>);
  });

  test("propaga erro HTTP do GitHub", async () => {
    await expect(client().getIssue("https://github.com/teintinu/fred", 999)).rejects.toMatchObject({
      status: 404,
      code: "GITHUB_ERROR",
    } satisfies Partial<GitHubIssuesError>);
  });
});
