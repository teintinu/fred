import { Database } from "bun:sqlite";
import { join } from "node:path";

export interface V2Artifact {
  id: number;
  workspaceId: number;
  path: string;
  title: string;
  type: string;
  content: string;
  status: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface V2Thread {
  id: number;
  artifactId: number;
  quote: string;
  startOffset: number;
  endOffset: number;
  status: "open" | "waiting_po" | "waiting_pm" | "resolved";
  createdAt: string;
  updatedAt: string;
}

export interface V2Message {
  id: number;
  threadId: number;
  author: "po" | "pm";
  body: string;
  quote: string;
  createdAt: string;
}

export interface V2WorkItem {
  id: number;
  workspaceId: number;
  artifactId: number;
  threadId: number;
  kind: string;
  title: string;
  assigned: "po" | "pm";
  status: "queued" | "running" | "done" | "rejected" | "canceled";
  priority: number;
  dependsOn: number[];
  createdAt: string;
  updatedAt: string;
}

export interface V2Proposal {
  id: number;
  threadId: number;
  artifactId: number;
  before: string;
  after: string;
  status: "open" | "approved" | "rejected";
  createdAt: string;
}

export interface V2Attachment {
  id: number;
  threadId: number;
  sourceId: number;
  filename: string;
  mime: string;
  markdown: string;
  createdAt: string;
}

export class V2Store {
  readonly db: Database;

  constructor(dataDir: string) {
    this.db = new Database(join(dataDir, "fred-v2.db"), { create: true, strict: true });
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS v2_artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        path TEXT NOT NULL,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft',
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_v2_artifacts_workspace_path ON v2_artifacts(workspace_id, path);
      CREATE TABLE IF NOT EXISTS v2_threads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        artifact_id INTEGER NOT NULL,
        quote TEXT NOT NULL DEFAULT '',
        start_offset INTEGER NOT NULL DEFAULT 0,
        end_offset INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_v2_threads_artifact ON v2_threads(artifact_id);
      CREATE TABLE IF NOT EXISTS v2_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id INTEGER NOT NULL,
        author TEXT NOT NULL,
        body TEXT NOT NULL,
        quote TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_v2_messages_thread ON v2_messages(thread_id);
      CREATE TABLE IF NOT EXISTS v2_work_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        artifact_id INTEGER NOT NULL DEFAULT 0,
        thread_id INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        assigned TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        priority INTEGER NOT NULL DEFAULT 50,
        depends_on TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_v2_work_items_queue ON v2_work_items(assigned, status, priority);
      CREATE TABLE IF NOT EXISTS v2_proposals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id INTEGER NOT NULL,
        artifact_id INTEGER NOT NULL,
        before TEXT NOT NULL,
        after TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_v2_proposals_thread ON v2_proposals(thread_id);
      CREATE TABLE IF NOT EXISTS v2_attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id INTEGER NOT NULL,
        source_id INTEGER NOT NULL DEFAULT 0,
        filename TEXT NOT NULL,
        mime TEXT NOT NULL,
        markdown TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    const attachmentColumns = (this.db.query("PRAGMA table_info(v2_attachments)").all() as Array<{ name: string }>).map(
      (column) => column.name,
    );
    if (!attachmentColumns.includes("source_id")) {
      this.db.exec("ALTER TABLE v2_attachments ADD COLUMN source_id INTEGER NOT NULL DEFAULT 0;");
    }
    const messageColumns = (this.db.query("PRAGMA table_info(v2_messages)").all() as Array<{ name: string }>).map(
      (column) => column.name,
    );
    if (!messageColumns.includes("quote")) {
      this.db.exec("ALTER TABLE v2_messages ADD COLUMN quote TEXT NOT NULL DEFAULT '';");
    }
  }

  close(): void {
    this.db.close();
  }

  createArtifact(input: { workspaceId: number; path: string; title: string; type: string; content: string }): V2Artifact {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO v2_artifacts (workspace_id, path, title, type, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.workspaceId, input.path, input.title, input.type, input.content, now, now);
    return this.getArtifact(Number(result.lastInsertRowid))!;
  }

  getArtifact(id: number): V2Artifact | null {
    return (
      this.db
        .query<V2Artifact, [number]>(
          `SELECT id, workspace_id AS workspaceId, path, title, type, content, status, version,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM v2_artifacts WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  findArtifact(workspaceId: number, path: string): V2Artifact | null {
    return (
      this.db
        .query<V2Artifact, [number, string]>(
          `SELECT id, workspace_id AS workspaceId, path, title, type, content, status, version,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM v2_artifacts WHERE workspace_id = ? AND path = ?`,
        )
        .get(workspaceId, path) ?? null
    );
  }

  listArtifacts(workspaceId: number): V2Artifact[] {
    return this.db
      .query<V2Artifact, [number]>(
        `SELECT id, workspace_id AS workspaceId, path, title, type, content, status, version,
                created_at AS createdAt, updated_at AS updatedAt
         FROM v2_artifacts WHERE workspace_id = ? ORDER BY path ASC, id ASC`,
      )
      .all(workspaceId);
  }

  deleteArtifact(id: number): void {
    this.db.query("DELETE FROM v2_artifacts WHERE id = ?").run(id);
  }

  updateArtifactContent(id: number, content: string): V2Artifact | null {
    const now = new Date().toISOString();
    this.db
      .query("UPDATE v2_artifacts SET content = ?, version = version + 1, updated_at = ? WHERE id = ?")
      .run(content, now, id);
    return this.getArtifact(id);
  }

  createThread(input: { artifactId: number; quote: string; startOffset: number; endOffset: number }): V2Thread {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO v2_threads (artifact_id, quote, start_offset, end_offset, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.artifactId, input.quote, input.startOffset, input.endOffset, now, now);
    return this.getThread(Number(result.lastInsertRowid))!;
  }

  getThread(id: number): V2Thread | null {
    return (
      this.db
        .query<V2Thread, [number]>(
          `SELECT id, artifact_id AS artifactId, quote, start_offset AS startOffset, end_offset AS endOffset,
                  status, created_at AS createdAt, updated_at AS updatedAt
           FROM v2_threads WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listThreads(artifactId: number): V2Thread[] {
    return this.db
      .query<V2Thread, [number]>(
        `SELECT id, artifact_id AS artifactId, quote, start_offset AS startOffset, end_offset AS endOffset,
                status, created_at AS createdAt, updated_at AS updatedAt
         FROM v2_threads WHERE artifact_id = ? AND status != 'resolved' ORDER BY id ASC`,
      )
      .all(artifactId);
  }

  updateThreadStatus(id: number, status: V2Thread["status"]): void {
    this.db
      .query("UPDATE v2_threads SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, new Date().toISOString(), id);
  }

  addMessage(threadId: number, author: "po" | "pm", body: string, quote = ""): V2Message {
    const now = new Date().toISOString();
    const result = this.db
      .query("INSERT INTO v2_messages (thread_id, author, body, quote, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(threadId, author, body, quote, now);
    return this.getMessage(Number(result.lastInsertRowid))!;
  }

  getMessage(id: number): V2Message | null {
    return (
      this.db
        .query<V2Message, [number]>(
          `SELECT id, thread_id AS threadId, author, body, quote, created_at AS createdAt
           FROM v2_messages WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listMessages(threadId: number): V2Message[] {
    return this.db
      .query<V2Message, [number]>(
        `SELECT id, thread_id AS threadId, author, body, quote, created_at AS createdAt
         FROM v2_messages WHERE thread_id = ? ORDER BY id ASC`,
      )
      .all(threadId);
  }

  createWorkItem(input: {
    workspaceId: number;
    artifactId?: number;
    threadId?: number;
    kind: string;
    title: string;
    assigned: "po" | "pm";
    priority?: number;
    dependsOn?: number[];
  }): V2WorkItem {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO v2_work_items (workspace_id, artifact_id, thread_id, kind, title, assigned, priority, depends_on, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.workspaceId,
        input.artifactId ?? 0,
        input.threadId ?? 0,
        input.kind,
        input.title,
        input.assigned,
        input.priority ?? 50,
        JSON.stringify(input.dependsOn ?? []),
        now,
        now,
      );
    return this.getWorkItem(Number(result.lastInsertRowid))!;
  }

  getWorkItem(id: number): V2WorkItem | null {
    const row = this.db
      .query<
        Omit<V2WorkItem, "dependsOn"> & { dependsOn: string },
        [number]
      >(
        `SELECT id, workspace_id AS workspaceId, artifact_id AS artifactId, thread_id AS threadId,
                kind, title, assigned, status, priority, depends_on AS dependsOn,
                created_at AS createdAt, updated_at AS updatedAt
         FROM v2_work_items WHERE id = ?`,
      )
      .get(id);
    if (!row) return null;
    return { ...row, dependsOn: JSON.parse(row.dependsOn) as number[] };
  }

  listWorkItems(workspaceId: number, assigned?: "po" | "pm"): V2WorkItem[] {
    const rows = this.db
      .query<
        Omit<V2WorkItem, "dependsOn"> & { dependsOn: string },
        [number]
      >(
        `SELECT id, workspace_id AS workspaceId, artifact_id AS artifactId, thread_id AS threadId,
                kind, title, assigned, status, priority, depends_on AS dependsOn,
                created_at AS createdAt, updated_at AS updatedAt
         FROM v2_work_items WHERE workspace_id = ? ORDER BY priority ASC, id ASC`,
      )
      .all(workspaceId);
    const items = rows.map((row) => ({ ...row, dependsOn: JSON.parse(row.dependsOn) as number[] }));
    return assigned ? items.filter((item) => item.assigned === assigned) : items;
  }

  updateWorkItem(id: number, input: { status?: V2WorkItem["status"]; priority?: number; assigned?: "po" | "pm" }): V2WorkItem | null {
    const now = new Date().toISOString();
    const item = this.getWorkItem(id);
    if (!item) return null;
    this.db
      .query("UPDATE v2_work_items SET status = ?, priority = ?, assigned = ?, updated_at = ? WHERE id = ?")
      .run(input.status ?? item.status, input.priority ?? item.priority, input.assigned ?? item.assigned, now, id);
    return this.getWorkItem(id);
  }

  addAttachment(input: {
    threadId: number;
    sourceId?: number;
    filename: string;
    mime: string;
    markdown: string;
  }): V2Attachment {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        "INSERT INTO v2_attachments (thread_id, source_id, filename, mime, markdown, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(input.threadId, input.sourceId ?? 0, input.filename, input.mime, input.markdown, now);
    return this.db
      .query<V2Attachment, [number]>(
        `SELECT id, thread_id AS threadId, source_id AS sourceId, filename, mime, markdown, created_at AS createdAt
         FROM v2_attachments WHERE id = ?`,
      )
      .get(Number(result.lastInsertRowid))!;
  }

  createProposal(input: { threadId: number; artifactId: number; before: string; after: string }): V2Proposal {
    const result = this.db
      .query(
        "INSERT INTO v2_proposals (thread_id, artifact_id, before, after, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(input.threadId, input.artifactId, input.before, input.after, new Date().toISOString());
    return this.db
      .query<V2Proposal, [number]>(
        `SELECT id, thread_id AS threadId, artifact_id AS artifactId, before, after, status, created_at AS createdAt
         FROM v2_proposals WHERE id = ?`,
      )
      .get(Number(result.lastInsertRowid))!;
  }

  getProposal(id: number): V2Proposal | null {
    return (
      this.db
        .query<V2Proposal, [number]>(
          `SELECT id, thread_id AS threadId, artifact_id AS artifactId, before, after, status, created_at AS createdAt
           FROM v2_proposals WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listProposals(threadId: number): V2Proposal[] {
    return this.db
      .query<V2Proposal, [number]>(
        `SELECT id, thread_id AS threadId, artifact_id AS artifactId, before, after, status, created_at AS createdAt
         FROM v2_proposals WHERE thread_id = ? ORDER BY id ASC`,
      )
      .all(threadId);
  }

  updateProposalStatus(id: number, status: V2Proposal["status"]): void {
    this.db.query("UPDATE v2_proposals SET status = ? WHERE id = ?").run(status, id);
  }

  deleteThread(id: number): void {
    this.db.query("DELETE FROM v2_proposals WHERE thread_id = ?").run(id);
    this.db.query("DELETE FROM v2_messages WHERE thread_id = ?").run(id);
    this.db.query("DELETE FROM v2_attachments WHERE thread_id = ?").run(id);
    this.db.query("DELETE FROM v2_work_items WHERE thread_id = ?").run(id);
    this.db.query("DELETE FROM v2_threads WHERE id = ?").run(id);
  }

  listAttachments(threadId: number): V2Attachment[] {
    return this.db
      .query<V2Attachment, [number]>(
        `SELECT id, thread_id AS threadId, source_id AS sourceId, filename, mime, markdown, created_at AS createdAt
         FROM v2_attachments WHERE thread_id = ? ORDER BY id ASC`,
      )
      .all(threadId);
  }
}
