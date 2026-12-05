import { describe, expect, test } from "bun:test";
import { AGENT_ROLES, detectAgentRole, getAgentRole } from "../src/roles";

describe("papéis dos agentes", () => {
  test("reconhece os papéis especialistas", () => {
    expect(detectAgentRole("preciso revisar a migração do banco")).toBe("dba");
    expect(detectAgentRole("a jornada e a usabilidade estão confusas")).toBe("ux");
    expect(detectAgentRole("a tipografia e o design system")).toBe("ui");
    expect(detectAgentRole("o pipeline de dados e o airflow")).toBe("de");
    expect(detectAgentRole("o modelo preditivo e a estatística")).toBe("ds");
    expect(detectAgentRole("as métricas e o dashboard")).toBe("da");
    expect(detectAgentRole("a segurança e o OWASP")).toBe("secops");
    expect(detectAgentRole("a disponibilidade e o kubernetes")).toBe("sre");
  });

  test("usa PM por padrão e mantém o papel anterior", () => {
    expect(detectAgentRole("qual a prioridade do roadmap?")).toBe("pm");
    expect(detectAgentRole("continue", "dba")).toBe("dba");
    expect(getAgentRole("inexistente").prefix).toBe("PM");
  });

  test("catálogo não expõe segredo e tem missão para cada papel", () => {
    expect(AGENT_ROLES.length).toBeGreaterThanOrEqual(10);
    for (const role of AGENT_ROLES) {
      expect(role.prefix.length).toBeGreaterThan(0);
      expect(role.mission.length).toBeGreaterThan(10);
      expect(JSON.stringify(role)).not.toContain("API_KEY");
    }
  });
});
