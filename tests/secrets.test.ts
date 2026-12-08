import { describe, expect, test } from "bun:test";
import { open, seal } from "../src/secrets";

describe("conexão criptografada", () => {
  test("sela e abre o token", () => {
    const value = seal("ghp_example", "segredo");
    expect(value).not.toContain("ghp_example");
    expect(open(value, "segredo")).toBe("ghp_example");
  });

  test("não abre com outro segredo", () => {
    const value = seal("ghp_example", "segredo");
    expect(() => open(value, "outro")).toThrow();
  });
});
