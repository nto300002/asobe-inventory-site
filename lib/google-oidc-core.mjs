export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);

const CLOCK_SKEW_SEC = 60;
const MAX_FUTURE_IAT_SEC = 300;

export function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Invalid base64url encoding");
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function generateRandomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function generatePkcePair() {
  const codeVerifier = generateRandomToken(32);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  const codeChallenge = base64UrlEncode(new Uint8Array(digest));
  return { codeVerifier, codeChallenge };
}

export function resolveAppOrigin(requestUrl, configuredOrigin) {
  const trimmed = typeof configuredOrigin === "string" ? configuredOrigin.trim() : "";
  if (trimmed) {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("APP_ORIGIN must use http or https");
    }
    return parsed.origin;
  }
  return new URL(requestUrl).origin;
}

export function resolveCallbackUrl(requestUrl, configuredOrigin) {
  return `${resolveAppOrigin(requestUrl, configuredOrigin)}/auth/google/callback`;
}

export function buildGoogleAuthorizeUrl({ clientId, redirectUri, state, nonce, codeChallenge }) {
  if (!clientId || !redirectUri || !state || !nonce || !codeChallenge) {
    throw new Error("Missing required OIDC authorization parameters");
  }
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export function parseJwtPart(part) {
  const text = new TextDecoder().decode(base64UrlDecode(part));
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JWT part must be a JSON object");
  }
  return parsed;
}

export function stripOaiAuthHeaders(request) {
  let hasOaiHeader = false;
  for (const key of request.headers.keys()) {
    if (key.toLowerCase().startsWith("oai-authenticated-user-")) {
      hasOaiHeader = true;
      break;
    }
  }
  if (!hasOaiHeader) return request;

  const cleaned = new Headers(request.headers);
  for (const key of Array.from(cleaned.keys())) {
    if (key.toLowerCase().startsWith("oai-authenticated-user-")) {
      cleaned.delete(key);
    }
  }
  return new Request(request, { headers: cleaned });
}

export async function verifyGoogleIdToken({
  idToken,
  expectedClientId,
  expectedNonce,
  jwks,
  nowSec = Math.floor(Date.now() / 1000),
}) {
  if (typeof idToken !== "string") throw new Error("ID token is missing");
  if (!expectedClientId) throw new Error("GOOGLE_CLIENT_ID is missing");
  if (!expectedNonce) throw new Error("Expected nonce is missing");

  const parts = idToken.split(".");
  if (parts.length !== 3) throw new Error("Malformed ID token");
  const [headerPart, payloadPart, signaturePart] = parts;

  const header = parseJwtPart(headerPart);
  if (header.alg !== "RS256") {
    throw new Error(`Unsupported ID token algorithm: ${String(header.alg ?? "none")}`);
  }
  if (typeof header.kid !== "string" || !header.kid) {
    throw new Error("ID token is missing kid header");
  }

  const keys = Array.isArray(jwks?.keys) ? jwks.keys : [];
  const jwk = keys.find(
    (entry) =>
      entry &&
      entry.kid === header.kid &&
      entry.kty === "RSA" &&
      (entry.use === undefined || entry.use === "sig") &&
      (entry.alg === undefined || entry.alg === "RS256"),
  );
  if (!jwk) {
    const error = new Error(`No matching JWKS key for kid: ${header.kid}`);
    error.code = "UNKNOWN_KID";
    throw error;
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const signature = base64UrlDecode(signaturePart);
  const validSignature = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, signingInput);
  if (!validSignature) {
    throw new Error("Invalid ID token signature");
  }

  const payload = parseJwtPart(payloadPart);
  if (typeof payload.iss !== "string" || !GOOGLE_ISSUERS.has(payload.iss)) {
    throw new Error("Invalid ID token issuer");
  }

  const audValid =
    payload.aud === expectedClientId ||
    (Array.isArray(payload.aud) && payload.aud.includes(expectedClientId) && payload.azp === expectedClientId);
  if (!audValid) {
    throw new Error("Invalid ID token audience");
  }

  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= nowSec - CLOCK_SKEW_SEC) {
    throw new Error("ID token has expired");
  }
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat) || payload.iat > nowSec + MAX_FUTURE_IAT_SEC) {
    throw new Error("Invalid ID token iat");
  }
  if (payload.nonce !== expectedNonce) {
    throw new Error("ID token nonce mismatch");
  }
  if (typeof payload.sub !== "string" || !payload.sub.trim()) {
    throw new Error("ID token subject is missing");
  }
  if (typeof payload.email !== "string" || !payload.email.trim()) {
    throw new Error("ID token email is missing");
  }
  if (payload.email_verified !== true) {
    throw new Error("Google account email is not verified");
  }

  const fullName = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null;
  const email = payload.email.trim();
  return {
    userId: payload.sub.trim(),
    email,
    displayName: fullName ?? email,
    fullName,
  };
}
