import { env } from "cloudflare:workers";
import {
  GOOGLE_JWKS_URL,
  GOOGLE_TOKEN_URL,
  buildGoogleAuthorizeUrl,
  generatePkcePair,
  generateRandomToken,
  resolveCallbackUrl,
  sha256Hex,
  verifyGoogleIdToken,
} from "./google-oidc-core.mjs";

export const OIDC_STATE_COOKIE = "asobe_inv_oidc_state";
const OIDC_STATE_TTL_MS = 10 * 60 * 1000;
const JWKS_DEFAULT_TTL_MS = 60 * 60 * 1000;

let cachedJwks: { keys: unknown[]; expiresAtMs: number } | null = null;

export type OidcConfig = {
  clientId: string;
  clientSecret: string;
  appOrigin?: string;
};

export function readOidcConfig(): OidcConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    clientSecret,
    appOrigin: env.APP_ORIGIN?.trim() || undefined,
  };
}

export function oidcStateCookie(state: string, secure = true): string {
  const secureAttr = secure ? "; Secure" : "";
  return `${OIDC_STATE_COOKIE}=${state}; Path=/auth/google/callback; Max-Age=600; HttpOnly; SameSite=Lax${secureAttr}`;
}

export function clearOidcStateCookie(secure = true): string {
  const secureAttr = secure ? "; Secure" : "";
  return `${OIDC_STATE_COOKIE}=; Path=/auth/google/callback; Max-Age=0; HttpOnly; SameSite=Lax${secureAttr}`;
}

function db(): D1Database {
  if (!env.DB) throw new Error("D1 binding DB unavailable");
  return env.DB;
}

export async function beginGoogleLogin(requestUrl: string, returnTo: string, config: OidcConfig) {
  const state = generateRandomToken(32);
  const nonce = generateRandomToken(32);
  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const now = Date.now();
  const expiresAtMs = now + OIDC_STATE_TTL_MS;
  const stateHash = await sha256Hex(state);

  await db().batch([
    db().prepare("DELETE FROM oidc_auth_states WHERE expires_at_ms <= ?").bind(now),
    db()
      .prepare(
        "INSERT INTO oidc_auth_states (state_hash, nonce, code_verifier, return_to, expires_at_ms) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(stateHash, nonce, codeVerifier, returnTo, expiresAtMs),
  ]);

  const redirectUri = resolveCallbackUrl(requestUrl, config.appOrigin);
  const authorizeUrl = buildGoogleAuthorizeUrl({
    clientId: config.clientId,
    redirectUri,
    state,
    nonce,
    codeChallenge,
  });
  return { state, authorizeUrl };
}

export async function consumeOidcAuthState(state: string): Promise<{
  nonce: string;
  codeVerifier: string;
  returnTo: string;
} | null> {
  if (!state) return null;
  const now = Date.now();
  const stateHash = await sha256Hex(state);
  const [selectResult, deleteResult] = await db().batch([
    db()
      .prepare(
        "SELECT nonce, code_verifier AS codeVerifier, return_to AS returnTo FROM oidc_auth_states WHERE state_hash = ? AND expires_at_ms > ?",
      )
      .bind(stateHash, now),
    db().prepare("DELETE FROM oidc_auth_states WHERE state_hash = ? AND expires_at_ms > ?").bind(stateHash, now),
  ]);

  const row = (selectResult.results?.[0] ?? null) as {
    nonce: string;
    codeVerifier: string;
    returnTo: string;
  } | null;
  if (!row || (deleteResult.meta.changes ?? 0) !== 1) return null;
  return row;
}

async function fetchGoogleJwks(forceRefresh = false): Promise<{ keys: unknown[] }> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAtMs > now) {
    return { keys: cachedJwks.keys };
  }
  const response = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Google JWKS: HTTP ${response.status}`);
  }
  const data = (await response.json()) as { keys?: unknown[] };
  if (!Array.isArray(data.keys)) {
    throw new Error("Invalid Google JWKS response");
  }
  const maxAgeMatch = response.headers.get("cache-control")?.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : JWKS_DEFAULT_TTL_MS;
  cachedJwks = { keys: data.keys, expiresAtMs: now + ttlMs };
  return { keys: data.keys };
}

export async function exchangeGoogleCodeAndVerify({
  code,
  codeVerifier,
  expectedNonce,
  requestUrl,
  config,
}: {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
  requestUrl: string;
  config: OidcConfig;
}) {
  const redirectUri = resolveCallbackUrl(requestUrl, config.appOrigin);
  const body = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
    code_verifier: codeVerifier,
  });
  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) {
    throw new Error(`Google token exchange failed: HTTP ${tokenResponse.status}`);
  }
  const tokenData = (await tokenResponse.json()) as { id_token?: unknown };
  if (typeof tokenData.id_token !== "string" || !tokenData.id_token) {
    throw new Error("Google token response did not include id_token");
  }

  let jwks = await fetchGoogleJwks(false);
  try {
    return await verifyGoogleIdToken({
      idToken: tokenData.id_token,
      expectedClientId: config.clientId,
      expectedNonce,
      jwks,
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "UNKNOWN_KID") {
      jwks = await fetchGoogleJwks(true);
      return await verifyGoogleIdToken({
        idToken: tokenData.id_token,
        expectedClientId: config.clientId,
        expectedNonce,
        jwks,
      });
    }
    throw error;
  }
}
