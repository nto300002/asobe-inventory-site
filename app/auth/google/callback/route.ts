import { cookies } from "next/headers";
import { safeRelativeReturnPath } from "@/app/chatgpt-auth";
import {
  OIDC_STATE_COOKIE,
  clearOidcStateCookie,
  consumeOidcAuthState,
  exchangeGoogleCodeAndVerify,
  readOidcConfig,
} from "@/lib/google-oidc";
import { endSession, isSecureRequest, sessionCookie, startSession } from "@/lib/idle-session";
import { bootstrapOwner } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

function redirectWithError(request: Request, errorCode: string, secure: boolean) {
  const headers = new Headers({
    Location: new URL(`/session?error=${encodeURIComponent(errorCode)}`, request.url).toString(),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  headers.append("Set-Cookie", clearOidcStateCookie(secure));
  return new Response(null, { status: 303, headers });
}

export async function GET(request: Request) {
  const secure = isSecureRequest(request);
  const config = readOidcConfig();
  if (!config) {
    return redirectWithError(request, "oidc_not_configured", secure);
  }

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error");
  if (providerError) {
    return redirectWithError(request, "google_denied", secure);
  }

  const code = url.searchParams.get("code")?.trim() ?? "";
  const state = url.searchParams.get("state")?.trim() ?? "";
  const cookieState = (await cookies()).get(OIDC_STATE_COOKIE)?.value?.trim() ?? "";

  if (!code || !state || !cookieState || state !== cookieState) {
    return redirectWithError(request, "invalid_state", secure);
  }

  const stored = await consumeOidcAuthState(state);
  if (!stored) {
    return redirectWithError(request, "expired_state", secure);
  }

  try {
    const user = await exchangeGoogleCodeAndVerify({
      code,
      codeVerifier: stored.codeVerifier,
      expectedNonce: stored.nonce,
      requestUrl: request.url,
      config,
    });

    await endSession();
    const token = await startSession({
      userId: user.userId,
      email: user.email,
      displayName: user.displayName,
    });
    await bootstrapOwner(user);

    const returnTo = safeRelativeReturnPath(stored.returnTo);
    const headers = new Headers({
      Location: new URL(returnTo, request.url).toString(),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    headers.append("Set-Cookie", clearOidcStateCookie(secure));
    headers.append("Set-Cookie", sessionCookie(token, secure));
    return new Response(null, { status: 303, headers });
  } catch (error) {
    console.error("Google OIDC callback failed", error instanceof Error ? error.message : String(error));
    return redirectWithError(request, "auth_failed", secure);
  }
}
