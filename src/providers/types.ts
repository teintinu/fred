export type Capability = "voice" | "llm" | "runtime" | "scm" | "issues";

export interface ProviderDescriptor {
  id: string;
  label: string;
  capability: Capability;
  kind: string;
  available: boolean;
  reason: string;
  docs: string;
  vision?: boolean;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface RealtimeHandshake {
  url: string;
  token: string;
  model: string;
  protocol: "openai" | "gemini";
  expiresAt?: string;
}

export interface VoiceSession {
  provider: string;
  mode: "browser" | "realtime";
  language: string;
  speech: {
    stt: string;
    tts: string;
    voiceHint: string;
  };
  realtime?: RealtimeHandshake;
  note: string;
}

export interface VoiceProvider {
  descriptor: ProviderDescriptor;
  createSession(): Promise<VoiceSession>;
}

export interface LlmImage {
  name: string;
  mime: string;
  dataBase64: string;
}

export interface LlmProvider {
  descriptor: ProviderDescriptor;
  complete(input: { system: string; messages: ChatMessage[]; images?: LlmImage[] }): Promise<string>;
}

export interface RuntimeStatus {
  ok: boolean;
  detail: string;
}

export interface RuntimeProvider {
  descriptor: ProviderDescriptor;
  status(): Promise<RuntimeStatus>;
  openUrl: string | null;
}

export interface RepositoryInfo {
  name: string;
  fullName: string;
  webUrl: string;
  defaultBranch: string;
}

export interface ScmProvider {
  descriptor: ProviderDescriptor;
  listRepositories(limit: number): Promise<RepositoryInfo[]>;
}

export interface IssueTrackerProvider {
  descriptor: ProviderDescriptor;
  listProjects(limit: number): Promise<Array<{ id: string; name: string }>>;
}

export interface ProviderCatalog {
  voice: VoiceProvider[];
  llm: LlmProvider[];
  runtime: RuntimeProvider[];
  scm: ScmProvider[];
  issues: IssueTrackerProvider[];
}

export interface ActiveProviders {
  voice: string;
  llm: string;
  runtime: string;
  scm: string;
  issues: string;
}
