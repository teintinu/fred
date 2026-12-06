import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig } from "../src/config";
import { Store } from "../src/store";
import { createApp } from "../src/server";
import { V2Store } from "../src/v2/store";
import { buildCatalog } from "../src/providers/registry";
import { LoginThrottle } from "../src/auth";
import { SettingsService } from "../src/settings";
import { AttachmentService } from "../src/attachments";
import { PrototypeService } from "../src/prototypes";
import { WorkspaceService } from "../src/workspaces";
import { LayaService } from "../src/laya";
import { OpenHandsService } from "../src/openhands";
import type { GitHubIssues } from "../src/github-issues";
import type { GitHubPrototypePublisher } from "../src/github-prototype";

let dir = "";
let store: Store;
let server: ReturnType<typeof Bun.serve>;
let base = "";
let cookie = "";
let planningIssueClosed = false;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "fred-server-"));
  const config = loadConfig({
    dataDir: dir,
    accessCode: "codigo-de-teste",
    sessionSecret: "segredo-de-teste",
    publicDir: resolve(import.meta.dir, "../public"),
    port: 0,
    env: "development",
  });
  store = new Store(dir);
  const settings = new SettingsService(store, config);
  const effective = settings.apply();
  const catalog = buildCatalog(effective);
  const handler = createApp({
    config: effective,
    baseConfig: config,
    settings,
    store,
    catalog,
    attachments: new AttachmentService(store, effective),
    prototypes: new PrototypeService(store, effective.dataDir),
    workspaces: new WorkspaceService(store, effective),
    laya: new LayaService(effective),
    openhands: new OpenHandsService(effective),
    githubIssues: {
      createMilestone: async (_rootUrl: string, input: { title: string; description?: string }) => ({
        number: 11,
        title: input.title,
        url: "https://github.com/teintinu/fred/milestone/11",
        state: "open",
      }),
      createIssue: async (
        _rootUrl: string,
        input: { title: string; body: string; labels?: string[]; milestone?: number },
      ) => ({
        number: 12,
        title: input.title,
        body: input.body,
        url: "https://github.com/teintinu/fred/issues/12",
        state: "open",
        stateReason: "",
        labels: input.labels ?? [],
        milestone: input.milestone ?? null,
        createdAt: "2026-12-06T00:00:00Z",
        updatedAt: "2026-12-06T00:00:00Z",
      }),
      getIssue: async () => ({
        number: 12,
        title: "Planejamento",
        body: "Plano",
        url: "https://github.com/teintinu/fred/issues/12",
        state: planningIssueClosed ? "closed" : "open",
        stateReason: planningIssueClosed ? "completed" : "",
        labels: ["phase:planejamento"],
        milestone: 11,
        createdAt: "2026-12-06T00:00:00Z",
        updatedAt: "2026-12-06T00:00:00Z",
      }),
    } as GitHubIssues,
    githubPrototypes: {
      publish: async (_input: unknown) => ({
        prUrl: "https://github.com/teintinu/fred/pull/90",
        branch: "architecture/test",
        path: "docs/features/F-000/architecture/problem.txt",
        note: "",
      }),
      updateFile: async () => undefined,
      putFile: async () => undefined,
      markReady: async () => undefined,
    } as unknown as GitHubPrototypePublisher,
    throttle: new LoginThrottle(),
  });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request, ref) => handler(request, ref),
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function login(): Promise<string> {
  const response = await fetch(`${base}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "codigo-de-teste" }),
  });
  expect(response.status).toBe(200);
  const setCookie = response.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
}

describe("servidor HTTP", () => {
  test("health e ready são públicos", async () => {
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    const ready = await fetch(`${base}/ready`);
    expect(ready.status).toBe(200);
  });

  test("estado exige sessão", async () => {
    const response = await fetch(`${base}/api/state`);
    expect(response.status).toBe(401);
  });

  test("código errado é recusado", async () => {
    const response = await fetch(`${base}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "errado" }),
    });
    expect(response.status).toBe(401);
  });

  test("login cria cookie e libera o estado", async () => {
    cookie = await login();
    expect(cookie).toContain("fred_session=");
    const state = await fetch(`${base}/api/state`, { headers: { cookie } });
    expect(state.status).toBe(200);
    const payload = (await state.json()) as { features: unknown[]; providers: unknown };
    expect(Array.isArray(payload.features)).toBe(true);
    expect(payload.providers).toBeTruthy();
  });

  test("raiz autenticada entrega o shell PWA", async () => {
    const response = await fetch(`${base}/`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("FRED");
    expect(html).toContain("manifest.webmanifest");
  });

  test("shell v2 autenticado é servido", async () => {
    const response = await fetch(`${base}/v2`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("v2-header");
    expect(html).toContain("/v2.js");
  });

  test("login recebe CSS e JS sem sessão", async () => {
    const css = await fetch(`${base}/app.css`);
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    const js = await fetch(`${base}/app.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("javascript");
  });

  test("manifesto e service worker são públicos", async () => {
    const manifest = await fetch(`${base}/manifest.webmanifest`);
    expect(manifest.status).toBe(200);
    const sw = await fetch(`${base}/sw.js`);
    expect(sw.status).toBe(200);
  });

  test("comando de voz retorna ações", async () => {
    const response = await fetch(`${base}/api/command`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: "mostre o diff" }),
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { intent: string; actions: unknown[] };
    expect(payload.intent).toBe("canvas.diff");
    expect(payload.actions).toHaveLength(1);
  });

  test("troca de provedor persiste", async () => {
    const response = await fetch(`${base}/api/providers`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ capability: "voice", id: "gemini-live" }),
    });
    expect(response.status).toBe(200);
    const state = await fetch(`${base}/api/state`, { headers: { cookie } });
    const payload = (await state.json()) as { providers: { active: { voice: string } } };
    expect(payload.providers.active.voice).toBe("gemini-live");
  });

  test("release alfa move a feature para deploy e produção conclui", async () => {
    const feature = store.createFeature({ title: "Feature de deploy", stage: "desenvolvimento" });
    const alpha = await fetch(`${base}/api/deploy/releases`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        tag: "v0.9.0-alpha.1",
        env: "alfa",
        features: [feature.key],
        sourceTag: "v0.9.0-alpha.1",
      }),
    });
    expect(alpha.status).toBe(201);
    const alphaPayload = (await alpha.json()) as { moved: string[] };
    expect(alphaPayload.moved).toContain(feature.key);
    expect(store.getFeature(feature.id)?.phase).toBe("deploy");

    const prod = await fetch(`${base}/api/deploy/releases`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ tag: "v0.9.0", env: "producao", features: [feature.key] }),
    });
    expect(prod.status).toBe(201);
    const prodVersion = ((await prod.json()) as { version: { id: number } }).version;
    const homologated = await fetch(`${base}/api/deploy/versions/${prodVersion.id}/homologate`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ decision: "approved", note: "Produção validada" }),
    });
    expect(homologated.status).toBe(200);
    const homologatedPayload = (await homologated.json()) as { completed: string[] };
    expect(homologatedPayload.completed).toContain(feature.key);
    expect(store.getFeature(feature.id)?.phase).toBe("concluida");
  });

  test("promoção de versão exige aprovação e não faz rollout", async () => {
    const response = await fetch(`${base}/api/deploy/promote`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ tag: "v0.4.0-beta.2", env: "beta" }),
    });
    expect(response.status).toBe(202);
    const payload = (await response.json()) as { approvalRequired: boolean; message: string };
    expect(payload.approvalRequired).toBe(true);
    expect(payload.message).toContain("manual");
  });

  test("política de merge global pode ser consultada e alterada", async () => {
    const initial = await fetch(`${base}/api/merge-policy`, { headers: { cookie } });
    expect(initial.status).toBe(200);
    const changed = await fetch(`${base}/api/merge-policy`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ policy: "po" }),
    });
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { global: string }).global).toBe("po");
    const invalid = await fetch(`${base}/api/merge-policy`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ policy: "outro" }),
    });
    expect(invalid.status).toBe(400);
  });

  test("prioridade de feature reordena a fila", async () => {
    const first = store.createFeature({ title: "Primeira feature real", repo: "repo" });
    const second = store.createFeature({ title: "Segunda feature real", repo: "repo" });
    const response = await fetch(`${base}/api/features/${second.id}/priority`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    expect(store.listFeatures()[0]?.id).toBe(second.id);
    expect(first.id).not.toBe(second.id);
  });

  test("feature nasce draft, recebe identificação e avança de fase", async () => {
    const created = await fetch(`${base}/api/features`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Feature via API", summary: "Criada no teste" }),
    });
    expect(created.status).toBe(201);
    const draft = ((await created.json()) as { feature: { id: number; key: string; status: string; phase: string } }).feature;
    expect(draft.key).toBe("");
    expect(draft.status).toBe("draft");
    expect(draft.phase).toBe("brainstorm");

    const approved = await fetch(`${base}/api/features/${draft.id}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(approved.status).toBe(200);
    const active = ((await approved.json()) as { feature: { key: string; status: string; phase: string } }).feature;
    expect(active.key).toBe(`F-${String(draft.id).padStart(3, "0")}`);
    expect(active.status).toBe("active");
    expect(active.phase).toBe("prototipacao");

    const moved = await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "arquitetura" }),
    });
    expect(moved.status).toBe(200);
    expect(((await moved.json()) as { feature: { phase: string } }).feature.phase).toBe("arquitetura");

    const invalid = await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "inventada" }),
    });
    expect(invalid.status).toBe(400);

    const skip = await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "deploy" }),
    });
    expect(skip.status).toBe(409);
    expect(((await skip.json()) as { code: string }).code).toBe("INVALID_TRANSITION");
  });

  test("arquitetura exige ordem problema, solução e infraestrutura", async () => {
    const created = await fetch(`${base}/api/features`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Feature com arquitetura" }),
    });
    const draft = ((await created.json()) as { feature: { id: number } }).feature;
    await fetch(`${base}/api/features/${draft.id}/approve`, { method: "POST", headers: { cookie } });
    await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "arquitetura" }),
    });
    let workspaceId = 0;
    if (!store.activeWorkspace()) {
      const workspace = store.addWorkspace({
        name: "Workspace arquitetura",
        rootUrl: "https://github.com/teintinu/fred.git",
        branch: "main",
        path: join(dir, "workspace-architecture"),
        status: "ready",
      });
      workspaceId = workspace.id;
      store.setActiveWorkspace(workspace.id);
    }

    const solutionBefore = await fetch(`${base}/api/features/${draft.id}/architecture/solution`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "Solução" }),
    });
    expect(solutionBefore.status).toBe(409);

    const problem = await fetch(`${base}/api/features/${draft.id}/architecture/problem`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "Problema aprovado" }),
    });
    expect(problem.status).toBe(201);
    const problemPart = ((await problem.json()) as { part: { id: number; status: string } }).part;
    expect(problemPart.status).toBe("in_review");
    store.approveFeatureArchitecturePart(problemPart.id);

    const solution = await fetch(`${base}/api/features/${draft.id}/architecture/solution`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ content: "Solução aprovada" }),
    });
    expect(solution.status).toBe(201);
    store.approveFeatureArchitecturePart(((await solution.json()) as { part: { id: number } }).part.id);

    const planning = await fetch(`${base}/api/features/${draft.id}/planning-issue`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ plan: "Plano", tasks: [{ title: "Tarefa", acceptance: "Aceite" }] }),
    });
    expect(planning.status).toBe(409);
    expect(((await planning.json()) as { code: string }).code).toBe("ARCHITECTURE_PENDING");

    if (workspaceId) store.deleteWorkspace(workspaceId);
  });

  test("visão do ciclo de vida agrega artefatos da feature", async () => {
    const feature = store.createFeature({ title: "Feature com ciclo", stage: "arquitetura" });
    for (const kind of ["problem", "solution", "infrastructure"] as const) {
      const part = store.upsertFeatureArchitecturePart({
        featureId: feature.id,
        kind,
        content: `Conteúdo ${kind}`,
      });
      store.approveFeatureArchitecturePart(part.id);
    }
    store.setFeatureConsolidation(feature.id, {
      prUrl: "https://github.com/teintinu/fred/pull/70",
      status: "approved",
    });
    store.createTask({ title: "Tarefa do ciclo", featureId: feature.id, status: "done" });
    const response = await fetch(`${base}/api/features/${feature.id}/lifecycle`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      architecture: unknown[];
      gates: { architectureApproved: boolean; consolidated: boolean; implementationComplete: boolean };
      implementation: { done: number; total: number };
    };
    expect(payload.architecture).toHaveLength(3);
    expect(payload.gates.architectureApproved).toBe(true);
    expect(payload.gates.consolidated).toBe(true);
    expect(payload.gates.implementationComplete).toBe(true);
    expect(payload.implementation.done).toBe(1);
  });

  test("consolidação gera HTML, YAML e SVG em PR", async () => {
    const created = await fetch(`${base}/api/features`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Feature consolidada" }),
    });
    const draft = ((await created.json()) as { feature: { id: number } }).feature;
    await fetch(`${base}/api/features/${draft.id}/approve`, { method: "POST", headers: { cookie } });
    await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "arquitetura" }),
    });
    for (const kind of ["problem", "solution", "infrastructure"] as const) {
      const part = store.upsertFeatureArchitecturePart({
        featureId: draft.id,
        kind,
        content: `Conteúdo de ${kind}`,
      });
      store.approveFeatureArchitecturePart(part.id);
    }
    let workspaceId = 0;
    if (!store.activeWorkspace()) {
      const workspace = store.addWorkspace({
        name: "Workspace consolidação",
        rootUrl: "https://github.com/teintinu/fred.git",
        branch: "main",
        path: join(dir, "workspace-consolidation"),
        status: "ready",
      });
      workspaceId = workspace.id;
      store.setActiveWorkspace(workspace.id);
    }

    const response = await fetch(`${base}/api/features/${draft.id}/architecture/consolidate`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      feature: { consolidationStatus: string; consolidationPrUrl: string };
      prUrl: string;
    };
    expect(payload.feature.consolidationStatus).toBe("in_review");
    expect(payload.feature.consolidationPrUrl).toContain("/pull/90");
    expect(payload.prUrl).toContain("/pull/90");
    if (workspaceId) store.deleteWorkspace(workspaceId);
  });

  test("consolidação do workspace gera PR global", async () => {
    const feature = store.createFeature({ title: "Feature global", stage: "arquitetura" });
    store.setFeatureConsolidation(feature.id, {
      prUrl: "https://github.com/teintinu/fred/pull/91",
      status: "approved",
    });
    let workspaceId = 0;
    if (!store.activeWorkspace()) {
      const workspace = store.addWorkspace({
        name: "Workspace global",
        rootUrl: "https://github.com/teintinu/fred.git",
        branch: "main",
        path: join(dir, "workspace-global"),
        status: "ready",
      });
      workspaceId = workspace.id;
      store.setActiveWorkspace(workspace.id);
    }
    const response = await fetch(`${base}/api/architecture/consolidate`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      consolidation: { status: string; prUrl: string };
      features: string[];
    };
    expect(payload.consolidation.status).toBe("in_review");
    expect(payload.consolidation.prUrl).toContain("/pull/90");
    expect(payload.features).toContain(feature.key);
    if (workspaceId) store.deleteWorkspace(workspaceId);
  });

  test("planejamento cria issue no GitHub e aprova a execução ao fechar", async () => {
    const created = await fetch(`${base}/api/features`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Feature com planejamento" }),
    });
    const draft = ((await created.json()) as { feature: { id: number } }).feature;
    await fetch(`${base}/api/features/${draft.id}/approve`, { method: "POST", headers: { cookie } });
    await fetch(`${base}/api/features/${draft.id}/phase`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ phase: "arquitetura" }),
    });
    let planningWorkspaceId = 0;
    for (const kind of ["problem", "solution", "infrastructure"] as const) {
      const part = store.upsertFeatureArchitecturePart({
        featureId: draft.id,
        kind,
        content: `Arquitetura de ${kind}.`,
      });
      store.approveFeatureArchitecturePart(part.id);
    }
    store.setFeatureConsolidation(draft.id, {
      prUrl: "https://github.com/teintinu/fred/pull/89",
      status: "approved",
    });

    if (!store.activeWorkspace()) {
      const workspace = store.addWorkspace({
        name: "Workspace GitHub",
        rootUrl: "https://github.com/teintinu/fred.git",
        branch: "main",
        path: join(dir, "workspace-github"),
        status: "ready",
      });
      planningWorkspaceId = workspace.id;
      store.setActiveWorkspace(workspace.id);
    }

    const planning = await fetch(`${base}/api/features/${draft.id}/planning-issue`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        plan: "Tarefas e critérios de aceite.",
        tasks: [
          {
            title: "Implementar fluxo",
            role: "backend",
            repo: "fred",
            acceptance: "Fluxo funciona com teste local.",
          },
        ],
      }),
    });
    expect(planning.status).toBe(201);
    const payload = (await planning.json()) as {
      feature: { phase: string; planningIssueNumber: number; milestoneNumber: number };
      issue: { number: number };
      tasks: Array<{ githubIssueNumber: number }>;
    };
    expect(payload.feature.phase).toBe("planejamento");
    expect(payload.feature.planningIssueNumber).toBe(12);
    expect(payload.feature.milestoneNumber).toBe(0);
    expect(payload.issue.number).toBe(12);
    expect(payload.tasks[0]?.githubIssueNumber).toBe(0);

    planningIssueClosed = true;
    const synced = await fetch(`${base}/api/features/${draft.id}/planning-sync`, {
      method: "POST",
      headers: { cookie },
    });
    expect(synced.status).toBe(200);
    const syncedPayload = (await synced.json()) as {
      feature: { phase: string };
      started: boolean;
      milestoneNumber: number;
      issues: Array<{ number: number }>;
      tasks: Array<{ id: number }>;
      conversations: Array<{ id: number }>;
    };
    expect(syncedPayload.started).toBe(true);
    expect(syncedPayload.milestoneNumber).toBe(11);
    expect(store.getFeature(draft.id)?.phase).toBe("implementacao");
    expect(store.getFeature(draft.id)?.milestoneNumber).toBe(11);
    expect(syncedPayload.issues).toHaveLength(1);
    expect(syncedPayload.tasks).toHaveLength(1);
    expect(syncedPayload.conversations).toHaveLength(1);
    expect(store.listFeaturePlanTasks(draft.id)[0]?.githubIssueNumber).toBe(12);
    planningIssueClosed = false;
    if (planningWorkspaceId) store.deleteWorkspace(planningWorkspaceId);
  });

  test("verificação de sessão para o OpenHands e renovação do cookie", async () => {
    const without = await fetch(`${base}/api/auth/verify`);
    expect(without.status).toBe(401);
    const withCookie = await fetch(`${base}/api/auth/verify`, { headers: { cookie } });
    expect(withCookie.status).toBe(200);
    const refresh = await fetch(`${base}/api/auth/refresh`, { method: "POST", headers: { cookie } });
    expect(refresh.status).toBe(200);
    expect(refresh.headers.get("set-cookie")).toContain("fred_session=");
  });

  test("rota desconhecida da API devolve 404", async () => {
    const response = await fetch(`${base}/api/inexistente`, { headers: { cookie } });
    expect(response.status).toBe(404);
  });


  test("workspaces começam vazios e recusam URL inválida", async () => {
    const list = await fetch(`${base}/api/workspaces`, { headers: { cookie } });
    expect(list.status).toBe(200);
    const payload = (await list.json()) as { workspaces: unknown[] };
    expect(payload.workspaces).toHaveLength(0);

    const invalid = await fetch(`${base}/api/workspaces`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ url: "file:///tmp/repo" }),
    });
    expect(invalid.status).toBe(400);
    const error = (await invalid.json()) as { code: string };
    expect(error.code).toBe("INVALID_URL");
  });

  test("login GitHub fica desabilitado sem OAuth App e exige configurar", async () => {
    const auth = await fetch(`${base}/api/auth`);
    expect(auth.status).toBe(200);
    const payload = (await auth.json()) as {
      accessCode: boolean;
      github: { enabled: boolean; only: boolean };
    };
    expect(payload.accessCode).toBe(true);
    expect(payload.github.enabled).toBe(false);
    expect(payload.github.only).toBe(false);
    const start = await fetch(`${base}/auth/github`, { redirect: "manual" });
    expect(start.status).toBe(302);
    expect(start.headers.get("location")).toContain("/login?error=github_not_configured");
  });

  test("comando de voz troca o workspace ativo", async () => {
    store.addWorkspace({
      name: "Workspace de teste",
      rootUrl: "https://github.com/octocat/Hello-World.git",
      branch: "master",
      path: join(dir, "workspace-test"),
      status: "ready",
    });
    const response = await fetch(`${base}/api/command`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: "usar workspace Workspace de teste" }),
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { intent: string; reply: string };
    expect(payload.intent).toBe("workspace.switch");
    expect(payload.reply).toContain("Workspace de teste");
    expect(store.activeWorkspace()?.name).toBe("Workspace de teste");
  });

  test("feature draft pode ser fechada, adiada, reaberta e excluída", async () => {
    if (!cookie) cookie = await login();
    const feature = store.createDraftFeature({ title: "Feature com ações" });
    const closed = await fetch(`${base}/api/features/${feature.id}/brainstorm-state`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ state: "closed" }),
    });
    expect(closed.status).toBe(200);
    expect(store.getFeature(feature.id)?.brainstormState).toBe("closed");
    const reopened = await fetch(`${base}/api/features/${feature.id}/brainstorm-state`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ state: "open" }),
    });
    expect(reopened.status).toBe(200);
    expect(store.getFeature(feature.id)?.brainstormState).toBe("open");
    const removed = await fetch(`${base}/api/features/${feature.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
    expect(store.getFeature(feature.id)).toBeNull();
  });

  test("conversa tem diff e exclusão descarta alterações locais", async () => {
    if (!cookie) cookie = await login();
    const conversation = store.createConversation(store.activeWorkspace()?.id ?? 1, "Conversa descartável");
    const feature = store.createDraftFeature({ title: "Feature descartável", originConversationId: conversation.id });
    store.linkFeatureToConversation(conversation.id, feature.id);
    const task = store.createTask({
      title: "Tarefa descartável",
      featureId: feature.id,
      conversationId: conversation.id,
      status: "todo",
    });
    const diff = await fetch(`${base}/api/conversations/${conversation.id}/diff`, { headers: { cookie } });
    expect(diff.status).toBe(200);
    const diffPayload = (await diff.json()) as { features: Array<{ id: number }>; tasks: Array<{ id: number }> };
    expect(diffPayload.features.some((item) => item.id === feature.id)).toBe(true);
    expect(diffPayload.tasks.some((item) => item.id === task.id)).toBe(true);
    const removed = await fetch(`${base}/api/conversations/${conversation.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
    expect(store.getFeature(feature.id)).toBeNull();
    expect(store.getTask(task.id)).toBeNull();
    expect(store.getConversation(conversation.id)).toBeNull();
  });

  test("feature abre conversa própria com entendimento inicial", async () => {
    if (!cookie) cookie = await login();
    const origin = store.createConversation(store.activeWorkspace()?.id ?? 1, "Origem da feature");
    const feature = store.createDraftFeature({
      title: "Feature com conversa",
      summary: "Resumo da feature",
      details: "Entendimento completo da feature.",
      originConversationId: origin.id,
    });
    store.linkFeatureToConversation(origin.id, feature.id);
    const response = await fetch(`${base}/api/features/${feature.id}/conversation`, {
      method: "POST",
      headers: { cookie },
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      conversation: { id: number; featureId: number; title: string };
      features: Array<{ id: number }>;
    };
    expect(payload.conversation.featureId).toBe(feature.id);
    expect(payload.conversation.title).toContain("Feature com conversa");
    expect(payload.features.some((item) => item.id === feature.id)).toBe(true);
    const messages = store.listConversationMessages(10, payload.conversation.id);
    expect(messages.some((message) => message.content.includes("Entendimento completo"))).toBe(true);
    store.deleteConversation(payload.conversation.id);
    store.deleteConversation(origin.id);
  });

  test("brainstorm continua no assunto e não abre canvas", async () => {
    if (!cookie) cookie = await login();
    const conversation = store.createConversation(store.activeWorkspace()?.id ?? 1, "Brainstorm travado");
    store.updateConversation(conversation.id, { kind: "brainstorm" });
    store.addConversationMessage({
      conversationId: conversation.id,
      role: "user",
      content: "quero discutir a experiência de onboarding",
      mode: "text",
    });
    const response = await fetch(`${base}/api/command`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        text: "configurar provedores e abrir o configurador",
        conversationId: conversation.id,
      }),
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { intent: string; actions: unknown[] };
    expect(payload.intent).toBe("brainstorm.chat");
    expect(payload.actions).toEqual([]);
    store.deleteConversation(conversation.id);
  });

  test("v2 prepara documentos e cria thread de revisão", async () => {
    if (!cookie) cookie = await login();
    if (!store.activeWorkspace()) {
      const ws = store.addWorkspace({
        name: "Workspace v2 docs",
        rootUrl: "https://github.com/octocat/Hello-World.git",
        branch: "master",
        path: join(dir, "workspace-v2-docs"),
        status: "ready",
      });
      store.setActiveWorkspace(ws.id);
    }
    const bootstrap = await fetch(`${base}/api/v2/bootstrap`, {
      method: "POST",
      headers: { cookie },
    });
    expect(bootstrap.status).toBe(201);
    const created = (await bootstrap.json()) as { artifacts: Array<{ id: number; path: string }> };
    expect(created.artifacts).toHaveLength(5);
    expect(created.artifacts.map((artifact) => artifact.path)).toContain("product/PRD.md");
    expect(created.artifacts.map((artifact) => artifact.path)).toContain("product/design-system.css");
    const artifactId = created.artifacts[0]!.id;
    const threadResponse = await fetch(`${base}/api/v2/threads`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        artifactId,
        quote: "## Problema",
        startOffset: 0,
        endOffset: 11,
        body: "Vamos detalhar o problema.",
      }),
    });
    expect(threadResponse.status).toBe(201);
    const thread = (await threadResponse.json()) as { thread: { id: number; messages: unknown[] } };
    expect(thread.thread.id).toBeGreaterThan(0);
    const reply = await fetch(`${base}/api/v2/threads/${thread.thread.id}/replies`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ author: "po", body: "Respondendo ao trecho.", quote: "## Problema" }),
    });
    expect(reply.status).toBe(200);
    const list = await fetch(`${base}/api/v2/artifacts/${artifactId}`, { headers: { cookie } });
    const payload = (await list.json()) as { threads: Array<{ id: number }> };
    expect(payload.threads.some((item) => item.id === thread.thread.id)).toBe(true);
    const resolve = await fetch(`${base}/api/v2/threads/${thread.thread.id}/resolve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(resolve.status).toBe(200);
  });

  test("thread v2 recebe anexo convertido em contexto", async () => {
    if (!cookie) cookie = await login();
    if (!store.activeWorkspace()) {
      const ws = store.addWorkspace({
        name: "Workspace v2",
        rootUrl: "https://github.com/octocat/Hello-World.git",
        branch: "master",
        path: join(dir, "workspace-v2"),
        status: "ready",
      });
      store.setActiveWorkspace(ws.id);
    }
    const form = new FormData();
    form.append("phase", "brainstorm");
    form.append("file", new File(["Contexto do anexo sobre o problema."], "contexto.txt", { type: "text/plain" }));
    const upload = await fetch(`${base}/api/attachments`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { attachment: { id: number } };
    const v2 = new V2Store(dir);
    const workspaceId = store.activeWorkspace()?.id ?? 1;
    const target = v2.createArtifact({
      workspaceId,
      path: `product/TEST-ATTACHMENT-${Date.now()}.md`,
      title: "Teste de anexo",
      type: "prd",
      content: "# Teste\n\n## Problema\n",
    });
    const response = await fetch(`${base}/api/v2/threads`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        artifactId: target.id,
        quote: "## Problema",
        body: "Leia o anexo.",
        attachmentIds: [uploaded.attachment.id],
      }),
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { thread: { id: number; attachments: Array<{ markdown: string }> } };
    expect(payload.thread.attachments[0]?.markdown).toContain("Contexto do anexo");
    await fetch(`${base}/api/v2/threads/${payload.thread.id}/resolve`, { method: "POST", headers: { cookie } });
    v2.close();
  });

  test("proposta v2 aplica o diff aprovado no documento", async () => {
    if (!cookie) cookie = await login();
    const v2 = new V2Store(dir);
    const workspaceId = store.activeWorkspace()?.id ?? 1;
    const artifact = v2.createArtifact({
      workspaceId,
      path: `product/TEST-PROPOSAL-${Date.now()}.md`,
      title: "Teste de proposta",
      type: "prd",
      content: "# Teste\n\n## Problema\n\nTexto antigo.\n",
    });
    const thread = v2.createThread({ artifactId: artifact.id, quote: "Texto antigo.", startOffset: 0, endOffset: 13 });
    const proposal = v2.createProposal({
      threadId: thread.id,
      artifactId: artifact.id,
      before: "Texto antigo.",
      after: "Texto novo.",
    });
    const response = await fetch(`${base}/api/v2/proposals/${proposal.id}/approve`, {
      method: "POST",
      headers: { cookie },
    });
    const responseBody = await response.json();
    expect(response.status, JSON.stringify(responseBody)).toBe(200);
    const payload = responseBody as { artifact: { content: string } };
    expect(payload.artifact.content).toContain("Texto novo.");
    expect(payload.artifact.content).not.toContain("Texto antigo.");
    v2.close();
  });

  test("documento de produto pode ser editado e lido", async () => {
    if (!cookie) cookie = await login();
    const conversation = store.createConversation(store.activeWorkspace()?.id ?? 1, "Documento editável");
    const saved = await fetch(`${base}/api/conversations/${conversation.id}/brief`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        sections: {
          productName: "Pêquáb",
          summary: "Plataforma de mobilidade",
          rules: "Menores só acompanhados por responsável.",
        },
      }),
    });
    expect(saved.status).toBe(200);
    const read = await fetch(`${base}/api/conversations/${conversation.id}/brief`, { headers: { cookie } });
    expect(read.status).toBe(200);
    const payload = (await read.json()) as { brief: Record<string, string> };
    expect(payload.brief.productName).toBe("Pêquáb");
    expect(payload.brief.rules).toContain("Menores");
    store.deleteConversation(conversation.id);
  });

  test("brainstorm mantém o papel PM mesmo com conteúdo de segurança", async () => {
    if (!cookie) cookie = await login();
    const response = await fetch(`${base}/api/conversation`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        user: "especificação de segurança, credenciais e OWASP para o produto",
        assistant: "Vamos explorar o produto.",
        mode: "text",
        intent: "brainstorm.chat",
      }),
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      conversation: { id: number; kind: string; agentRole: string };
    };
    expect(payload.conversation.kind).toBe("brainstorm");
    expect(payload.conversation.agentRole).toBe("pm");
    store.deleteConversation(payload.conversation.id);
  });

  test("fala de voz é persistida e correção é consolidada", async () => {
    if (!cookie) cookie = await login();
    const response = await fetch(`${base}/api/conversation`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        user: "quero isso ou melhor quero aquilo",
        assistant: "Entendi: quero aquilo.",
        mode: "voice",
        intent: "llm.fallback",
      }),
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      conversation: { id: number; title: string; agentRole: string; kind: string };
      messages: Array<{ role: string; agentRole: string; mode: string; content: string }>;
      consolidation: { final: string } | null;
    };
    expect(payload.conversation.title).toContain("quero isso");
    expect(payload.conversation.kind).toBe("brainstorm");
    expect(payload.conversation.agentRole).toBe("pm");
    expect(payload.messages.find((message) => message.role === "assistant")?.agentRole).toBe("pm");
    expect(payload.consolidation?.final).toBe("quero aquilo");
    expect(payload.messages.some((message) => message.role === "user" && message.mode === "voice")).toBe(
      true,
    );
    expect(payload.messages.some((message) => message.role === "decision")).toBe(true);
  });

  test("primeira mensagem operacional define conversa de trabalho", async () => {
    const created = await fetch(`${base}/api/conversations`, {
      method: "POST",
      headers: { cookie },
    });
    const conversation = ((await created.json()) as { conversation: { id: number } }).conversation;
    const response = await fetch(`${base}/api/conversation`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        conversationId: conversation.id,
        user: "mostre o diff",
        assistant: "Mostrando.",
        mode: "text",
      }),
    });
    const payload = (await response.json()) as { conversation: { kind: string } };
    expect(payload.conversation.kind).toBe("task");
    await fetch(`${base}/api/conversations/${conversation.id}/resolve`, {
      method: "POST",
      headers: { cookie },
    });
  });

  test("catálogo de papéis identifica PM, DBA e especialistas", async () => {
    const response = await fetch(`${base}/api/roles`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { roles: Array<{ id: string; prefix: string; mission: string }> };
    expect(payload.roles.some((role) => role.prefix === "PM")).toBe(true);
    expect(payload.roles.some((role) => role.prefix === "DBA")).toBe(true);
    expect(payload.roles.every((role) => role.mission.length > 10)).toBe(true);
  });

  test("conversas por workspace indicam trabalho e são removidas ao resolver", async () => {
    const created = await fetch(`${base}/api/conversations`, {
      method: "POST",
      headers: { cookie },
    });
    expect(created.status).toBe(201);
    const conversation = ((await created.json()) as { conversation: { id: number } }).conversation;
    const working = await fetch(`${base}/api/conversations/${conversation.id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status: "working" }),
    });
    expect(working.status).toBe(200);
    const detail = await fetch(`${base}/api/conversations/${conversation.id}`, { headers: { cookie } });
    const detailPayload = (await detail.json()) as { conversation: { status: string } };
    expect(detailPayload.conversation.status).toBe("working");
    const resolved = await fetch(`${base}/api/conversations/${conversation.id}/resolve`, {
      method: "POST",
      headers: { cookie },
    });
    expect(resolved.status).toBe(200);
    const list = await fetch(`${base}/api/conversations`, { headers: { cookie } });
    const listPayload = (await list.json()) as { conversations: Array<{ id: number }> };
    expect(listPayload.conversations.some((item) => item.id === conversation.id)).toBe(false);
  });

  test("conversa vira ticket, vira PR e resolve quando a tarefa termina", async () => {
    const created = await fetch(`${base}/api/conversations`, {
      method: "POST",
      headers: { cookie },
    });
    const conversation = ((await created.json()) as { conversation: { id: number } }).conversation;
    const taskResponse = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Ajustar schema", conversationId: conversation.id }),
    });
    expect(taskResponse.status).toBe(201);
    const task = ((await taskResponse.json()) as { task: { id: number; conversationId: number } }).task;
    expect(task.conversationId).toBe(conversation.id);
    const afterTicket = await fetch(`${base}/api/conversations/${conversation.id}`, { headers: { cookie } });
    const ticketPayload = (await afterTicket.json()) as {
      conversation: { status: string; ticketId: number };
    };
    expect(ticketPayload.conversation.status).toBe("ticket");
    expect(ticketPayload.conversation.ticketId).toBe(task.id);

    const prTask = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        title: "Ajustar schema com PR",
        conversationId: conversation.id,
        prUrl: "https://github.com/teintinu/fred/pull/49",
      }),
    });
    expect(prTask.status).toBe(201);
    const prTaskId = ((await prTask.json()) as { task: { id: number } }).task.id;
    const afterPr = await fetch(`${base}/api/conversations/${conversation.id}`, { headers: { cookie } });
    const prPayload = (await afterPr.json()) as { conversation: { status: string; prUrl: string } };
    expect(prPayload.conversation.status).toBe("pr");
    expect(prPayload.conversation.prUrl).toContain("pull/49");

    await fetch(`${base}/api/tasks/${task.id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status: "done" }),
    });
    const gone = await fetch(`${base}/api/conversations/${conversation.id}`, { headers: { cookie } });
    expect(gone.status).toBe(404);
    await fetch(`${base}/api/tasks/${task.id}`, { method: "DELETE", headers: { cookie } });
    await fetch(`${base}/api/tasks/${prTaskId}`, { method: "DELETE", headers: { cookie } });
  });

  test("conversa resolve sozinha quando o PO encerra", async () => {
    const created = await fetch(`${base}/api/conversations`, {
      method: "POST",
      headers: { cookie },
    });
    const conversation = ((await created.json()) as { conversation: { id: number } }).conversation;
    const response = await fetch(`${base}/api/conversation`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        conversationId: conversation.id,
        user: "pode encerrar a conversa",
        assistant: "Encerrando.",
        mode: "text",
      }),
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { resolved: boolean };
    expect(payload.resolved).toBe(true);
    const gone = await fetch(`${base}/api/conversations/${conversation.id}`, { headers: { cookie } });
    expect(gone.status).toBe(404);
  });

  test("anotação rápida cria e continua um brainstorm", async () => {
    const first = await fetch(`${base}/api/command`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: "anotar no workspace Workspace de teste: primeira ideia" }),
    });
    expect(first.status).toBe(200);
    const start = (await first.json()) as { intent: string; reply: string; speech: string };
    expect(start.intent).toBe("brainstorm.start");
    expect(start.reply).toContain("Entendi");
    expect(start.reply).toContain("primeira ideia");
    expect(start.speech).toContain("Entendi");

    const second = await fetch(`${base}/api/command`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: "anotar no workspace Workspace de teste: segunda ideia" }),
    });
    const note = (await second.json()) as { intent: string; reply: string };
    expect(note.intent).toBe("brainstorm.note");
    expect(note.reply).toContain("Anotei");

    const list = await fetch(`${base}/api/brainstorms`, { headers: { cookie } });
    const payload = (await list.json()) as { sessions: Array<{ id: number; noteCount: number }> };
    expect(payload.sessions[0]?.noteCount).toBe(2);
  });

  test("programação de LLM inválida é recusada", async () => {
    const response = await fetch(`${base}/api/llm-schedule`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ schedule: { version: 2 } }),
    });
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { code: string };
    expect(payload.code).toBe("INVALID_SCHEDULE");
  });

  test("tarefa concluída atualiza o kanban", async () => {
    const created = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ title: "Tarefa de teste", repo: "fred" }),
    });
    expect(created.status).toBe(201);
    const task = ((await created.json()) as {
      task: { id: number; workspaceId: number; workspaceName: string };
    }).task;
    expect(task.workspaceId).toBeGreaterThan(0);
    expect(task.workspaceName).toBe("Workspace de teste");
    const updated = await fetch(`${base}/api/tasks/${task.id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ status: "done" }),
    });
    expect(updated.status).toBe(200);
    const payload = (await updated.json()) as { task: { status: string } };
    expect(payload.task.status).toBe("done");
    const removed = await fetch(`${base}/api/tasks/${task.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
  });

  test("JSON dinâmico mascara chaves e esconde Laya interno", async () => {
    await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ values: { DEEPSEEK_API_KEY: "test-dynamic-secret" } }),
    });
    const response = await fetch(`${base}/api/config/json`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { json: Record<string, string> };
    expect(payload.json.DEEPSEEK_API_KEY).toBe("***");
    expect(payload.json.LAYA_URL).toBeUndefined();
    expect(payload.json.GITHUB_OAUTH_CLIENT_SECRET).toBe("");
    const proxy = await fetch(`${base}/api/laya/proxy`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ path: "/health" }),
    });
    expect([409, 502]).toContain(proxy.status);
  });

  test("OAuth configurado desliga o código de acesso", async () => {
    const save = await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        values: {
          GITHUB_OAUTH_CLIENT_ID: "test-client",
          GITHUB_OAUTH_CLIENT_SECRET: "test-secret",
          GITHUB_OAUTH_CALLBACK_URL: "https://fred.example/auth/github/callback",
        },
      }),
    });
    expect(save.status).toBe(200);
    const auth = await fetch(`${base}/api/auth`);
    const authPayload = (await auth.json()) as {
      accessCode: boolean;
      github: { enabled: boolean; only: boolean };
    };
    expect(authPayload.accessCode).toBe(false);
    expect(authPayload.github.enabled).toBe(true);
    expect(authPayload.github.only).toBe(true);
    const codeLogin = await fetch(`${base}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "teste123" }),
    });
    expect(codeLogin.status).toBe(403);
    const codePayload = (await codeLogin.json()) as { code: string };
    expect(codePayload.code).toBe("GITHUB_ONLY");
  });

  test("SSE /api/live propaga mutação de kanban", async () => {
    const live = await fetch(`${base}/api/live`, { headers: { cookie } });
    expect(live.body).not.toBeNull();
    const reader = live.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let taskId = 0;
    try {
      const created = await fetch(`${base}/api/tasks`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ title: "Tarefa ao vivo" }),
      });
      expect(created.status).toBe(201);
      taskId = ((await created.json()) as { task: { id: number } }).task.id;
      const deadline = Date.now() + 2_000;
      while (!text.includes("event: state") && Date.now() < deadline) {
        const outcome = await Promise.race([
          reader.read(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 250)),
        ]);
        if (outcome && "value" in outcome && outcome.value) {
          text += decoder.decode(outcome.value);
        }
      }
      expect(text).toContain("event: state");
      expect(text).toContain("kanban");
    } finally {
      await reader.cancel();
      if (taskId) {
        await fetch(`${base}/api/tasks/${taskId}`, { method: "DELETE", headers: { cookie } });
      }
    }
  });

  test("pendências ordenam tarefas e concluem a atual", async () => {
    const created = await fetch(`${base}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        title: "Tarefa pendente",
        prUrl: "https://github.com/teintinu/fred/pull/49",
      }),
    });
    expect(created.status).toBe(201);
    const task = ((await created.json()) as { task: { id: number; prUrl: string } }).task;
    expect(task.prUrl).toBe("https://github.com/teintinu/fred/pull/49");
    const pending = await fetch(`${base}/api/pending`, {
      method: "POST",
      headers: { cookie },
    });
    const payload = (await pending.json()) as {
      current: { task: { id: number } } | null;
      queue: Array<{ task: { id: number } }>;
    };
    expect(payload.current?.task.id).toBe(task.id);
    expect(payload.queue.some((item) => item.task.id === task.id)).toBe(true);
    const complete = await fetch(`${base}/api/pending/complete`, {
      method: "POST",
      headers: { cookie },
    });
    expect(complete.status).toBe(200);
    const after = (await complete.json()) as { current: { task: { id: number } } | null };
    expect(after.current?.task.id).not.toBe(task.id);
  });

  test("JSON de provedores inválido é recusado sem gravar", async () => {
    const response = await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ values: { LLM_PROVIDER_KEYS_JSON: "{invalido" } }),
    });
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { code: string };
    expect(payload.code).toBe("INVALID_CONFIG");
  });

  test("protótipo é gerado localmente, servido com sandbox e removido", async () => {
    const generate = await fetch(`${base}/api/prototypes/generate`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ prompt: "Painel de aprovação do PO", attachmentIds: [] }),
    });
    expect(generate.status).toBe(201);
    const payload = (await generate.json()) as {
      prototype: { id: number; source: string; url: string };
      note: string;
    };
    expect(payload.prototype.source).toBe("local");
    expect(payload.note).toContain("local");

    const content = await fetch(`${base}${payload.prototype.url}`, { headers: { cookie } });
    expect(content.status).toBe(200);
    expect(content.headers.get("content-security-policy")).toContain("default-src 'none'");
    const html = await content.text();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Painel de aprovação do PO");

    const removed = await fetch(`${base}/api/prototypes/${payload.prototype.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
  });

  test("configurador mascara segredos e aplica a chave DeepSeek", async () => {
    const viewResponse = await fetch(`${base}/api/config`, { headers: { cookie } });
    expect(viewResponse.status).toBe(200);
    const view = (await viewResponse.json()) as {
      fields: unknown[];
      configured: Record<string, boolean>;
      values: Record<string, string>;
    };
    expect(view.fields.length).toBeGreaterThan(10);
    expect(view.values.DEEPSEEK_API_KEY).toBe("");

    const put = await fetch(`${base}/api/config`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        values: {
          DEEPSEEK_API_KEY: "sk-test-secret-123",
          DEEPSEEK_MODEL: "deepseek-reasoner",
          FRED_STT_PROVIDER: "browser",
        },
      }),
    });
    expect(put.status).toBe(200);
    const payload = (await put.json()) as {
      configured: Record<string, boolean>;
      catalog: { llm: Array<{ id: string; available: boolean }> };
    };
    expect(payload.configured.DEEPSEEK_API_KEY).toBe(true);
    expect(payload.catalog.llm.find((item) => item.id === "deepseek")?.available).toBe(true);
    expect(JSON.stringify(payload)).not.toContain("sk-test-secret-123");
  });

  test("anexos aceitam texto, listam, servem conteúdo e removem", async () => {
    const form = new FormData();
    form.append("file", new File(["conteudo de teste do briefing"], "briefing.txt", { type: "text/plain" }));
    form.append("phase", "brainstorm");
    const upload = await fetch(`${base}/api/attachments`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { attachment: { id: number; name: string } };
    expect(uploaded.attachment.name).toBe("briefing.txt");

    const list = await fetch(`${base}/api/attachments`, { headers: { cookie } });
    const payload = (await list.json()) as { attachments: Array<{ id: number; excerpt: string }> };
    expect(payload.attachments.some((item) => item.id === uploaded.attachment.id)).toBe(true);

    const content = await fetch(`${base}/api/attachments/${uploaded.attachment.id}/content`, {
      headers: { cookie },
    });
    expect(content.status).toBe(200);
    expect(await content.text()).toContain("conteudo de teste");

    const removed = await fetch(`${base}/api/attachments/${uploaded.attachment.id}`, {
      method: "DELETE",
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
  });

  test("cascata devolve configuração e recusa STT no navegador", async () => {
    const config = await fetch(`${base}/api/voice/config`, { headers: { cookie } });
    expect(config.status).toBe(200);
    const payload = (await config.json()) as { mode: string; holdToTalk: boolean };
    expect(payload.mode).toBe("cascade");
    expect(payload.holdToTalk).toBe(true);

    const form = new FormData();
    form.append("audio", new File(["audio"], "fala.webm", { type: "audio/webm" }));
    form.append("provider", "browser");
    const stt = await fetch(`${base}/api/voice/stt`, { method: "POST", headers: { cookie }, body: form });
    expect(stt.status).toBe(409);

    const tts = await fetch(`${base}/api/voice/tts`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: "teste", provider: "browser" }),
    });
    expect(tts.status).toBe(409);
  });});
