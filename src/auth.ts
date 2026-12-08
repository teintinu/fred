import { createHmac, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "./config";

const COOKIE = "fred_session";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function encode(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSessionCookie(config: AppConfig): string {
  const payload = encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS }));
  const value = `${payload}.${sign(payload, config.sessionSecret)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}${config.env === "production" ? "; Secure" : ""}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function authenticated(request: Request, config: AppConfig): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  const item = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  if (!item) return false;
  const value = item.slice(COOKIE.length + 1);
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return false;
  const expected = sign(payload, config.sessionSecret);
  if (signature.length !== expected.length) return false;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: number };
    return typeof data.exp === "number" && data.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function validAccessCode(value: string, expected: string): boolean {
  if (!expected) return false;
  const a = Buffer.from(value);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
