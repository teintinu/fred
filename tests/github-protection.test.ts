import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GitHubProtection } from "../src/github-protection";

let server: ReturnType<typeof Bun.serve>;
let base = "";
let body: Record<string, unknown> | null = null;

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "PUT" && url.pathname.endsWith("/protection")) {
        body = (await request.json()) as Record<string, unknown>;
        return Response.json({ url: "https://api.github.com/protection" });
      }
      return Response.json({ message: "Not Found" }, { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

function service(token = "token") {
  return new GitHubProtection(() => ({ token, apiUrl: base }));
}

describe("proteção de branch", () => {
  test("exige aprovação e bloqueia force push", async () => {
    body = null;
    const result = await service().protect("https://github.com/teintinu/fred.git", "main");
    expect(result.requiredApprovals).toBe(1);
    expect(result.enforceAdmins).toBe(true);
    expect(body?.enforce_admins).toBe(true);
    expect(body?.allow_force_pushes).toBe(false);
    expect((body?.required_pull_request_reviews as { required_approving_review_count: number }).required_approving_review_count).toBe(1);
  });

  test("recusa token ausente e repositório não GitHub", async () => {
    await expect(service("").protect("https://github.com/teintinu/fred")).rejects.toThrow("GitHub sem token");
    await expect(service().protect("https://gitlab.com/a/b")).rejects.toThrow("não aponta");
  });
});
