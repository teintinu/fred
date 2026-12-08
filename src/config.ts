import { resolve } from "node:path";

export interface AppConfig {
  port: number;
  dataDir: string;
  accessCode: string;
  sessionSecret: string;
  dhUrl: string;
  dhToken: string;
  githubClientId: string;
  githubClientSecret: string;
  githubCallbackUrl: string;
  publicDir: string;
  env: string;
}

function env(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const dataDir = resolve(overrides.dataDir ?? env("DATA_DIR", resolve(process.cwd(), "data")));
  return {
    port: overrides.port ?? Number(env("PORT", "17010")),
    dataDir,
    accessCode: overrides.accessCode ?? env("FRED_ACCESS_CODE"),
    sessionSecret: overrides.sessionSecret ?? env("FRED_SESSION_SECRET", "dev-only-session-secret"),
    dhUrl: overrides.dhUrl ?? env("DH_URL", "http://127.0.0.1:8090"),
    dhToken: overrides.dhToken ?? env("DH_TOKEN"),
    githubClientId: overrides.githubClientId ?? env("GITHUB_OAUTH_CLIENT_ID"),
    githubClientSecret: overrides.githubClientSecret ?? env("GITHUB_OAUTH_CLIENT_SECRET"),
    githubCallbackUrl:
      overrides.githubCallbackUrl ?? env("GITHUB_OAUTH_CALLBACK_URL", "https://fred.teintinu.com/auth/github/callback"),
    publicDir: overrides.publicDir ?? resolve(process.cwd(), "public"),
    env: overrides.env ?? env("NODE_ENV", "development"),
  };
}
