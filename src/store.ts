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

export type FeaturePhase =
  | "brainstorm"
  | "prototipacao"
  | "arquitetura"
  | "planejamento"
  | "implementacao"
  | "deploy"
  | "concluida";

export type FeatureStatus = "draft" | "active" | "archived";

export type MergePolicy = "pm" | "po";

export interface Feature {
  id: number;
  key: string;
  title: string;
  summary: string;
  details: string;
  originConversationId: number;
  brainstormState: "open" | "closed" | "deferred";
  stage: FeatureStage;
  phase: FeaturePhase;
  status: FeatureStatus;
  position: number;
  repo: string;
  flag: string;
  planningIssueNumber: number;
  planningIssueUrl: string;
  milestoneNumber: number;
  specPrUrl: string;
  prototypePrUrl: string;
  consolidationPrUrl: string;
  consolidationStatus: "none" | "in_review" | "approved";
  createdAt: string;
  updatedAt: string;
}

export type ArchitecturePartKind = "problem" | "solution" | "infrastructure";

export interface WorkspaceConsolidationRecord {
  workspaceId: number;
  prUrl: string;
  status: "none" | "in_review" | "approved";
  createdAt: string;
  updatedAt: string;
}

export interface FeatureArchitecturePart {
  id: number;
  featureId: number;
  kind: ArchitecturePartKind;
  content: string;
  status: "draft" | "in_review" | "approved";
  prUrl: string;
  prBranch: string;
  path: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeaturePrototypeRecord {
  id: number;
  featureId: number;
  title: string;
  path: string;
  status: "draft" | "chosen" | "approved";
  chosenVariant: string;
  scenarios: string;
  personas: string;
  variants: string;
  prUrl: string;
  prBranch: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeaturePlanTask {
  id: number;
  featureId: number;
  title: string;
  role: string;
  repo: string;
  acceptance: string;
  scenarios: string;
  personas: string;
  flag: string;
  dependsOn: string;
  mergePolicy: MergePolicy;
  mergeSource: string;
  mergeReason: string;
  position: number;
  githubIssueNumber: number;
  githubIssueUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: number;
  featureId: number;
  workspaceId: number;
  workspaceName: string;
  title: string;
  role: string;
  repo: string;
  status: TaskStatus;
  prUrl: string;
  conversationId: number;
  worktree: string;
  mergePolicy: MergePolicy;
  mergeSource: string;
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
  features: string[];
  sourceTag: string;
  homologationStatus: "pending" | "approved" | "rejected";
  homologatedAt: string;
  note: string;
  rolledBackAt: string;
  rollbackNote: string;
  createdAt: string;
  updatedAt: string;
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

export type WorkspaceStatus = "cloning" | "ready" | "error";

export type BrainstormStatus = "active" | "closed";

export type ConversationRole = "user" | "assistant" | "decision";

export interface PendingSessionRecord {
  id: number;
  workspaceId: number;
  currentTaskId: number;
  createdAt: string;
  updatedAt: string;
}

export type ReviewSessionStatus = "active" | "ready" | "merged" | "cancelled";

export interface ReviewSessionRecord {
  id: number;
  workspaceId: number;
  taskId: number;
  prUrl: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  artifact: string;
  status: ReviewSessionStatus;
  currentIndex: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewFileRecord {
  id: number;
  sessionId: number;
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
  summary: string;
  approvedAt: string;
}

export interface ReviewNoteRecord {
  id: number;
  sessionId: number;
  content: string;
  createdAt: string;
}

export interface ConversationRecord {
  id: number;
  workspaceId: number;
  featureId: number;
  title: string;
  status: "idle" | "working" | "ticket" | "pr" | "resolved";
  kind: "brainstorm" | "task";
  agentRole: string;
  ticketId: number;
  ticketTitle: string;
  prUrl: string;
  openhandsConversationId: string;
  openhandsUrl: string;
  openhandsUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type AgentJobStatus = "queued" | "running" | "done" | "error";

export interface AgentJobRecord {
  id: number;
  conversationId: number;
  taskId: number;
  workspaceId: number;
  title: string;
  brief: string;
  role: string;
  deliverable: string;
  status: AgentJobStatus;
  branch: string;
  worktreePath: string;
  baseBranch: string;
  openhandsConversationId: string;
  openhandsUrl: string;
  prUrl: string;
  result: string;
  error: string;
  cleanedAt: string;
  mergeStatus: string;
  mergeActor: string;
  mergedAt: string;
  mergeSource: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessageRecord {
  id: number;
  conversationId: number;
  role: ConversationRole;
  agentRole: string;
  content: string;
  mode: string;
  intent: string;
  createdAt: string;
}

export interface BrainstormSessionRecord {
  id: number;
  title: string;
  workspaceId: number;
  workspaceName: string;
  status: BrainstormStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BrainstormNoteRecord {
  id: number;
  sessionId: number;
  content: string;
  createdAt: string;
}

export interface WorkspaceRecord {
  id: number;
  name: string;
  rootUrl: string;
  branch: string;
  path: string;
  status: WorkspaceStatus;
  error: string;
  active: number;
  createdAt: string;
  lastSyncedAt: string;
}

export interface WorkspaceRepoRecord {
  id: number;
  workspaceId: number;
  name: string;
  url: string;
  path: string;
  branch: string;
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

export class Store {
  readonly db: Database;

  constructor(dataDir: string) {
    this.db = new Database(join(dataDir, "fred.db"), { create: true });
    this.db.exec("PRAGMA busy_timeout = 4000;");
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.migrate();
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
      CREATE TABLE IF NOT EXISTS conversation_features (
        conversation_id INTEGER NOT NULL,
        feature_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, feature_id)
      );
      CREATE TABLE IF NOT EXISTS workspace_consolidations (
        workspace_id INTEGER PRIMARY KEY,
        pr_url TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'none',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS feature_architecture_parts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feature_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        pr_url TEXT NOT NULL DEFAULT '',
        pr_branch TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(feature_id, kind)
      );
      CREATE TABLE IF NOT EXISTS feature_prototypes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feature_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        path TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        chosen_variant TEXT NOT NULL DEFAULT '',
        pr_url TEXT NOT NULL DEFAULT '',
        pr_branch TEXT NOT NULL DEFAULT '',
        scenarios TEXT NOT NULL DEFAULT '[]',
        personas TEXT NOT NULL DEFAULT '[]',
        variants TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS feature_plan_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feature_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        role TEXT NOT NULL,
        repo TEXT NOT NULL,
        acceptance TEXT NOT NULL,
        scenarios TEXT NOT NULL,
        personas TEXT NOT NULL,
        flag TEXT NOT NULL,
        depends_on TEXT NOT NULL,
        merge_policy TEXT NOT NULL DEFAULT 'pm',
        merge_source TEXT NOT NULL DEFAULT 'default',
        merge_reason TEXT NOT NULL DEFAULT '',
        position INTEGER NOT NULL,
        github_issue_number INTEGER NOT NULL DEFAULT 0,
        github_issue_url TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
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
        conversation_id INTEGER NOT NULL DEFAULT 0,
        worktree TEXT NOT NULL,
        merge_policy TEXT NOT NULL DEFAULT 'pm',
        merge_source TEXT NOT NULL DEFAULT 'default',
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
        features TEXT NOT NULL DEFAULT '[]',
        source_tag TEXT NOT NULL DEFAULT '',
        homologation_status TEXT NOT NULL DEFAULT 'pending',
        homologated_at TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        rolled_back_at TEXT NOT NULL DEFAULT '',
        rollback_note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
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
      CREATE TABLE IF NOT EXISTS workspaces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        root_url TEXT NOT NULL,
        branch TEXT NOT NULL,
        path TEXT NOT NULL,
        status TEXT NOT NULL,
        error TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_synced_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS pending_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL UNIQUE,
        current_task_id INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS review_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        task_id INTEGER NOT NULL,
        pr_url TEXT NOT NULL,
        owner TEXT NOT NULL,
        repo TEXT NOT NULL,
        number INTEGER NOT NULL,
        title TEXT NOT NULL,
        artifact TEXT NOT NULL DEFAULT 'code',
        status TEXT NOT NULL DEFAULT 'active',
        current_index INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS review_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        filename TEXT NOT NULL,
        status TEXT NOT NULL,
        additions INTEGER NOT NULL DEFAULT 0,
        deletions INTEGER NOT NULL DEFAULT 0,
        patch TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        approved_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS review_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        kind TEXT NOT NULL DEFAULT 'brainstorm',
        agent_role TEXT NOT NULL DEFAULT 'pm',
        ticket_id INTEGER NOT NULL DEFAULT 0,
        ticket_title TEXT NOT NULL DEFAULT '',
        pr_url TEXT NOT NULL DEFAULT '',
        openhands_conversation_id TEXT NOT NULL DEFAULT '',
        openhands_url TEXT NOT NULL DEFAULT '',
        openhands_updated_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        task_id INTEGER NOT NULL DEFAULT 0,
        workspace_id INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL,
        brief TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT 'pm',
        deliverable TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'queued',
        branch TEXT NOT NULL DEFAULT '',
        worktree_path TEXT NOT NULL DEFAULT '',
        base_branch TEXT NOT NULL DEFAULT '',
        openhands_conversation_id TEXT NOT NULL DEFAULT '',
        openhands_url TEXT NOT NULL DEFAULT '',
        pr_url TEXT NOT NULL DEFAULT '',
        result TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        cleaned_at TEXT NOT NULL DEFAULT '',
        merge_status TEXT NOT NULL DEFAULT 'pending',
        merge_actor TEXT NOT NULL DEFAULT '',
        merged_at TEXT NOT NULL DEFAULT '',
        merge_source TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_jobs_conversation ON agent_jobs(conversation_id);
      CREATE TABLE IF NOT EXISTS conversation_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL,
        agent_role TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'text',
        intent TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS product_briefs (
        conversation_id INTEGER PRIMARY KEY,
        auto_json TEXT NOT NULL DEFAULT '{}',
        manual_json TEXT NOT NULL DEFAULT '{}',
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS product_brief_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        content_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_product_brief_versions_conversation ON product_brief_versions(conversation_id);
      CREATE TABLE IF NOT EXISTS brainstorm_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        workspace_id INTEGER NOT NULL DEFAULT 0,
        workspace_name TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS brainstorm_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS workspace_repos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workspace_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        path TEXT NOT NULL,
        branch TEXT NOT NULL,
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
      CREATE INDEX IF NOT EXISTS idx_plan_tasks_feature ON feature_plan_tasks(feature_id);
      CREATE INDEX IF NOT EXISTS idx_feature_prototypes_feature ON feature_prototypes(feature_id);
      CREATE INDEX IF NOT EXISTS idx_feature_architecture_feature ON feature_architecture_parts(feature_id);
    `);
    const taskColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(tasks)")
      .all()
      .map((column) => column.name);
    const versionColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(versions)")
      .all()
      .map((column) => column.name);
    if (!versionColumns.includes("features")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN features TEXT NOT NULL DEFAULT '[]';");
    }
    if (!versionColumns.includes("source_tag")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN source_tag TEXT NOT NULL DEFAULT '';");
    }
    if (!versionColumns.includes("homologation_status")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN homologation_status TEXT NOT NULL DEFAULT 'pending';");
    }
    if (!versionColumns.includes("homologated_at")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN homologated_at TEXT NOT NULL DEFAULT '';");
    }
    if (!versionColumns.includes("note")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN note TEXT NOT NULL DEFAULT '';");
    }
    if (!versionColumns.includes("updated_at")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';");
    }
    if (!versionColumns.includes("rolled_back_at")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN rolled_back_at TEXT NOT NULL DEFAULT '';");
    }
    if (!versionColumns.includes("rollback_note")) {
      this.db.exec("ALTER TABLE versions ADD COLUMN rollback_note TEXT NOT NULL DEFAULT '';");
    }
    const featurePrototypeColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(feature_prototypes)")
      .all()
      .map((column) => column.name);
    if (!featurePrototypeColumns.includes("variants")) {
      this.db.exec("ALTER TABLE feature_prototypes ADD COLUMN variants TEXT NOT NULL DEFAULT '[]';");
    }
    if (!featurePrototypeColumns.includes("pr_url")) {
      this.db.exec("ALTER TABLE feature_prototypes ADD COLUMN pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!featurePrototypeColumns.includes("pr_branch")) {
      this.db.exec("ALTER TABLE feature_prototypes ADD COLUMN pr_branch TEXT NOT NULL DEFAULT '';");
    }
    const featureColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(features)")
      .all()
      .map((column) => column.name);
    if (!featureColumns.includes("feature_key")) {
      this.db.exec("ALTER TABLE features ADD COLUMN feature_key TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("phase")) {
      this.db.exec("ALTER TABLE features ADD COLUMN phase TEXT NOT NULL DEFAULT 'brainstorm';");
    }
    if (!featureColumns.includes("status")) {
      this.db.exec("ALTER TABLE features ADD COLUMN status TEXT NOT NULL DEFAULT 'active';");
    }
    if (!featureColumns.includes("created_at")) {
      this.db.exec("ALTER TABLE features ADD COLUMN created_at TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("spec_pr_url")) {
      this.db.exec("ALTER TABLE features ADD COLUMN spec_pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("prototype_pr_url")) {
      this.db.exec("ALTER TABLE features ADD COLUMN prototype_pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("consolidation_pr_url")) {
      this.db.exec("ALTER TABLE features ADD COLUMN consolidation_pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("consolidation_status")) {
      this.db.exec("ALTER TABLE features ADD COLUMN consolidation_status TEXT NOT NULL DEFAULT 'none';");
    }
    if (!featureColumns.includes("details")) {
      this.db.exec("ALTER TABLE features ADD COLUMN details TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("brainstorm_state")) {
      this.db.exec("ALTER TABLE features ADD COLUMN brainstorm_state TEXT NOT NULL DEFAULT 'open';");
    }
    if (!featureColumns.includes("origin_conversation_id")) {
      this.db.exec("ALTER TABLE features ADD COLUMN origin_conversation_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!featureColumns.includes("planning_issue_number")) {
      this.db.exec("ALTER TABLE features ADD COLUMN planning_issue_number INTEGER NOT NULL DEFAULT 0;");
    }
    if (!featureColumns.includes("planning_issue_url")) {
      this.db.exec("ALTER TABLE features ADD COLUMN planning_issue_url TEXT NOT NULL DEFAULT '';");
    }
    if (!featureColumns.includes("milestone_number")) {
      this.db.exec("ALTER TABLE features ADD COLUMN milestone_number INTEGER NOT NULL DEFAULT 0;");
    }
    this.db.exec(
      "UPDATE features SET feature_key = 'F-' || printf('%03d', id) WHERE feature_key = '' AND status = 'active';",
    );
    if (!taskColumns.includes("workspace_id")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN workspace_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!taskColumns.includes("workspace_name")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN workspace_name TEXT NOT NULL DEFAULT '';");
    }
    if (!taskColumns.includes("conversation_id")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN conversation_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!taskColumns.includes("merge_policy")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN merge_policy TEXT NOT NULL DEFAULT 'pm';");
    }
    if (!taskColumns.includes("merge_source")) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN merge_source TEXT NOT NULL DEFAULT 'default';");
    }
    const messageColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(conversation_messages)")
      .all()
      .map((column) => column.name);
    if (!messageColumns.includes("conversation_id")) {
      this.db.exec("ALTER TABLE conversation_messages ADD COLUMN conversation_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!messageColumns.includes("agent_role")) {
      this.db.exec("ALTER TABLE conversation_messages ADD COLUMN agent_role TEXT NOT NULL DEFAULT '';");
    }
    const conversationColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(conversations)")
      .all()
      .map((column) => column.name);
    if (!conversationColumns.includes("feature_id")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN feature_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!conversationColumns.includes("agent_role")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN agent_role TEXT NOT NULL DEFAULT 'pm';");
    }
    if (!conversationColumns.includes("kind")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN kind TEXT NOT NULL DEFAULT 'brainstorm';");
    }
    if (!conversationColumns.includes("ticket_id")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN ticket_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!conversationColumns.includes("ticket_title")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN ticket_title TEXT NOT NULL DEFAULT '';");
    }
    if (!conversationColumns.includes("pr_url")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!conversationColumns.includes("openhands_conversation_id")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN openhands_conversation_id TEXT NOT NULL DEFAULT '';");
    }
    if (!conversationColumns.includes("openhands_url")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN openhands_url TEXT NOT NULL DEFAULT '';");
    }
    if (!conversationColumns.includes("openhands_updated_at")) {
      this.db.exec("ALTER TABLE conversations ADD COLUMN openhands_updated_at TEXT NOT NULL DEFAULT '';");
    }
    const reviewColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(review_sessions)")
      .all()
      .map((column) => column.name);
    if (!reviewColumns.includes("artifact")) {
      this.db.exec("ALTER TABLE review_sessions ADD COLUMN artifact TEXT NOT NULL DEFAULT 'code';");
    }
    const agentJobColumns = this.db
      .query<{ name: string }, []>("PRAGMA table_info(agent_jobs)")
      .all()
      .map((column) => column.name);
    if (!agentJobColumns.includes("base_branch")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN base_branch TEXT NOT NULL DEFAULT '';");
    }
    if (!agentJobColumns.includes("pr_url")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN pr_url TEXT NOT NULL DEFAULT '';");
    }
    if (!agentJobColumns.includes("cleaned_at")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN cleaned_at TEXT NOT NULL DEFAULT '';");
    }
    if (!agentJobColumns.includes("task_id")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN task_id INTEGER NOT NULL DEFAULT 0;");
    }
    if (!agentJobColumns.includes("merge_status")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN merge_status TEXT NOT NULL DEFAULT 'pending';");
    }
    if (!agentJobColumns.includes("merge_actor")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN merge_actor TEXT NOT NULL DEFAULT '';");
    }
    if (!agentJobColumns.includes("merged_at")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN merged_at TEXT NOT NULL DEFAULT '';");
    }
    if (!agentJobColumns.includes("merge_source")) {
      this.db.exec("ALTER TABLE agent_jobs ADD COLUMN merge_source TEXT NOT NULL DEFAULT '';");
    }
  }

  snapshot(workspaceId?: number): Snapshot {
    return {
      features: this.listFeatures(),
      tasks: this.listTasks(workspaceId),
      events: this.listEvents(30),
      versions: this.listVersions(),
    };
  }

  createFeature(input: {
    title: string;
    summary?: string;
    details?: string;
    originConversationId?: number;
    stage?: FeatureStage;
    repo?: string;
    flag?: string;
  }): Feature {
    const feature = this.createDraftFeature(input);
    return this.approveFeature(feature.id, input.stage ?? "backlog")!;
  }

  createDraftFeature(input: {
    title: string;
    summary?: string;
    details?: string;
    originConversationId?: number;
    stage?: FeatureStage;
    repo?: string;
    flag?: string;
  }): Feature {
    const now = new Date().toISOString();
    const row = this.db
      .query<{ next: number }, []>("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM features")
      .get();
    const position = row?.next ?? 1;
    const result = this.db
      .query(
        `INSERT INTO features (feature_key, title, summary, details, origin_conversation_id, stage, phase, status, position, repo, flag, created_at, updated_at)
         VALUES ('', ?, ?, ?, ?, ?, 'brainstorm', 'draft', ?, ?, ?, ?, ?)`,
      )
      .run(
        input.title,
        input.summary ?? "",
        input.details ?? "",
        input.originConversationId ?? 0,
        input.stage ?? "backlog",
        position,
        input.repo ?? "",
        input.flag ?? "",
        now,
        now,
      );
    return this.getFeature(Number(result.lastInsertRowid))!;
  }

  approveFeature(id: number, stage: FeatureStage = "prototipacao"): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    const now = new Date().toISOString();
    const key = feature.key || `F-${String(feature.id).padStart(3, "0")}`;
    const phase =
      stage === "desenvolvimento"
        ? "implementacao"
        : stage === "homologacao"
          ? "deploy"
          : stage === "producao"
            ? "concluida"
            : stage === "arquitetura"
              ? "arquitetura"
              : stage === "prototipacao"
                ? "prototipacao"
                : "brainstorm";
    this.db
      .query(
        `UPDATE features SET feature_key = ?, status = 'active', phase = ?, stage = ?, updated_at = ? WHERE id = ?`,
      )
      .run(key, phase, stage, now, id);
    return this.getFeature(id);
  }

  setFeaturePhase(id: number, phase: FeaturePhase): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET phase = ?, updated_at = ? WHERE id = ?")
      .run(phase, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  getWorkspaceConsolidation(workspaceId: number): WorkspaceConsolidationRecord | null {
    return (
      this.db
        .query<WorkspaceConsolidationRecord, [number]>(
          `SELECT workspace_id AS workspaceId, pr_url AS prUrl, status,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM workspace_consolidations WHERE workspace_id = ?`,
        )
        .get(workspaceId) ?? null
    );
  }

  setWorkspaceConsolidation(
    workspaceId: number,
    input: { prUrl: string; status: "in_review" | "approved" },
  ): WorkspaceConsolidationRecord {
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO workspace_consolidations (workspace_id, pr_url, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET pr_url = excluded.pr_url, status = excluded.status, updated_at = excluded.updated_at`,
      )
      .run(workspaceId, input.prUrl, input.status, now, now);
    return this.getWorkspaceConsolidation(workspaceId)!;
  }

  upsertFeatureArchitecturePart(input: {
    featureId: number;
    kind: ArchitecturePartKind;
    content: string;
  }): FeatureArchitecturePart {
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO feature_architecture_parts (feature_id, kind, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(feature_id, kind) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
      )
      .run(input.featureId, input.kind, input.content, now, now);
    return this.getFeatureArchitecturePart(input.featureId, input.kind)!;
  }

  getFeatureArchitecturePart(featureId: number, kind: ArchitecturePartKind): FeatureArchitecturePart | null {
    return (
      this.db
        .query<FeatureArchitecturePart, [number, string]>(
          `SELECT id, feature_id AS featureId, kind, content, status, pr_url AS prUrl,
                  pr_branch AS prBranch, path, created_at AS createdAt, updated_at AS updatedAt
           FROM feature_architecture_parts WHERE feature_id = ? AND kind = ?`,
        )
        .get(featureId, kind) ?? null
    );
  }

  listFeatureArchitectureParts(featureId: number): FeatureArchitecturePart[] {
    return this.db
      .query<FeatureArchitecturePart, [number]>(
        `SELECT id, feature_id AS featureId, kind, content, status, pr_url AS prUrl,
                pr_branch AS prBranch, path, created_at AS createdAt, updated_at AS updatedAt
         FROM feature_architecture_parts WHERE feature_id = ? ORDER BY id ASC`,
      )
      .all(featureId);
  }

  setFeatureArchitecturePr(
    id: number,
    input: { prUrl: string; prBranch: string; path: string; status: "in_review" | "draft" },
  ): FeatureArchitecturePart | null {
    this.db
      .query(
        "UPDATE feature_architecture_parts SET pr_url = ?, pr_branch = ?, path = ?, status = ?, updated_at = ? WHERE id = ?",
      )
      .run(input.prUrl, input.prBranch, input.path, input.status, new Date().toISOString(), id);
    return this.getFeatureArchitecturePartById(id);
  }

  approveFeatureArchitecturePart(id: number): FeatureArchitecturePart | null {
    this.db
      .query("UPDATE feature_architecture_parts SET status = 'approved', updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return this.getFeatureArchitecturePartById(id);
  }

  getFeatureArchitecturePartById(id: number): FeatureArchitecturePart | null {
    return (
      this.db
        .query<FeatureArchitecturePart, [number]>(
          `SELECT id, feature_id AS featureId, kind, content, status, pr_url AS prUrl,
                  pr_branch AS prBranch, path, created_at AS createdAt, updated_at AS updatedAt
           FROM feature_architecture_parts WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  addFeaturePrototype(input: {
    featureId: number;
    title: string;
    path: string;
    scenarios: string;
    personas: string;
    variants: string;
  }): FeaturePrototypeRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO feature_prototypes (feature_id, title, path, scenarios, personas, variants, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.featureId, input.title, input.path, input.scenarios, input.personas, input.variants, now, now);
    return this.getFeaturePrototype(Number(result.lastInsertRowid))!;
  }

  getFeaturePrototype(id: number): FeaturePrototypeRecord | null {
    return (
      this.db
        .query<FeaturePrototypeRecord, [number]>(
          `SELECT id, feature_id AS featureId, title, path, status, chosen_variant AS chosenVariant,
                  scenarios, personas, variants, pr_url AS prUrl, pr_branch AS prBranch,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM feature_prototypes WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  latestFeaturePrototype(featureId: number): FeaturePrototypeRecord | null {
    return (
      this.db
        .query<FeaturePrototypeRecord, [number]>(
          `SELECT id, feature_id AS featureId, title, path, status, chosen_variant AS chosenVariant,
                  scenarios, personas, variants, pr_url AS prUrl, pr_branch AS prBranch,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM feature_prototypes WHERE feature_id = ? ORDER BY id DESC LIMIT 1`,
        )
        .get(featureId) ?? null
    );
  }

  setFeaturePrototypePr(id: number, prUrl: string, prBranch: string): FeaturePrototypeRecord | null {
    this.db
      .query("UPDATE feature_prototypes SET pr_url = ?, pr_branch = ?, updated_at = ? WHERE id = ?")
      .run(prUrl, prBranch, new Date().toISOString(), id);
    return this.getFeaturePrototype(id);
  }

  chooseFeaturePrototype(featureId: number, variant: string): FeaturePrototypeRecord | null {
    const prototype = this.latestFeaturePrototype(featureId);
    if (!prototype) return null;
    this.db
      .query("UPDATE feature_prototypes SET status = 'chosen', chosen_variant = ?, updated_at = ? WHERE id = ?")
      .run(variant, new Date().toISOString(), prototype.id);
    return this.getFeaturePrototype(prototype.id);
  }

  replaceFeaturePlanTasks(
    featureId: number,
    tasks: Array<{
      title: string;
      role?: string;
      repo?: string;
      acceptance?: string;
      scenarios?: string;
      personas?: string;
      flag?: string;
      dependsOn?: string;
      mergePolicy?: MergePolicy;
      mergeSource?: string;
      mergeReason?: string;
    }>,
  ): FeaturePlanTask[] {
    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db.query("DELETE FROM feature_plan_tasks WHERE feature_id = ?").run(featureId);
      const statement = this.db.query(
        `INSERT INTO feature_plan_tasks
          (feature_id, title, role, repo, acceptance, scenarios, personas, flag, depends_on,
           merge_policy, merge_source, merge_reason, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      tasks.forEach((task, index) => {
        statement.run(
          featureId,
          task.title,
          task.role ?? "agent",
          task.repo ?? "",
          task.acceptance ?? "",
          task.scenarios ?? "",
          task.personas ?? "",
          task.flag ?? "",
          task.dependsOn ?? "",
          task.mergePolicy ?? "pm",
          task.mergeSource ?? "default",
          task.mergeReason ?? "",
          index + 1,
          now,
          now,
        );
      });
    });
    tx();
    return this.listFeaturePlanTasks(featureId);
  }

  listFeaturePlanTasks(featureId: number): FeaturePlanTask[] {
    return this.db
      .query<FeaturePlanTask, [number]>(
        `SELECT id, feature_id AS featureId, title, role, repo, acceptance, scenarios, personas,
                flag, depends_on AS dependsOn, merge_policy AS mergePolicy, merge_source AS mergeSource,
                merge_reason AS mergeReason, position, github_issue_number AS githubIssueNumber,
                github_issue_url AS githubIssueUrl, created_at AS createdAt, updated_at AS updatedAt
         FROM feature_plan_tasks WHERE feature_id = ? ORDER BY position ASC, id ASC`,
      )
      .all(featureId);
  }

  setFeaturePlanTaskMergePolicy(
    id: number,
    policy: MergePolicy,
    source: string,
  ): FeaturePlanTask | null {
    this.db
      .query("UPDATE feature_plan_tasks SET merge_policy = ?, merge_source = ?, updated_at = ? WHERE id = ?")
      .run(policy, source, new Date().toISOString(), id);
    return this.listFeaturePlanTasks(
      this.db
        .query<{ featureId: number }, [number]>("SELECT feature_id AS featureId FROM feature_plan_tasks WHERE id = ?")
        .get(id)?.featureId ?? 0,
    ).find((task) => task.id === id) ?? null;
  }

  setFeaturePlanTaskIssue(id: number, issueNumber: number, issueUrl: string): FeaturePlanTask | null {
    this.db
      .query("UPDATE feature_plan_tasks SET github_issue_number = ?, github_issue_url = ?, updated_at = ? WHERE id = ?")
      .run(issueNumber, issueUrl, new Date().toISOString(), id);
    return (
      this.db
        .query<FeaturePlanTask, [number]>(
          `SELECT id, feature_id AS featureId, title, role, repo, acceptance, scenarios, personas,
                  flag, depends_on AS dependsOn, merge_policy AS mergePolicy, merge_source AS mergeSource,
                merge_reason AS mergeReason, position, github_issue_number AS githubIssueNumber,
                  github_issue_url AS githubIssueUrl, created_at AS createdAt, updated_at AS updatedAt
           FROM feature_plan_tasks WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  linkFeatureToConversation(conversationId: number, featureId: number): void {
    this.db
      .query(
        "INSERT OR IGNORE INTO conversation_features (conversation_id, feature_id, created_at) VALUES (?, ?, ?)",
      )
      .run(conversationId, featureId, new Date().toISOString());
  }

  listFeaturesForConversation(conversationId: number): Feature[] {
    return this.db
      .query<Feature, [number]>(
        `SELECT f.id, f.feature_key AS key, f.title, f.summary, f.details, f.origin_conversation_id AS originConversationId, f.brainstorm_state AS brainstormState,
                f.stage, f.phase, f.status, f.position,
                f.repo, f.flag, f.planning_issue_number AS planningIssueNumber,
                f.planning_issue_url AS planningIssueUrl, f.milestone_number AS milestoneNumber,
                f.created_at AS createdAt, f.updated_at AS updatedAt
         FROM features f INNER JOIN conversation_features cf ON cf.feature_id = f.id
         WHERE cf.conversation_id = ? ORDER BY cf.created_at ASC, f.id ASC`,
      )
      .all(conversationId);
  }

  listFeaturesByOrigin(originConversationId: number): Feature[] {
    return this.db
      .query<Feature, [number]>(
        `SELECT id, feature_key AS key, title, summary, details, origin_conversation_id AS originConversationId,
                brainstorm_state AS brainstormState, stage, phase, status, position, repo, flag,
                planning_issue_number AS planningIssueNumber, planning_issue_url AS planningIssueUrl,
                milestone_number AS milestoneNumber, spec_pr_url AS specPrUrl,
                prototype_pr_url AS prototypePrUrl, consolidation_pr_url AS consolidationPrUrl,
                consolidation_status AS consolidationStatus, created_at AS createdAt, updated_at AS updatedAt
         FROM features WHERE origin_conversation_id = ? ORDER BY position ASC, id ASC`,
      )
      .all(originConversationId);
  }

  findConversationByFeature(featureId: number): ConversationRecord | null {
    return (
      this.db
        .query<ConversationRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, feature_id AS featureId, title, status, kind, agent_role AS agentRole,
                  ticket_id AS ticketId, ticket_title AS ticketTitle, pr_url AS prUrl,
                  openhands_conversation_id AS openhandsConversationId,
                  openhands_url AS openhandsUrl, openhands_updated_at AS openhandsUpdatedAt,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM conversations WHERE feature_id = ? AND status != 'resolved'
           ORDER BY id ASC LIMIT 1`,
        )
        .get(featureId) ?? null
    );
  }

  setFeatureSpecPr(id: number, prUrl: string): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET spec_pr_url = ?, updated_at = ? WHERE id = ?")
      .run(prUrl, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  setFeatureBrainstormState(
    id: number,
    state: "open" | "closed" | "deferred",
  ): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET brainstorm_state = ?, updated_at = ? WHERE id = ?")
      .run(state, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  deleteDraftFeature(id: number): boolean {
    const feature = this.getFeature(id);
    if (!feature || feature.status !== "draft") return false;
    const tx = this.db.transaction(() => {
      this.db.query("DELETE FROM conversation_features WHERE feature_id = ?").run(id);
      this.db.query("DELETE FROM feature_plan_tasks WHERE feature_id = ?").run(id);
      this.db.query("DELETE FROM features WHERE id = ?").run(id);
    });
    tx();
    return true;
  }

  setFeaturePrototypePr(id: number, prUrl: string): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET prototype_pr_url = ?, updated_at = ? WHERE id = ?")
      .run(prUrl, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  setFeatureConsolidation(
    id: number,
    input: { prUrl: string; status: "in_review" | "approved" },
  ): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query(
        "UPDATE features SET consolidation_pr_url = ?, consolidation_status = ?, updated_at = ? WHERE id = ?",
      )
      .run(input.prUrl, input.status, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  setFeaturePlanning(
    id: number,
    input: { issueNumber: number; issueUrl: string; milestoneNumber?: number },
  ): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query(
        `UPDATE features SET planning_issue_number = ?, planning_issue_url = ?, milestone_number = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        input.issueNumber,
        input.issueUrl,
        input.milestoneNumber ?? feature.milestoneNumber,
        new Date().toISOString(),
        id,
      );
    return this.getFeature(id);
  }

  setFeatureMilestone(id: number, milestoneNumber: number): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET milestone_number = ?, updated_at = ? WHERE id = ?")
      .run(milestoneNumber, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  setFeatureStatus(id: number, status: FeatureStatus): Feature | null {
    const feature = this.getFeature(id);
    if (!feature) return null;
    this.db
      .query("UPDATE features SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, new Date().toISOString(), id);
    return this.getFeature(id);
  }

  listFeatures(): Feature[] {
    return this.db
      .query<Feature, []>(
        `SELECT id, feature_key AS key, title, summary, details, origin_conversation_id AS originConversationId, brainstorm_state AS brainstormState, stage, phase, status, position, repo, flag,
                planning_issue_number AS planningIssueNumber, planning_issue_url AS planningIssueUrl,
                milestone_number AS milestoneNumber, spec_pr_url AS specPrUrl,
                prototype_pr_url AS prototypePrUrl, consolidation_pr_url AS consolidationPrUrl,
                consolidation_status AS consolidationStatus, created_at AS createdAt, updated_at AS updatedAt
         FROM features ORDER BY position ASC, id ASC`,
      )
      .all();
  }

  findFeatureByKey(key: string): Feature | null {
    return (
      this.db
        .query<Feature, [string]>(
          `SELECT id, feature_key AS key, title, summary, details, origin_conversation_id AS originConversationId, brainstorm_state AS brainstormState, stage, phase, status, position, repo, flag,
                  planning_issue_number AS planningIssueNumber, planning_issue_url AS planningIssueUrl,
                  milestone_number AS milestoneNumber, spec_pr_url AS specPrUrl,
                  prototype_pr_url AS prototypePrUrl, consolidation_pr_url AS consolidationPrUrl,
                  consolidation_status AS consolidationStatus, created_at AS createdAt, updated_at AS updatedAt
           FROM features WHERE feature_key = ?`,
        )
        .get(key) ?? null
    );
  }

  getFeature(id: number): Feature | null {
    return (
      this.db
        .query<Feature, [number]>(
          `SELECT id, feature_key AS key, title, summary, details, origin_conversation_id AS originConversationId, brainstorm_state AS brainstormState, stage, phase, status, position, repo, flag,
                  planning_issue_number AS planningIssueNumber, planning_issue_url AS planningIssueUrl,
                  milestone_number AS milestoneNumber, spec_pr_url AS specPrUrl,
                  prototype_pr_url AS prototypePrUrl, consolidation_pr_url AS consolidationPrUrl,
                  consolidation_status AS consolidationStatus, created_at AS createdAt, updated_at AS updatedAt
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

  createTask(input: {
    title: string;
    featureId?: number;
    workspaceId?: number;
    workspaceName?: string;
    role?: string;
    repo?: string;
    prUrl?: string;
    conversationId?: number;
    status?: TaskStatus;
    mergePolicy?: MergePolicy;
    mergeSource?: string;
  }): Task {
    const status = input.status ?? "todo";
    const result = this.db
      .query(
        `INSERT INTO tasks (feature_id, workspace_id, workspace_name, title, role, repo, status, pr_url, conversation_id, worktree, merge_policy, merge_source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
      )
      .run(
        input.featureId ?? 0,
        input.workspaceId ?? 0,
        input.workspaceName ?? "",
        input.title,
        input.role ?? "agent",
        input.repo ?? "",
        status,
        input.prUrl ?? "",
        input.conversationId ?? 0,
        input.mergePolicy ?? "pm",
        input.mergeSource ?? "default",
        new Date().toISOString(),
      );
    return this.getTask(Number(result.lastInsertRowid))!;
  }

  getTask(id: number): Task | null {
    return (
      this.db
        .query<Task, [number]>(
          `SELECT id, feature_id AS featureId, workspace_id AS workspaceId,
                  workspace_name AS workspaceName, title, role, repo, status,
                  pr_url AS prUrl, conversation_id AS conversationId, worktree,
                  merge_policy AS mergePolicy, merge_source AS mergeSource,
                  updated_at AS updatedAt
           FROM tasks WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  deleteTask(id: number): boolean {
    const result = this.db.query("DELETE FROM tasks WHERE id = ?").run(id);
    return result.changes > 0;
  }

  updateTaskStatus(id: number, status: TaskStatus): Task | null {
    this.db
      .query("UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, new Date().toISOString(), id);
    return this.getTask(id);
  }

  listTasks(workspaceId?: number): Task[] {
    if (workspaceId === undefined) {
      return this.db
        .query<Task, []>(
          `SELECT id, feature_id AS featureId, workspace_id AS workspaceId,
                  workspace_name AS workspaceName, title, role, repo, status,
                  pr_url AS prUrl, conversation_id AS conversationId, worktree,
                  merge_policy AS mergePolicy, merge_source AS mergeSource,
                  updated_at AS updatedAt
           FROM tasks ORDER BY id ASC`,
        )
        .all();
    }
    return this.db
      .query<Task, [number]>(
        `SELECT id, feature_id AS featureId, workspace_id AS workspaceId,
                workspace_name AS workspaceName, title, role, repo, status,
                pr_url AS prUrl, conversation_id AS conversationId, worktree,
                merge_policy AS mergePolicy, merge_source AS mergeSource,
                updated_at AS updatedAt
         FROM tasks WHERE workspace_id = ? ORDER BY id ASC`,
      )
      .all(workspaceId);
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

  private mapVersion(row: {
    id: number;
    tag: string;
    env: "alfa" | "beta" | "producao";
    status: string;
    features: string;
    sourceTag: string;
    homologationStatus: "pending" | "approved" | "rejected";
    homologatedAt: string;
    note: string;
    rolledBackAt: string;
    rollbackNote: string;
    createdAt: string;
    updatedAt: string;
  }): VersionRecord {
    let features: string[] = [];
    try {
      const parsed = JSON.parse(row.features) as unknown;
      if (Array.isArray(parsed)) features = parsed.filter((item): item is string => typeof item === "string");
    } catch {
      features = [];
    }
    return { ...row, features };
  }

  listVersions(): VersionRecord[] {
    const rows = this.db
      .query<{
        id: number; tag: string; env: "alfa" | "beta" | "producao"; status: string;
        features: string; sourceTag: string; homologationStatus: "pending" | "approved" | "rejected";
        homologatedAt: string; note: string; createdAt: string; updatedAt: string;
      }, []>(
        `SELECT id, tag, env, status, features, source_tag AS sourceTag,
                homologation_status AS homologationStatus, homologated_at AS homologatedAt,
                note, rolled_back_at AS rolledBackAt, rollback_note AS rollbackNote,
                created_at AS createdAt, updated_at AS updatedAt
         FROM versions ORDER BY created_at DESC`,
      )
      .all();
    return rows.map((row) => this.mapVersion(row));
  }

  recordVersion(input: {
    tag: string;
    env: "alfa" | "beta" | "producao";
    status: string;
    features?: string[];
    sourceTag?: string;
    note?: string;
  }): VersionRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO versions (tag, env, status, features, source_tag, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.tag,
        input.env,
        input.status,
        JSON.stringify(input.features ?? []),
        input.sourceTag ?? "",
        input.note ?? "",
        now,
        now,
      );
    const row = this.db
      .query<Parameters<Store["mapVersion"]>[0], [number]>(
        `SELECT id, tag, env, status, features, source_tag AS sourceTag,
                homologation_status AS homologationStatus, homologated_at AS homologatedAt,
                note, rolled_back_at AS rolledBackAt, rollback_note AS rollbackNote,
                created_at AS createdAt, updated_at AS updatedAt
         FROM versions WHERE id = ?`,
      )
      .get(Number(result.lastInsertRowid));
    this.addEvent("deploy", `Release registrada: ${input.tag}`, `${input.env} · ${input.features?.length ?? 0} feature(s)`);
    return this.mapVersion(row!);
  }

  homologateVersion(id: number, decision: "approved" | "rejected", note = ""): VersionRecord | null {
    const version = this.listVersions().find((item) => item.id === id);
    if (!version) return null;
    const now = new Date().toISOString();
    const status = decision === "approved" ? "homologado" : "rejeitado";
    this.db
      .query(
        `UPDATE versions SET homologation_status = ?, homologated_at = ?, status = ?, note = ?, updated_at = ? WHERE id = ?`,
      )
      .run(decision, now, status, note.slice(0, 2_000), now, id);
    this.addEvent("deploy", `${decision === "approved" ? "Homologação aprovada" : "Homologação rejeitada"}: ${version.tag}`, `${version.env}${note ? ` · ${note.slice(0, 200)}` : ""}`);
    return this.listVersions().find((item) => item.id === id) ?? null;
  }

  rollbackVersion(id: number, note = ""): VersionRecord | null {
    const version = this.listVersions().find((item) => item.id === id);
    if (!version) return null;
    const now = new Date().toISOString();
    this.db
      .query(
        "UPDATE versions SET status = 'rollback', rolled_back_at = ?, rollback_note = ?, updated_at = ? WHERE id = ?",
      )
      .run(now, note.slice(0, 2_000), now, id);
    this.addEvent("deploy", `Rollback registrado: ${version.tag}`, `${version.env}${note ? ` · ${note.slice(0, 200)}` : ""}`);
    return this.listVersions().find((item) => item.id === id) ?? null;
  }

  listTasksByConversation(conversationId: number): Task[] {
    return this.db
      .query<Task, [number]>(
        `SELECT id, feature_id AS featureId, workspace_id AS workspaceId, workspace_name AS workspaceName,
                title, role, repo, status, pr_url AS prUrl, conversation_id AS conversationId,
                worktree, merge_policy AS mergePolicy, merge_source AS mergeSource, updated_at AS updatedAt
         FROM tasks WHERE conversation_id = ? ORDER BY id ASC`,
      )
      .all(conversationId);
  }

  listTasksByFeature(featureId: number): Task[] {
    return this.db
      .query<Task, [number]>(
        `SELECT id, feature_id AS featureId, workspace_id AS workspaceId, workspace_name AS workspaceName,
                title, role, repo, status, pr_url AS prUrl, conversation_id AS conversationId,
                worktree, merge_policy AS mergePolicy, merge_source AS mergeSource, updated_at AS updatedAt
         FROM tasks WHERE feature_id = ? ORDER BY id ASC`,
      )
      .all(featureId);
  }

  promoteVersion(tag: string, env: "beta" | "producao", input: { features?: string[]; sourceTag?: string } = {}): VersionRecord | null {
    const existing = this.listVersions().find((item) => item.tag === tag && item.env === env);
    if (existing) return existing;
    return this.recordVersion({
      tag,
      env,
      status: "aguardando aprovação do PO",
      features: input.features ?? [],
      sourceTag: input.sourceTag ?? "",
      note: "Deploy manual; nenhum rollout foi iniciado.",
    });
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

  getPendingSession(workspaceId: number): PendingSessionRecord | null {
    return (
      this.db
        .query<PendingSessionRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, current_task_id AS currentTaskId,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM pending_sessions WHERE workspace_id = ?`,
        )
        .get(workspaceId) ?? null
    );
  }

  savePendingSession(workspaceId: number, currentTaskId: number): PendingSessionRecord {
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO pending_sessions (workspace_id, current_task_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET current_task_id = excluded.current_task_id,
           updated_at = excluded.updated_at`,
      )
      .run(workspaceId, currentTaskId, now, now);
    return this.getPendingSession(workspaceId)!;
  }

  createReviewSession(input: {
    workspaceId: number;
    taskId: number;
    prUrl: string;
    owner: string;
    repo: string;
    number: number;
    title: string;
    artifact?: string;
  }): ReviewSessionRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO review_sessions
          (workspace_id, task_id, pr_url, owner, repo, number, title, artifact, status, current_index, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`,
      )
      .run(
        input.workspaceId,
        input.taskId,
        input.prUrl,
        input.owner,
        input.repo,
        input.number,
        input.title,
        input.artifact ?? "code",
        now,
        now,
      );
    return this.getReviewSession(Number(result.lastInsertRowid))!;
  }

  getReviewSession(id: number): ReviewSessionRecord | null {
    return (
      this.db
        .query<ReviewSessionRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, task_id AS taskId, pr_url AS prUrl,
                  owner, repo, number, title, artifact, status, current_index AS currentIndex,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM review_sessions WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  getActiveReviewForTask(taskId: number): ReviewSessionRecord | null {
    return (
      this.db
        .query<ReviewSessionRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, task_id AS taskId, pr_url AS prUrl,
                  owner, repo, number, title, artifact, status, current_index AS currentIndex,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM review_sessions WHERE task_id = ? AND status IN ('active','ready')
           ORDER BY id DESC LIMIT 1`,
        )
        .get(taskId) ?? null
    );
  }

  addReviewFile(input: {
    sessionId: number;
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch: string;
    summary: string;
  }): ReviewFileRecord {
    const result = this.db
      .query(
        `INSERT INTO review_files (session_id, filename, status, additions, deletions, patch, summary, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, '')`,
      )
      .run(
        input.sessionId,
        input.filename,
        input.status,
        input.additions,
        input.deletions,
        input.patch,
        input.summary,
      );
    return this.getReviewFile(Number(result.lastInsertRowid))!;
  }

  getReviewFile(id: number): ReviewFileRecord | null {
    return (
      this.db
        .query<ReviewFileRecord, [number]>(
          `SELECT id, session_id AS sessionId, filename, status, additions, deletions,
                  patch, summary, approved_at AS approvedAt
           FROM review_files WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listReviewFiles(sessionId: number): ReviewFileRecord[] {
    return this.db
      .query<ReviewFileRecord, [number]>(
        `SELECT id, session_id AS sessionId, filename, status, additions, deletions,
                patch, summary, approved_at AS approvedAt
         FROM review_files WHERE session_id = ? ORDER BY id ASC`,
      )
      .all(sessionId);
  }

  approveReviewFile(id: number): ReviewFileRecord | null {
    this.db
      .query("UPDATE review_files SET approved_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return this.getReviewFile(id);
  }

  updateReviewSession(
    id: number,
    input: { status?: ReviewSessionStatus; currentIndex?: number },
  ): ReviewSessionRecord | null {
    const session = this.getReviewSession(id);
    if (!session) return null;
    this.db
      .query(
        "UPDATE review_sessions SET status = ?, current_index = ?, updated_at = ? WHERE id = ?",
      )
      .run(
        input.status ?? session.status,
        input.currentIndex ?? session.currentIndex,
        new Date().toISOString(),
        id,
      );
    return this.getReviewSession(id);
  }

  addReviewNote(sessionId: number, content: string): ReviewNoteRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query("INSERT INTO review_notes (session_id, content, created_at) VALUES (?, ?, ?)")
      .run(sessionId, content, now);
    return { id: Number(result.lastInsertRowid), sessionId, content, createdAt: now };
  }

  listReviewNotes(sessionId: number): ReviewNoteRecord[] {
    return this.db
      .query<ReviewNoteRecord, [number]>(
        `SELECT id, session_id AS sessionId, content, created_at AS createdAt
         FROM review_notes WHERE session_id = ? ORDER BY id ASC`,
      )
      .all(sessionId);
  }

  getProductBrief(conversationId: number): {
    autoJson: string;
    manualJson: string;
    version: number;
    updatedAt: string;
  } | null {
    return (
      this.db
        .query<{ autoJson: string; manualJson: string; version: number; updatedAt: string }, [number]>(
          `SELECT auto_json AS autoJson, manual_json AS manualJson, version, updated_at AS updatedAt
           FROM product_briefs WHERE conversation_id = ?`,
        )
        .get(conversationId) ?? null
    );
  }

  saveProductBriefAuto(conversationId: number, json: string): void {
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO product_briefs (conversation_id, auto_json, version, updated_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(conversation_id) DO UPDATE SET
           auto_json = excluded.auto_json,
           version = product_briefs.version + 1,
           updated_at = excluded.updated_at`,
      )
      .run(conversationId, json, now);
    this.db
      .query(
        `INSERT INTO product_brief_versions (conversation_id, source, content_json, created_at)
         VALUES (?, 'auto', ?, ?)`,
      )
      .run(conversationId, json, now);
  }

  saveProductBriefManual(conversationId: number, json: string): void {
    const now = new Date().toISOString();
    this.db
      .query(
        `INSERT INTO product_briefs (conversation_id, manual_json, version, updated_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(conversation_id) DO UPDATE SET
           manual_json = excluded.manual_json,
           version = product_briefs.version + 1,
           updated_at = excluded.updated_at`,
      )
      .run(conversationId, json, now);
    this.db
      .query(
        `INSERT INTO product_brief_versions (conversation_id, source, content_json, created_at)
         VALUES (?, 'manual', ?, ?)`,
      )
      .run(conversationId, json, now);
  }

  createConversation(workspaceId: number, title = "Nova conversa"): ConversationRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO conversations (workspace_id, feature_id, title, status, agent_role, created_at, updated_at)
         VALUES (?, 0, ?, 'idle', 'pm', ?, ?)`,
      )
      .run(workspaceId, title.slice(0, 120), now, now);
    return this.getConversation(Number(result.lastInsertRowid))!;
  }

  getConversation(id: number): ConversationRecord | null {
    return (
      this.db
        .query<ConversationRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, feature_id AS featureId, title, status, kind, agent_role AS agentRole,
                  ticket_id AS ticketId, ticket_title AS ticketTitle, pr_url AS prUrl,
                  openhands_conversation_id AS openhandsConversationId,
                  openhands_url AS openhandsUrl, openhands_updated_at AS openhandsUpdatedAt,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM conversations WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listConversations(workspaceId: number): ConversationRecord[] {
    return this.db
      .query<ConversationRecord, [number]>(
        `SELECT id, workspace_id AS workspaceId, feature_id AS featureId, title, status, kind, agent_role AS agentRole,
                ticket_id AS ticketId, ticket_title AS ticketTitle, pr_url AS prUrl,
                openhands_conversation_id AS openhandsConversationId,
                openhands_url AS openhandsUrl, openhands_updated_at AS openhandsUpdatedAt,
                created_at AS createdAt, updated_at AS updatedAt
         FROM conversations WHERE workspace_id = ? AND status != 'resolved'
         ORDER BY updated_at DESC, id DESC`,
      )
      .all(workspaceId);
  }

  latestConversation(workspaceId: number): ConversationRecord | null {
    return (
      this.db
        .query<ConversationRecord, [number]>(
          `SELECT id, workspace_id AS workspaceId, feature_id AS featureId, title, status, kind, agent_role AS agentRole,
                  ticket_id AS ticketId, ticket_title AS ticketTitle, pr_url AS prUrl,
                  openhands_conversation_id AS openhandsConversationId,
                  openhands_url AS openhandsUrl, openhands_updated_at AS openhandsUpdatedAt,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM conversations WHERE workspace_id = ? AND status != 'resolved'
           ORDER BY updated_at DESC, id DESC LIMIT 1`,
        )
        .get(workspaceId) ?? null
    );
  }

  updateConversation(
    id: number,
    input: {
      title?: string;
      featureId?: number;
      status?: "idle" | "working" | "ticket" | "pr" | "resolved";
      kind?: "brainstorm" | "task";
      agentRole?: string;
      ticketId?: number;
      ticketTitle?: string;
      prUrl?: string;
      openhandsConversationId?: string;
      openhandsUrl?: string;
      openhandsUpdatedAt?: string;
    },
  ): ConversationRecord | null {
    const conversation = this.getConversation(id);
    if (!conversation) return null;
    this.db
      .query(
        `UPDATE conversations SET title = ?, feature_id = ?, status = ?, kind = ?, agent_role = ?, ticket_id = ?,
                ticket_title = ?, pr_url = ?, openhands_conversation_id = ?, openhands_url = ?,
                openhands_updated_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        input.title ?? conversation.title,
        input.featureId ?? conversation.featureId,
        input.status ?? conversation.status,
        input.kind ?? conversation.kind,
        input.agentRole ?? conversation.agentRole,
        input.ticketId ?? conversation.ticketId,
        input.ticketTitle ?? conversation.ticketTitle,
        input.prUrl ?? conversation.prUrl,
        input.openhandsConversationId ?? conversation.openhandsConversationId,
        input.openhandsUrl ?? conversation.openhandsUrl,
        input.openhandsUpdatedAt ?? conversation.openhandsUpdatedAt,
        new Date().toISOString(),
        id,
      );
    return this.getConversation(id);
  }

  deleteConversation(id: number): boolean {
    this.db.query("DELETE FROM conversation_messages WHERE conversation_id = ?").run(id);
    this.db.query("DELETE FROM agent_jobs WHERE conversation_id = ?").run(id);
    this.db.query("DELETE FROM conversation_features WHERE conversation_id = ?").run(id);
    this.db.query("DELETE FROM product_briefs WHERE conversation_id = ?").run(id);
    this.db.query("DELETE FROM product_brief_versions WHERE conversation_id = ?").run(id);
    const result = this.db.query("DELETE FROM conversations WHERE id = ?").run(id);
    return result.changes > 0;
  }

  createAgentJob(input: {
    conversationId: number;
    taskId?: number;
    workspaceId?: number;
    title: string;
    brief: string;
    role?: string;
    deliverable?: string;
    baseBranch?: string;
    prUrl?: string;
  }): AgentJobRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO agent_jobs (conversation_id, task_id, workspace_id, title, brief, role, deliverable, base_branch, pr_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.conversationId,
        input.taskId ?? 0,
        input.workspaceId ?? 0,
        input.title.slice(0, 120),
        input.brief,
        input.role ?? "pm",
        input.deliverable ?? "",
        input.baseBranch ?? "",
        input.prUrl ?? "",
        now,
        now,
      );
    return this.getAgentJob(Number(result.lastInsertRowid))!;
  }

  getAgentJob(id: number): AgentJobRecord | null {
    return (
      this.db
        .query<AgentJobRecord, [number]>(
          `SELECT id, conversation_id AS conversationId, task_id AS taskId, workspace_id AS workspaceId, title, brief,
                  role, deliverable, status, branch, worktree_path AS worktreePath,
                  base_branch AS baseBranch,
                  openhands_conversation_id AS openhandsConversationId,
                  openhands_url AS openhandsUrl, pr_url AS prUrl, result, error,
                  cleaned_at AS cleanedAt, merge_status AS mergeStatus, merge_actor AS mergeActor,
                  merged_at AS mergedAt, merge_source AS mergeSource,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM agent_jobs WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  listAgentJobs(conversationId?: number): AgentJobRecord[] {
    if (conversationId) {
      return this.db
        .query<AgentJobRecord, [number]>(
          `SELECT id, conversation_id AS conversationId, task_id AS taskId, workspace_id AS workspaceId, title, brief,
                  role, deliverable, status, branch, worktree_path AS worktreePath,
                  base_branch AS baseBranch,
                  openhands_conversation_id AS openhandsConversationId,
                  openhands_url AS openhandsUrl, pr_url AS prUrl, result, error,
                  cleaned_at AS cleanedAt, merge_status AS mergeStatus, merge_actor AS mergeActor,
                  merged_at AS mergedAt, merge_source AS mergeSource,
                  created_at AS createdAt, updated_at AS updatedAt
           FROM agent_jobs WHERE conversation_id = ? ORDER BY id ASC`,
        )
        .all(conversationId);
    }
    return this.db
      .query<AgentJobRecord, []>(
        `SELECT id, conversation_id AS conversationId, task_id AS taskId, workspace_id AS workspaceId, title, brief,
                role, deliverable, status, branch, worktree_path AS worktreePath,
                base_branch AS baseBranch,
                openhands_conversation_id AS openhandsConversationId,
                openhands_url AS openhandsUrl, pr_url AS prUrl, result, error,
                cleaned_at AS cleanedAt, merge_status AS mergeStatus, merge_actor AS mergeActor,
                merged_at AS mergedAt, merge_source AS mergeSource,
                created_at AS createdAt, updated_at AS updatedAt
         FROM agent_jobs ORDER BY id ASC`,
      )
      .all();
  }

  updateAgentJob(
    id: number,
    input: Partial<Pick<AgentJobRecord, "status" | "branch" | "worktreePath" | "baseBranch" | "openhandsConversationId" | "openhandsUrl" | "prUrl" | "result" | "error" | "cleanedAt" | "mergeStatus" | "mergeActor" | "mergedAt" | "mergeSource">>,
  ): AgentJobRecord | null {
    const job = this.getAgentJob(id);
    if (!job) return null;
    this.db
      .query(
        `UPDATE agent_jobs SET status = ?, branch = ?, worktree_path = ?, base_branch = ?,
                openhands_conversation_id = ?, openhands_url = ?, pr_url = ?, result = ?, error = ?,
                cleaned_at = ?, merge_status = ?, merge_actor = ?, merged_at = ?, merge_source = ?,
                updated_at = ? WHERE id = ?`,
      )
      .run(
        input.status ?? job.status,
        input.branch ?? job.branch,
        input.worktreePath ?? job.worktreePath,
        input.baseBranch ?? job.baseBranch,
        input.openhandsConversationId ?? job.openhandsConversationId,
        input.openhandsUrl ?? job.openhandsUrl,
        input.prUrl ?? job.prUrl,
        input.result ?? job.result,
        input.error ?? job.error,
        input.cleanedAt ?? job.cleanedAt,
        input.mergeStatus ?? job.mergeStatus,
        input.mergeActor ?? job.mergeActor,
        input.mergedAt ?? job.mergedAt,
        input.mergeSource ?? job.mergeSource,
        new Date().toISOString(),
        id,
      );
    return this.getAgentJob(id);
  }

  addConversationMessage(input: {
    conversationId?: number;
    role: ConversationRole;
    agentRole?: string;
    content: string;
    mode: string;
    intent?: string;
  }): ConversationMessageRecord {
    const now = new Date().toISOString();
    const conversationId = input.conversationId ?? 0;
    const agentRole = input.agentRole ?? "";
    const result = this.db
      .query(
        `INSERT INTO conversation_messages (conversation_id, role, agent_role, content, mode, intent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(conversationId, input.role, agentRole, input.content, input.mode, input.intent ?? "", now);
    if (conversationId) {
      this.db
        .query(
          "UPDATE conversations SET updated_at = ?, agent_role = CASE WHEN ? != '' THEN ? ELSE agent_role END WHERE id = ?",
        )
        .run(now, agentRole, agentRole, conversationId);
    }
    return {
      id: Number(result.lastInsertRowid),
      conversationId,
      role: input.role,
      agentRole,
      content: input.content,
      mode: input.mode,
      intent: input.intent ?? "",
      createdAt: now,
    };
  }

  listConversationMessages(limit = 80, conversationId?: number): ConversationMessageRecord[] {
    const rows =
      conversationId === undefined
        ? this.db
            .query<ConversationMessageRecord, [number]>(
              `SELECT id, conversation_id AS conversationId, role, agent_role AS agentRole, content, mode, intent, created_at AS createdAt
               FROM conversation_messages ORDER BY id DESC LIMIT ?`,
            )
            .all(limit)
        : this.db
            .query<ConversationMessageRecord, [number, number]>(
              `SELECT id, conversation_id AS conversationId, role, agent_role AS agentRole, content, mode, intent, created_at AS createdAt
               FROM conversation_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?`,
            )
            .all(conversationId, limit);
    return rows.reverse();
  }

  createBrainstormSession(input: {
    title: string;
    workspaceId: number;
    workspaceName: string;
  }): BrainstormSessionRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO brainstorm_sessions (title, workspace_id, workspace_name, status, created_at, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)`,
      )
      .run(input.title, input.workspaceId, input.workspaceName, now, now);
    return this.getBrainstormSession(Number(result.lastInsertRowid))!;
  }

  listBrainstormSessions(workspaceId?: number): BrainstormSessionRecord[] {
    const rows =
      workspaceId === undefined
        ? this.db
            .query<BrainstormSessionRecord, []>(
              `SELECT id, title, workspace_id AS workspaceId, workspace_name AS workspaceName,
                      status, created_at AS createdAt, updated_at AS updatedAt
               FROM brainstorm_sessions ORDER BY updated_at DESC, id DESC`,
            )
            .all()
        : this.db
            .query<BrainstormSessionRecord, [number]>(
              `SELECT id, title, workspace_id AS workspaceId, workspace_name AS workspaceName,
                      status, created_at AS createdAt, updated_at AS updatedAt
               FROM brainstorm_sessions WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC`,
            )
            .all(workspaceId);
    return rows;
  }

  getBrainstormSession(id: number): BrainstormSessionRecord | null {
    return (
      this.db
        .query<BrainstormSessionRecord, [number]>(
          `SELECT id, title, workspace_id AS workspaceId, workspace_name AS workspaceName,
                  status, created_at AS createdAt, updated_at AS updatedAt
           FROM brainstorm_sessions WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  latestActiveBrainstorm(workspaceId: number): BrainstormSessionRecord | null {
    return (
      this.db
        .query<BrainstormSessionRecord, [number]>(
          `SELECT id, title, workspace_id AS workspaceId, workspace_name AS workspaceName,
                  status, created_at AS createdAt, updated_at AS updatedAt
           FROM brainstorm_sessions WHERE workspace_id = ? AND status = 'active'
           ORDER BY updated_at DESC, id DESC LIMIT 1`,
        )
        .get(workspaceId) ?? null
    );
  }

  addBrainstormNote(sessionId: number, content: string): BrainstormNoteRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query("INSERT INTO brainstorm_notes (session_id, content, created_at) VALUES (?, ?, ?)")
      .run(sessionId, content, now);
    this.db
      .query("UPDATE brainstorm_sessions SET updated_at = ? WHERE id = ?")
      .run(now, sessionId);
    return {
      id: Number(result.lastInsertRowid),
      sessionId,
      content,
      createdAt: now,
    };
  }

  listBrainstormNotes(sessionId: number): BrainstormNoteRecord[] {
    return this.db
      .query<BrainstormNoteRecord, [number]>(
        `SELECT id, session_id AS sessionId, content, created_at AS createdAt
         FROM brainstorm_notes WHERE session_id = ? ORDER BY id ASC`,
      )
      .all(sessionId);
  }

  closeBrainstormSession(id: number): BrainstormSessionRecord | null {
    this.db
      .query("UPDATE brainstorm_sessions SET status = 'closed', updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return this.getBrainstormSession(id);
  }

  addWorkspace(input: {
    name: string;
    rootUrl: string;
    branch: string;
    path: string;
    status: WorkspaceStatus;
  }): WorkspaceRecord {
    const now = new Date().toISOString();
    const result = this.db
      .query(
        `INSERT INTO workspaces (name, root_url, branch, path, status, error, active, created_at, last_synced_at)
         VALUES (?, ?, ?, ?, ?, '', 0, ?, '')`,
      )
      .run(input.name, input.rootUrl, input.branch, input.path, input.status, now);
    return this.getWorkspace(Number(result.lastInsertRowid))!;
  }

  listWorkspaces(): WorkspaceRecord[] {
    return this.db
      .query<WorkspaceRecord, []>(
        `SELECT id, name, root_url AS rootUrl, branch, path, status, error, active,
                created_at AS createdAt, last_synced_at AS lastSyncedAt
         FROM workspaces ORDER BY id ASC`,
      )
      .all();
  }

  getWorkspace(id: number): WorkspaceRecord | null {
    return (
      this.db
        .query<WorkspaceRecord, [number]>(
          `SELECT id, name, root_url AS rootUrl, branch, path, status, error, active,
                  created_at AS createdAt, last_synced_at AS lastSyncedAt
           FROM workspaces WHERE id = ?`,
        )
        .get(id) ?? null
    );
  }

  activeWorkspace(): WorkspaceRecord | null {
    return (
      this.db
        .query<WorkspaceRecord, []>(
          `SELECT id, name, root_url AS rootUrl, branch, path, status, error, active,
                  created_at AS createdAt, last_synced_at AS lastSyncedAt
           FROM workspaces WHERE active = 1 LIMIT 1`,
        )
        .get() ?? null
    );
  }

  setWorkspaceStatus(id: number, status: WorkspaceStatus, error = ""): void {
    this.db.query("UPDATE workspaces SET status = ?, error = ? WHERE id = ?").run(status, error, id);
  }

  markWorkspaceSynced(id: number): void {
    this.db
      .query("UPDATE workspaces SET status = 'ready', error = '', last_synced_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
  }

  setActiveWorkspace(id: number): void {
    const tx = this.db.transaction(() => {
      this.db.query("UPDATE workspaces SET active = 0").run();
      this.db.query("UPDATE workspaces SET active = 1 WHERE id = ?").run(id);
    });
    tx();
  }

  deleteWorkspace(id: number): void {
    const tx = this.db.transaction(() => {
      this.db.query("DELETE FROM workspace_repos WHERE workspace_id = ?").run(id);
      this.db.query("DELETE FROM workspaces WHERE id = ?").run(id);
    });
    tx();
  }

  addWorkspaceRepo(input: {
    workspaceId: number;
    name: string;
    url: string;
    path: string;
    branch: string;
  }): WorkspaceRepoRecord {
    const result = this.db
      .query(
        `INSERT INTO workspace_repos (workspace_id, name, url, path, branch, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.workspaceId,
        input.name,
        input.url,
        input.path,
        input.branch,
        new Date().toISOString(),
      );
    return this.listWorkspaceRepos(input.workspaceId).find(
      (repo) => repo.id === Number(result.lastInsertRowid),
    )!;
  }

  listWorkspaceRepos(workspaceId: number): WorkspaceRepoRecord[] {
    return this.db
      .query<WorkspaceRepoRecord, [number]>(
        `SELECT id, workspace_id AS workspaceId, name, url, path, branch,
                created_at AS createdAt
         FROM workspace_repos WHERE workspace_id = ? ORDER BY id ASC`,
      )
      .all(workspaceId);
  }

  deleteWorkspaceRepo(id: number): void {
    this.db.query("DELETE FROM workspace_repos WHERE id = ?").run(id);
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
