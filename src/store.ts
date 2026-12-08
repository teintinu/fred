import { Database } from "bun:sqlite";
import { join } from "node:path";

export interface Workspace {
  id: number;
  name: string;
  url: string;
  path: string;
  branch: string;
  active: number;
  createdAt: string;
}

export interface Session {
  id: number;
  workspaceId: number;
  type: string;
  title: string;
  status: "idle" | "working" | "error" | "closed";
  branch: string;
  worktreePath: string;
  dshSessionId: string;
  runId: string;
  response: string;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: number;
  sessionId: number;
  targetKind: "file" | "response";
  path: string;
  quote: string;
  summary: string;
  body: string;
  sentAt: string;
  createdAt: string;
}

export class Store {
  readonly db: Database;

  constructor(dataDir: string) {
    this.db = new Database(join(dataDir, "fred-coordinator.db"), { create: true, strict: true });
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        path TEXT NOT NULL,
        branch TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        branch TEXT NOT NULL,
        worktree_path TEXT NOT NULL,
        dsh_session_id TEXT NOT NULL,
        run_id TEXT NOT NULL DEFAULT '',
        response TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_workspace ON sessions(workspace_id);
      CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        target_kind TEXT NOT NULL DEFAULT 'file',
        path TEXT NOT NULL DEFAULT '',
        quote TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        sent_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_comments_session ON comments(session_id);
      CREATE TABLE IF NOT EXISTS connections (
        kind TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        login TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  addWorkspace(input: { name: string; url: string; path: string; branch: string }): Workspace {
    const now = new Date().toISOString();
    const result = this.db
      .query("INSERT INTO workspaces (name, url, path, branch, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(input.name, input.url, input.path, input.branch, now);
    if (!this.activeWorkspace()) this.setActiveWorkspace(Number(result.lastInsertRowid));
    return this.getWorkspace(Number(result.lastInsertRowid))!;
  }

  getWorkspace(id: number): Workspace | null {
    return (
      this.db
        .query<Workspace, [number]>(
          `SELECT id, name, url, path, branch, active, created_at AS createdAt FROM workspaces WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listWorkspaces(): Workspace[] {
    return this.db
      .query<Workspace, []>(`SELECT id, name, url, path, branch, active, created_at AS createdAt FROM workspaces ORDER BY id ASC`)
      .all();
  }

  activeWorkspace(): Workspace | null {
    return (
      this.db
        .query<Workspace, []>(
          `SELECT id, name, url, path, branch, active, created_at AS createdAt FROM workspaces WHERE active = 1 ORDER BY id DESC LIMIT 1`,
        )
        .get() ?? null
    );
  }

  setActiveWorkspace(id: number): void {
    this.db.query("UPDATE workspaces SET active = 0").run();
    this.db.query("UPDATE workspaces SET active = 1 WHERE id = ?").run(id);
  }

  removeWorkspace(id: number): void {
    this.db.query("DELETE FROM comments WHERE session_id IN (SELECT id FROM sessions WHERE workspace_id = ?)").run(id);
    this.db.query("DELETE FROM sessions WHERE workspace_id = ?").run(id);
    this.db.query("DELETE FROM workspaces WHERE id = ?").run(id);
    if (!this.activeWorkspace()) {
      const first = this.listWorkspaces()[0];
      if (first) this.setActiveWorkspace(first.id);
    }
  }

  createSession(input: {
    workspaceId: number;
    type: string;
    title: string;
    branch: string;
    worktreePath: string;
    dshSessionId: string;
  }): Session {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO sessions (workspace_id, type, title, branch, worktree_path, dsh_session_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.workspaceId, input.type, input.title, input.branch, input.worktreePath, input.dshSessionId, now, now);
    return this.getSession(Number(result.lastInsertRowid))!;
  }

  getSession(id: number): Session | null {
    return (
      this.db
        .query<Session, [number]>(
          `SELECT id, workspace_id AS workspaceId, type, title, status, branch,
                  worktree_path AS worktreePath, dsh_session_id AS dshSessionId,
                  run_id AS runId, response, created_at AS createdAt, updated_at AS updatedAt
           FROM sessions WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listSessions(workspaceId?: number): Session[] {
    const query = workspaceId
      ? this.db.query<Session, [number]>(
          `SELECT id, workspace_id AS workspaceId, type, title, status, branch,
                  worktree_path AS worktreePath, dsh_session_id AS dshSessionId,
                  run_id AS runId, response, created_at AS createdAt, updated_at AS updatedAt
           FROM sessions WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC`,
        )
      : this.db.query<Session, []>(
          `SELECT id, workspace_id AS workspaceId, type, title, status, branch,
                  worktree_path AS worktreePath, dsh_session_id AS dshSessionId,
                  run_id AS runId, response, created_at AS createdAt, updated_at AS updatedAt
           FROM sessions ORDER BY updated_at DESC, id DESC`,
        );
    return workspaceId ? query.all(workspaceId) : query.all();
  }

  updateSession(id: number, input: Partial<Pick<Session, "title" | "status" | "runId" | "response">>): Session | null {
    const current = this.getSession(id);
    if (!current) return null;
    this.db
      .query("UPDATE sessions SET title = ?, status = ?, run_id = ?, response = ?, updated_at = ? WHERE id = ?")
      .run(
        input.title ?? current.title,
        input.status ?? current.status,
        input.runId ?? current.runId,
        input.response ?? current.response,
        new Date().toISOString(),
        id,
      );
    return this.getSession(id);
  }

  deleteSession(id: number): void {
    this.db.query("DELETE FROM comments WHERE session_id = ?").run(id);
    this.db.query("DELETE FROM sessions WHERE id = ?").run(id);
  }

  addComment(input: {
    sessionId: number;
    targetKind: "file" | "response";
    path: string;
    quote: string;
    summary: string;
    body: string;
  }): Comment {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO comments (session_id, target_kind, path, quote, summary, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.sessionId, input.targetKind, input.path, input.quote, input.summary, input.body, now);
    return this.getComment(Number(result.lastInsertRowid))!;
  }

  getComment(id: number): Comment | null {
    return (
      this.db
        .query<Comment, [number]>(
          `SELECT id, session_id AS sessionId, target_kind AS targetKind, path, quote, summary, body,
                  sent_at AS sentAt, created_at AS createdAt
           FROM comments WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listComments(sessionId: number, unsentOnly = false): Comment[] {
    const query = unsentOnly
      ? this.db.query<Comment, [number]>(
          `SELECT id, session_id AS sessionId, target_kind AS targetKind, path, quote, summary, body,
                  sent_at AS sentAt, created_at AS createdAt
           FROM comments WHERE session_id = ? AND sent_at = '' ORDER BY id ASC`,
        )
      : this.db.query<Comment, [number]>(
          `SELECT id, session_id AS sessionId, target_kind AS targetKind, path, quote, summary, body,
                  sent_at AS sentAt, created_at AS createdAt
           FROM comments WHERE session_id = ? ORDER BY id ASC`,
        );
    return query.all(sessionId);
  }

  markCommentsSent(ids: number[]): void {
    if (!ids.length) return;
    const now = new Date().toISOString();
    const statement = this.db.query("UPDATE comments SET sent_at = ? WHERE id = ?");
    for (const id of ids) statement.run(now, id);
  }

  saveConnection(kind: string, value: string, login = ""): void {
    this.db
      .query("INSERT INTO connections (kind, value, login, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(kind) DO UPDATE SET value = excluded.value, login = excluded.login, created_at = excluded.created_at")
      .run(kind, value, login, new Date().toISOString());
  }

  getConnection(kind: string): { value: string; login: string } | null {
    return (
      this.db
        .query<{ value: string; login: string }, [string]>("SELECT value, login FROM connections WHERE kind = ?")
        .get(kind) ?? null
    );
  }

  deleteComment(id: number): void {
    this.db.query("DELETE FROM comments WHERE id = ?").run(id);
  }
}
