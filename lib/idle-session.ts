import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import {
  IDLE_LIMIT_MS,
  getActiveSession as getActiveSessionInDb,
  sessionExpiresAt as sessionExpiresAtInDb,
  startSession as startSessionInDb,
  touchSession as touchSessionInDb,
  endSession as endSessionInDb,
  revokeUserSessions as revokeUserSessionsInDb,
} from "./idle-session-core.mjs";

export { IDLE_LIMIT_MS };
export const SESSION_COOKIE = "asobe_inv_session";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

export type ActiveSession = {
  userId: string;
  email: string;
  displayName: string;
  fullName: string | null;
  expiresAt: number;
};

function db(): D1Database {
  if (!env.DB) throw new Error("D1 binding DB unavailable");
  return env.DB;
}

async function requestToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export function isSecureRequest(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim().toLowerCase() === "https";
  return new URL(request.url).protocol === "https:";
}

export async function getActiveSession(): Promise<ActiveSession | null> {
  return getActiveSessionInDb(db(), await requestToken());
}

export async function sessionExpiresAt(userId?: string): Promise<number | null> {
  return sessionExpiresAtInDb(db(), await requestToken(), userId);
}

export async function hasActiveSession(userId?: string): Promise<boolean> {
  return (await sessionExpiresAt(userId)) !== null;
}

export async function startSession(
  user: string | { userId: string; email: string; displayName: string },
): Promise<string> {
  return startSessionInDb(db(), user);
}

export async function touchSession(userId?: string): Promise<boolean> {
  return touchSessionInDb(db(), await requestToken(), userId);
}

export async function endSession(): Promise<void> {
  return endSessionInDb(db(), await requestToken());
}

export async function revokeUserSessions(userId: string): Promise<void> {
  return revokeUserSessionsInDb(db(), userId);
}

export function sessionCookie(token: string, secure = true): string {
  const secureAttr = secure ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secureAttr}`;
}

export function clearSessionCookie(secure = true): string {
  const secureAttr = secure ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureAttr}`;
}
