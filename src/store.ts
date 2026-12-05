import { Database } from "bun:sqlite";
import { join } from "node:path";

export type FeatureStage =
  | "backlog"
  | "brainstorm"
  | "prototipacao"
  | "arquitetura"
  | "pronto-squad"
  | "desenvolvimento"
  | "homologacao"
  | "producao";

export type TaskStatus = "blocked" | "todo" | "progress" | "review" | "testing" | "done";

export interface Feature {
  id: number;
  title: string;
  summary: string;
  stage: FeatureStage;
  position: number;
  repo: string;
  flag: string;
  updatedAt: string;
}

export interface Task {
  id: number;
  featureId: number;
  title: string;
  role: string;
  repo: string;
  status: TaskStatus;
  prUrl: string;
  worktree: string;
  updatedAt: string;
}

export interface EventRecord {
  id: number;
  at: string;
  kind: string;
  title: string;
  detail: string;
}

export interface VersionRecord {
  id: number;
  tag: string;
  env: "alfa" | "beta" | "producao";
  status: string;
  createdAt: string;
}

export interface AttachmentRecord {
  id: number;
  name: string;
  mime: string;
  size: number;
  phase: string;
  path: string;
  text: string;
  createdAt: string;
}

export interface GeneratedPrototypeRecord {
  id: number;
  title: string;
  prompt: string;
  source: string;
  attachmentIds: string;
  path: string;
  createdAt: string;
}

export interface Snapshot {
  features: Feature[];
  tasks: Task[];
  events: EventRecord[];
  versions: VersionRecord[];
}

const FEATURE_SEED: Array<Omit<Feature, "id" | "position" | "updatedAt">> = [
  {
    title: "Voz em tempo real com palco visual",
    summary:
      "Orbe reativo, comandos de voz e canvas que abre sob demanda sem sair do modo voz.",
    stage: "desenvolvimento",
    repo: "web-frontend",
    flag: "ff.voice-orb",
  },
  {
    title: "Integrações abstratas por fornecedor",
    summary:
      "Ports e adapters para voz, LLM, Git, issues e runtime; troca de fornecedor sem tocar no domínio.",
    stage: "arquitetura",
    repo: "core-sdk",
    flag: "ff.provider-registry",
  },
  {
    title: "Esteira SCRUM com portões de PR",
    summary: "Brainstorm, protótipo, arquitetura, planejamento e execução só avançam com merge do PO.",
    stage: "pronto-squad",
    repo: "root-workspace",
    flag: "ff.scrum-gates",
  },
  {
    title: "Multi-repo com worktrees isoladas",
    summary: "Submodules sob demanda e uma worktree por tarefa, fora da árvore principal.",
    stage: "pronto-squad",
    repo: "backend-api",
    flag: "ff.worktree-pool",
  },
  {
    title: "PWA instalável com modo offline",
    summary: "Instalação na tela inicial, shell offline e atualização visível para o PO.",
    stage: "homologacao",
    repo: "web-frontend",
    flag: "ff.pwa-install",
  },
  {
    title: "Promoção de versões e feature flags",
    summary: "Alfa automática por merge; beta e produção sob comando explícito do PO.",
    stage: "producao",
    repo: "backend-api",
    flag: "ff.release-promote",
  },
  {
    title: "Kanban de dois níveis",
    summary: "Portfólio de features priorizado pelo PO e tarefas técnicas da squad.",
    stage: "desenvolvimento",
    repo: "web-frontend",
    flag: "ff.kanban-levels",
  },
  {
    title: "Agente revisor em threads de PR",
    summary: "Webhook de comentário aciona o agente responsável para responder ou corrigir.",
    stage: "backlog",
    repo: "root-workspace",
    flag: "ff.pr-review-loop",
  },
];

const TASK_SEED: Array<Omit<Task, "id" | "updatedAt">> = [
  {
    featureId: 1,
    title: "Orbe com análise de amplitude do microfone",
    role: "frontend",
    repo: "web-frontend",
    status: "progress",
    prUrl: "https://github.com/teintinu/fred/pull/41",
    worktree: "../.worktrees/web-frontend-issue-41",
  },
  {
    featureId: 1,
    title: "Transcrição em pt-BR com fallback de texto",
    role: "frontend",
    repo: "web-frontend",
    status: "progress",
    prUrl: "https://github.com/teintinu/fred/pull/42",
    worktree: "../.worktrees/web-frontend-issue-42",
  },
  {
    featureId: 2,
    title: "Contratos dos ports de voz e LLM",
    role: "arquiteto",
    repo: "core-sdk",
    status: "review",
    prUrl: "https://github.com/teintinu/fred/pull/37",
    worktree: "../.worktrees/core-sdk-issue-37",
  },
  {
    featureId: 2,
    title: "Adapter Gemini Live com token efêmero",
    role: "backend",
    repo: "backend-api",
    status: "todo",
    prUrl: "",
    worktree: "",
  },
  {
    featureId: 3,
    title: "Validador de merge por fase",
    role: "qa",
    repo: "root-workspace",
    status: "blocked",
    prUrl: "",
    worktree: "",
  },
  {
    featureId: 4,
    title: "Script de spawn de worktree e submodule raso",
    role: "devops",
    repo: "root-workspace",
    status: "todo",
    prUrl: "",
    worktree: "",
  },
  {
    featureId: 5,
    title: "Botão de instalação no painel de ajustes",
    role: "frontend",
    repo: "web-frontend",
    status: "testing",
    prUrl: "https://github.com/teintinu/fred/pull/39",
    worktree: "../.worktrees/web-frontend-issue-39",
  },
  {
    featureId: 7,
    title: "Ordenação persistente do portfólio",
    role: "backend",
    repo: "backend-api",
    status: "done",
    prUrl: "https://github.com/teintinu/fred/pull/31",
    worktree: "",
  },
];

const EVENT_SEED: Array<Pick<EventRecord, "kind" | "title" | "detail">> = [
  {
    kind: "pr",
    title: "PR 42 aberto por frontend",
    detail: "Transcrição em pt-BR com fallback de texto — aguardando revisão do PO.",
  },
  {
    kind: "squad",
    title: "Worker alocado em web-frontend",
    detail: "Worktree ../.worktrees/web-frontend-issue-41 criada a partir da issue 41.",
  },
  {
    kind: "deploy",
    title: "Tag alfa v0.4.0-alpha.3 publicada",
    detail: "Deploy automático em alfa concluído com todas as flags ativas.",
  },
  {
    kind: "merge",
    title: "Arquitetura aprovada",
    detail: "PR 28 recebeu merge do PO; fase de planejamento liberada.",
  },
  {
    kind: "voice",
    title: "Sessão de voz iniciada",
    detail: "Provedor ativo: navegador. Modo voz com palco visual sob demanda.",
  },
];

const VERSION_SEED: Array<Omit<VersionRecord, "id">> = [
  { tag: "v0.4.0-alpha.3", env: "alfa", status: "publicada", createdAt: "2026-12-05T09:12:00Z" },
  { tag: "v0.4.0-beta.1", env: "beta", status: "aguardando PO", createdAt: "2026-12-04T18:40:00Z" },
  { tag: "v0.3.0", env: "producao", status: "estável", createdAt: "2026-11-28T14:05:00Z" },
];

export class Store {
  readonly db: Database;

  constructor(dataDir: string) {
    this.db = new Database(join(dataDir, "fred.db"), { create: true });
    this.db.exec("PRAGMA busy_timeout = 4000;");
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.migrate();
    this.seed();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS features (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        stage TEXT NOT NULL,
        position INTEGER NOT NULL,
        repo TEXT NOT NULL,
        flag TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feature_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        role TEXT NOT NULL,
        repo TEXT NOT NULL,
        status TEXT NOT NULL,
        pr_url TEXT NOT NULL,
        worktree TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tag TEXT NOT NULL,
        env TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        phase TEXT NOT NULL,
        path TEXT NOT NULL,
        text TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS generated_prototypes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        prompt TEXT NOT NULL,
        source TEXT NOT NULL,
        attachment_ids TEXT NOT NULL,
        path TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_features_position ON features(position);
      CREATE INDEX IF NOT EXISTS idx_tasks_feature ON tasks(feature_id);
    `);
  }

  private seed(): void {
    const count = this.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM features").get();
    if ((count?.n ?? 0) > 0) return;

    const now = new Date().toISOString();
    const insertFeature = this.db.prepare(
      `INSERT INTO features (title, summary, stage, position, repo, flag, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    FEATURE_SEED.forEach((feature, index) => {
      insertFeature.run(
        feature.title,
        feature.summary,
        feature.stage,
        index + 1,
        feature.repo,
        feature.flag,
        now,
      );
    });

    const insertTask = this.db.prepare(
      `INSERT INTO tasks (feature_id, title, role, repo, status, pr_url, worktree, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const task of TASK_SEED) {
      insertTask.run(
        task.featureId,
        task.title,
        task.role,
        task.repo,
        task.status,
        task.prUrl,
        task.worktree,
        now,
      );
    }

    const insertEvent = this.db.prepare(
      "INSERT INTO events (at, kind, title, detail) VALUES (?, ?, ?, ?)",
    );
    EVENT_SEED.forEach((event, index) => {
      const at = new Date(Date.parse("2026-12-05T09:12:00Z") - index * 3_600_000).toISOString();
      insertEvent.run(at, event.kind, event.title, event.detail);
    });

    const insertVersion = this.db.prepare(
      "INSERT INTO versions (tag, env, status, created_at) VALUES (?, ?, ?, ?)",
    );
    for (const version of VERSION_SEED) {
      insertVersion.run(version.tag, version.env, version.status, version.createdAt);
    }
  }

  snapshot(): Snapshot {
    return {
      features: this.listFeatures(),
      tasks: this.listTasks(),
      events: this.listEvents(30),
      versions: this.listVersions(),
    };
  }

  listFeatures(): Feature[] {
    return this.db
      .query<Feature, []>(
        `SELECT id, title, summary, stage, position, repo, flag, updated_at AS updatedAt
         FROM features ORDER BY position ASC, id ASC`,
      )
      .all();
  }

  getFeature(id: number): Feature | null {
    return (
      this.db
        .query<Feature, [number]>(
          `SELECT id, title, summary, stage, position, repo, flag, updated_at AS updatedAt
           FROM features WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  findFeatureByText(text: string): Feature | null {
    const needle = text.trim().toLowerCase();
    if (!needle) return null;
    const features = this.listFeatures();
    return (
      features.find((feature) => feature.title.toLowerCase() === needle) ??
      features.find((feature) => feature.title.toLowerCase().includes(needle)) ??
      features.find((feature) => needle.includes(feature.title.toLowerCase())) ??
      null
    );
  }

  moveFeatureToTop(id: number): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db
        .query("UPDATE features SET position = position + 1, updated_at = ? WHERE position < ?")
        .run(now, feature.position);
      this.db.query("UPDATE features SET position = 1, updated_at = ? WHERE id = ?").run(now, id);
    });
    tx();
    this.addEvent(
      "kanban",
      `Feature priorizada: ${feature.title}`,
      "Movida para o topo da fila; o Agente Gerente reescala os workers.",
    );
    return this.getFeature(id);
  }

  setFeatureStage(id: number, stage: FeatureStage): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET stage = ?, updated_at = ? WHERE id = ?")
      .run(stage, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  listTasks(): Task[] {
    return this.db
      .query<Task, []>(
        `SELECT id, feature_id AS featureId, title, role, repo, status,
                pr_url AS prUrl, worktree, updated_at AS updatedAt
         FROM tasks ORDER BY id ASC`,
      )
      .all();
  }

  listEvents(limit = 30): EventRecord[] {
    return this.db
      .query<EventRecord, [number]>(
        "SELECT id, at, kind, title, detail FROM events ORDER BY id DESC LIMIT ?",
      )
      .all(limit);
  }

  addEvent(kind: string, title: string, detail: string): EventRecord {
    const at = new Date().toISOString();
    const result = this.db
      .query("INSERT INTO events (at, kind, title, detail) VALUES (?, ?, ?, ?)")
      .run(at, kind, title, detail);
    return { id: Number(result.lastInsertRowid), at, kind, title, detail };
  }

  listVersions(): VersionRecord[] {
    return this.db
      .query<VersionRecord, []>(
        `SELECT id, tag, env, status, created_at AS createdAt
         FROM versions ORDER BY created_at DESC`,
      )
      .all();
  }

  promoteVersion(tag: string, env: "beta" | "producao"): VersionRecord | null {
    const existing = this.db
      .query<VersionRecord, [string, string]>(
        `SELECT id, tag, env, status, created_at AS createdAt FROM versions WHERE tag = ? AND env = ?`,
      )
      .get(tag, env);
    if (existing) return existing;
    const now = new Date().toISOString();
    const status = env === "producao" ? "aguardando aprovação do PO" : "aguardando aprovação do PO";
    const result = this.db
      .query("INSERT INTO versions (tag, env, status, created_at) VALUES (?, ?, ?, ?)")
      .run(tag, env, status, now);
    this.addEvent(
      "deploy",
      `Promoção solicitada: ${tag} para ${env}`,
      "Artefato imutável reservado; deploy manual aguarda aprovação explícita do PO.",
    );
    return {
      id: Number(result.lastInsertRowid),
      tag,
      env,
      status,
      createdAt: now,
    };
  }

  addAttachment(input: Omit<AttachmentRecord, "id" | "createdAt">): AttachmentRecord {
    const createdAt = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO attachments (name, mime, size, phase, path, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.name, input.mime, input.size, input.phase, input.path, input.text, createdAt);
    return { ...input, id: Number(result.lastInsertRowid), createdAt };
  }

  listAttachments(phase?: string): AttachmentRecord[] {
    const sql = `SELECT id, name, mime, size, phase, path, text, created_at AS createdAt
                 FROM attachments ${phase ? "WHERE phase = ?" : ""} ORDER BY id DESC`;
    return phase
      ? this.db.query<AttachmentRecord, [string]>(sql).all(phase)
      : this.db.query<AttachmentRecord, []>(sql).all();
  }

  getAttachment(id: number): AttachmentRecord | null {
    return (
      this.db
        .query<AttachmentRecord, [number]>(
          `SELECT id, name, mime, size, phase, path, text, created_at AS createdAt
           FROM attachments WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  deleteAttachment(id: number): void {
    this.db.query("DELETE FROM attachments WHERE id = ?").run(id);
  }

  addGeneratedPrototype(
    input: Omit<GeneratedPrototypeRecord, "id" | "createdAt">,
  ): GeneratedPrototypeRecord {
    const createdAt = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO generated_prototypes (title, prompt, source, attachment_ids, path, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.title, input.prompt, input.source, input.attachmentIds, input.path, createdAt);
    return { ...input, id: Number(result.lastInsertRowid), createdAt };
  }

  listGeneratedPrototypes(): GeneratedPrototypeRecord[] {
    return this.db
      .query<GeneratedPrototypeRecord, []>(
        `SELECT id, title, prompt, source, attachment_ids AS attachmentIds, path,
                created_at AS createdAt
         FROM generated_prototypes ORDER BY id DESC`,
      )
      .all();
  }

  getGeneratedPrototype(id: number): GeneratedPrototypeRecord | null {
    return (
      this.db
        .query<GeneratedPrototypeRecord, [number]>(
          `SELECT id, title, prompt, source, attachment_ids AS attachmentIds, path,
                  created_at AS createdAt
           FROM generated_prototypes WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  deleteGeneratedPrototype(id: number): void {
    this.db.query("DELETE FROM generated_prototypes WHERE id = ?").run(id);
  }

  getSetting(key: string): string | null {
    const row = this.db
      .query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?")
      .get(key);
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db
      .query(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, value, new Date().toISOString());
  }

  close(): void {
    this.db.close();
  }
}
