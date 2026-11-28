import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/idle-session";

export type ChatGPTUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

export type AuthenticatedUser = ChatGPTUser;

const SIGN_IN_PATH = "/auth/google";
const SIGN_OUT_PATH = "/auth/logout";
const LEGACY_RESERVED_PATHS = new Set([
  "/signin-with-chatgpt",
  "/signout-with-chatgpt",
  "/callback",
]);

export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const session = await getActiveSession();
  if (!session) return null;
  return {
    userId: session.userId,
    displayName: session.displayName,
    email: session.email,
    fullName: session.fullName,
  };
}

export async function getChatGPTUser(): Promise<ChatGPTUser | null> {
  return getAuthenticatedUser();
}

export async function requireChatGPTUser(
  returnTo: string,
): Promise<ChatGPTUser> {
  const user = await getAuthenticatedUser();
  if (user) return user;

  redirect(appSessionPath(returnTo));
}

export function appSessionPath(returnTo: string): string {
  return `/session?return_to=${encodeURIComponent(safeRelativeReturnPath(returnTo))}`;
}

export function googleSignInPath(returnTo: string): string {
  const safeReturnTo = safeRelativeReturnPath(returnTo);
  return `${SIGN_IN_PATH}?return_to=${encodeURIComponent(safeReturnTo)}`;
}

export function chatGPTSignInPath(returnTo: string): string {
  return googleSignInPath(returnTo);
}

export function chatGPTSignOutPath(returnTo = "/"): string {
  return `${SIGN_OUT_PATH}?return_to=${encodeURIComponent(safeRelativeReturnPath(returnTo))}`;
}

export function safeRelativeReturnPath(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/";

  let url: URL;
  try {
    url = new URL(value, "https://app.local");
  } catch {
    return "/";
  }
  if (url.origin !== "https://app.local") return "/";
  if (isReservedAuthPath(url.pathname)) return "/";

  return `${url.pathname}${url.search}${url.hash}`;
}

function isReservedAuthPath(pathname: string): boolean {
  return (
    LEGACY_RESERVED_PATHS.has(pathname) ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname === "/session" ||
    pathname.startsWith("/session/") ||
    pathname.startsWith("/api/session/")
  );
}
