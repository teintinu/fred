import { describe, expect, test } from "bun:test";
import { authenticated, createSessionCookie, validAccessCode } from "../src/auth";
import { loadConfig } from "../src/config";

describe("autenticação do Fred", () => {
  test("aceita o código correto e rejeita o incorreto", () => {
    expect(validAccessCode("abc", "abc")).toBe(true);
    expect(validAccessCode("abd", "abc")).toBe(false);
  });

  test("cookie assinado autentica a requisição", () => {
    const config = loadConfig({ accessCode: "abc", sessionSecret: "segredo", env: "test" });
    const cookie = createSessionCookie(config);
    const request = new Request("http://localhost/", { headers: { cookie: cookie.split(";")[0] } });
    expect(authenticated(request, config)).toBe(true);
    expect(authenticated(new Request("http://localhost/", { headers: { cookie: "fred_session=x.y" } }), config)).toBe(false);
  });
});
