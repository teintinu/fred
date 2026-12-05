import { basename } from "node:path";
import { spawnSync } from "node:child_process";

export interface DiffLine {
  kind: "add" | "del" | "ctx" | "hunk";
  text: string;
}

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface RepoDiff {
  repo: string;
  branch: string;
  summary: string;
  files: DiffFile[];
}

export interface DiffSnapshot {
  source: "git" | "demo";
  branch: string;
  updatedAt: string;
  repos: RepoDiff[];
}

export interface MetricPoint {
  label: string;
  value: number;
}

export interface Metric {
  id: string;
  label: string;
  unit: string;
  description: string;
  points: MetricPoint[];
}

export interface PrototypeInfo {
  id: string;
  title: string;
  note: string;
  url: string;
  accent: string;
}

const DEMO: RepoDiff[] = [
  {
    repo: "web-frontend",
    branch: "feat/voice-orb",
    summary: "Orbe reativo e palco visual sob demanda.",
    files: [
      {
        path: "src/voice/orb.tsx",
        additions: 28,
        deletions: 4,
        lines: [
          { kind: "hunk", text: "@@ -1,7 +1,31 @@" },
          { kind: "ctx", text: " export function Orb({ state }: OrbProps) {" },
          { kind: "del", text: "   return <div className=\"orb\" />" },
          { kind: "add", text: "   const level = useAudioLevel({ active: state === \"listening\" })" },
          { kind: "add", text: "   const scale = 1 + Math.min(level * 0.45, 0.3)" },
          { kind: "add", text: "   return (" },
          { kind: "add", text: "     <canvas" },
          { kind: "add", text: "       className=\"orb\"" },
          { kind: "add", text: "       data-state={state}" },
          { kind: "add", text: "       style={{ transform: `scale(${scale})` }}" },
          { kind: "add", text: "     />" },
          { kind: "add", text: "   )" },
          { kind: "ctx", text: " }" },
        ],
      },
      {
        path: "src/voice/useVoiceSession.ts",
        additions: 41,
        deletions: 9,
        lines: [
          { kind: "hunk", text: "@@ -12,9 +12,41 @@" },
          { kind: "ctx", text: " export function useVoiceSession() {" },
          { kind: "add", text: "   const [provider, setProvider] = useState<ProviderId>(\"browser\")" },
          { kind: "add", text: "   const start = useCallback(async () => {" },
          { kind: "add", text: "     const session = await api.voice.createSession()" },
          { kind: "add", text: "     if (session.mode === \"realtime\") return connectRealtime(session)" },
          { kind: "add", text: "     return connectBrowser(session)" },
          { kind: "add", text: "   }, [])" },
          { kind: "ctx", text: " }" },
        ],
      },
    ],
  },
  {
    repo: "backend-api",
    branch: "feat/command-router",
    summary: "Roteador de comandos com ações estruturadas para o cliente.",
    files: [
      {
        path: "src/router.ts",
        additions: 63,
        deletions: 12,
        lines: [
          { kind: "hunk", text: "@@ -8,12 +8,63 @@" },
          { kind: "ctx", text: " export async function handleCommand(input: string) {" },
          { kind: "add", text: "   const intent = detectIntent(input)" },
          { kind: "add", text: "   if (intent === \"canvas.diff\") {" },
          { kind: "add", text: "     return { reply: \"Abrindo o diff...\", actions: [diffAction()] }" },
          { kind: "add", text: "   }" },
          { kind: "del", text: "   return { reply: \"Não entendi.\" }" },
          { kind: "ctx", text: " }" },
        ],
      },
    ],
  },
  {
    repo: "core-sdk",
    branch: "feat/provider-ports",
    summary: "Contratos de voz, LLM, Git e issues independentes de fornecedor.",
    files: [
      {
        path: "src/ports/voice.ts",
        additions: 19,
        deletions: 0,
        lines: [
          { kind: "hunk", text: "@@ -0,0 +1,19 @@" },
          { kind: "add", text: " export interface VoiceProvider {" },
          { kind: "add", text: "   descriptor: ProviderDescriptor" },
          { kind: "add", text: "   createSession(): Promise<VoiceSession>" },
          { kind: "add", text: " }" },
          { kind: "add", text: "" },
          { kind: "add", text: " export interface VoiceSession {" },
          { kind: "add", text: "   mode: \"browser\" | \"realtime\"" },
          { kind: "add", text: "   realtime?: RealtimeHandshake" },
          { kind: "add", text: " }" },
        ],
      },
    ],
  },
];

const METRICS: Metric[] = [
  {
    id: "coverage",
    label: "Cobertura de testes",
    unit: "%",
    description: "Percentual de linhas cobertas no monorepo, por semana.",
    points: [
      { label: "S1", value: 61 },
      { label: "S2", value: 64 },
      { label: "S3", value: 66 },
      { label: "S4", value: 70 },
      { label: "S5", value: 73 },
      { label: "S6", value: 76 },
    ],
  },
  {
    id: "lead-time",
    label: "Tempo de entrega",
    unit: "h",
    description: "Da abertura da issue ao merge do PO, em horas.",
    points: [
      { label: "S1", value: 52 },
      { label: "S2", value: 44 },
      { label: "S3", value: 39 },
      { label: "S4", value: 31 },
      { label: "S5", value: 28 },
      { label: "S6", value: 24 },
    ],
  },
  {
    id: "voice-latency",
    label: "Latência da voz",
    unit: "ms",
    description: "Fim da fala do PO até o primeiro áudio da resposta.",
    points: [
      { label: "S1", value: 900 },
      { label: "S2", value: 780 },
      { label: "S3", value: 650 },
      { label: "S4", value: 520 },
      { label: "S5", value: 480 },
      { label: "S6", value: 430 },
    ],
  },
  {
    id: "deploys",
    label: "Deploys por semana",
    unit: "un",
    description: "Publicações em alfa, beta e produção somadas.",
    points: [
      { label: "S1", value: 3 },
      { label: "S2", value: 5 },
      { label: "S3", value: 4 },
      { label: "S4", value: 6 },
      { label: "S5", value: 8 },
      { label: "S6", value: 7 },
    ],
  },
  {
    id: "throughput",
    label: "Throughput da squad",
    unit: "PRs",
    description: "Pull requests entregues por semana somando todos os papéis.",
    points: [
      { label: "S1", value: 4 },
      { label: "S2", value: 6 },
      { label: "S3", value: 9 },
      { label: "S4", value: 7 },
      { label: "S5", value: 11 },
      { label: "S6", value: 12 },
    ],
  },
];

export const PROTOTYPES: PrototypeInfo[] = [
  {
    id: "A",
    title: "Orbe central",
    note: "Tela limpa com orbe grande, transcrição discreta e canvas sobreposto.",
    url: "/prototypes/vA.html",
    accent: "#7cf7a0",
  },
  {
    id: "B",
    title: "Onda sonora",
    note: "Faixa de áudio no rodapé e cartões de status em volta do orbe.",
    url: "/prototypes/vB.html",
    accent: "#7cc8f7",
  },
  {
    id: "C",
    title: "Palco expandido",
    note: "Orbe menor no canto e painel visual sempre visível ao lado.",
    url: "/prototypes/vC.html",
    accent: "#f7c77c",
  },
];

export function listMetrics(): Metric[] {
  return METRICS;
}

export function findMetric(query: string): Metric | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  return (
    METRICS.find((metric) => metric.label.toLowerCase() === needle) ??
    METRICS.find((metric) => metric.id === needle) ??
    METRICS.find((metric) => metric.label.toLowerCase().includes(needle)) ??
    METRICS.find((metric) => needle.includes(metric.label.toLowerCase())) ??
    null
  );
}

function parseUnifiedDiff(raw: string, repo: string, branch: string): RepoDiff {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;

  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/ b\/(.+)$/);
      current = { path: match?.[1] ?? line, additions: 0, deletions: 0, lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("@@")) {
      current.lines.push({ kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      current.additions += 1;
      current.lines.push({ kind: "add", text: line });
      continue;
    }
    if (line.startsWith("-") && !line.startsWith("---")) {
      current.deletions += 1;
      current.lines.push({ kind: "del", text: line });
      continue;
    }
    if (current.lines.length > 0) current.lines.push({ kind: "ctx", text: line });
  }

  const visible = files.filter((file) => file.lines.length > 0);
  const additions = visible.reduce((total, file) => total + file.additions, 0);
  const deletions = visible.reduce((total, file) => total + file.deletions, 0);
  return {
    repo,
    branch,
    summary: `${visible.length} arquivo(s) alterado(s), +${additions} / -${deletions}.`,
    files: visible,
  };
}

export function loadDiff(workspaceRoot: string, branchHint = "workspace"): DiffSnapshot {
  const demoSnapshot: DiffSnapshot = {
    source: "demo",
    branch: branchHint,
    updatedAt: new Date().toISOString(),
    repos: DEMO,
  };

  try {
    const gitDir = spawnSync("git", ["-C", workspaceRoot, "rev-parse", "--git-dir"], {
      encoding: "utf8",
      timeout: 3_000,
    });
    if (gitDir.status !== 0) return demoSnapshot;

    const branchResult = spawnSync("git", ["-C", workspaceRoot, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      timeout: 3_000,
    });
    const status = spawnSync("git", ["-C", workspaceRoot, "status", "--porcelain"], {
      encoding: "utf8",
      timeout: 5_000,
    });
    const diff = spawnSync(
      "git",
      ["-C", workspaceRoot, "diff", "--no-color", "--unified=2"],
      { encoding: "utf8", timeout: 8_000, maxBuffer: 2_000_000 },
    );
    if (diff.status !== 0 || !status.stdout.trim()) return demoSnapshot;
    const repo = basename(workspaceRoot) || "workspace";
    const parsed = parseUnifiedDiff(diff.stdout, repo, branchResult.stdout.trim() || branchHint);
    if (parsed.files.length === 0) {
      const untracked = spawnSync("git", ["-C", workspaceRoot, "ls-files", "--others", "--exclude-standard"], {
        encoding: "utf8",
        timeout: 5_000,
      });
      const names = untracked.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (names.length === 0) return demoSnapshot;
      return {
        source: "git",
        branch: branchResult.stdout.trim() || branchHint,
        updatedAt: new Date().toISOString(),
        repos: [
          {
            repo,
            branch: branchResult.stdout.trim() || branchHint,
            summary: `${names.length} arquivo(s) novo(s) ainda não rastreado(s).`,
            files: names.map((path) => ({
              path,
              additions: 0,
              deletions: 0,
              lines: [{ kind: "ctx", text: "Arquivo novo, ainda sem diff de conteúdo." }],
            })),
          },
        ],
      };
    }
    return {
      source: "git",
      branch: branchResult.stdout.trim() || branchHint,
      updatedAt: new Date().toISOString(),
      repos: [parsed],
    };
  } catch {
    return demoSnapshot;
  }
}
