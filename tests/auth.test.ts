import { describe, expect, test } from "bun:test";
import {
  accessCodeMatches,
  createSessionToken,
  parseCookies,
  verifySessionToken,
} from "../src/auth";

describe("sessão do dono", () => {
  const secret = "segredo-de-teste";

  test("token válido é aceito e token adulterado é recusado", () => {
    const token = createSessionToken(secret, 1);
    expect(verifySessionToken(secret, token)).toBe(true);
    expect(verifySessionToken(secret, `${token}x`)).toBe(false);
    expect(verifySessionToken("outro-segredo", token)).toBe(false);
    expect(verifySessionToken(secret, undefined)).toBe(false);
  });

  test("token expirado é recusado", () => {
    const now = Date.now();
    const token = createSessionToken(secret, 1, now);
    expect(verifySessionToken(secret, token, now + 2 * 86_400_000)).toBe(false);
  });

  test("código de acesso exige igualdade exata", () => {
    expect(accessCodeMatches("fred-dev", "fred-dev")).toBe(true);
    expect(accessCodeMatches("fred-de", "fred-dev")).toBe(false);
    expect(accessCodeMatches("", "")).toBe(false);
    expect(accessCodeMatches("outro", "fred-dev")).toBe(false);
  });

  test("cookies são lidos sem confundir valores", () => {
    const cookies = parseCookies("a=1; fred_session=abc.def; b=2");
    expect(cookies.fred_session).toBe("abc.def");
    expect(cookies.a).toBe("1");
  });
});
