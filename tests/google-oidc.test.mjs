import test from "node:test";
import assert from "node:assert/strict";
import {
  base64UrlEncode,
  buildGoogleAuthorizeUrl,
  generatePkcePair,
  resolveCallbackUrl,
  stripOaiAuthHeaders,
  verifyGoogleIdToken,
} from "../lib/google-oidc-core.mjs";
import {
  IDLE_LIMIT_MS,
  getActiveSession,
  revokeUserSessions,
  startSession,
  touchSession,
} from "../lib/idle-session-core.mjs";

async function generateRsaTestKey(kid = "test-kid-1") {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  return {
    privateKey: keyPair.privateKey,
    jwk: { ...publicJwk, kid, alg: "RS256", use: "sig" },
  };
}

async function signJwt(header, payload, privateKey) {
  const encodeJson = (obj) => base64UrlEncode(new TextEncoder().encode(JSON.stringify(obj)));
  const headerPart = encodeJson(header);
  const payloadPart = encodeJson(payload);
  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, signingInput);
  return `${headerPart}.${payloadPart}.${base64UrlEncode(new Uint8Array(signature))}`;
}

test("PKCE pair uses S256 challenge and builds valid Google OIDC authorize URL", async () => {
  const { codeVerifier, codeChallenge } = await generatePkcePair();
  assert.ok(codeVerifier.length >= 43);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  assert.equal(codeChallenge, base64UrlEncode(new Uint8Array(digest)));

  const redirectUri = resolveCallbackUrl("http://127.0.0.1:8787/auth/google", "https://inv.example.workers.dev");
  assert.equal(redirectUri, "https://inv.example.workers.dev/auth/google/callback");

  const authUrl = new URL(
    buildGoogleAuthorizeUrl({
      clientId: "client-123.apps.googleusercontent.com",
      redirectUri,
      state: "state-abc",
      nonce: "nonce-xyz",
      codeChallenge,
    }),
  );
  assert.equal(authUrl.origin, "https://accounts.google.com");
  assert.equal(authUrl.searchParams.get("response_type"), "code");
  assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authUrl.searchParams.get("state"), "state-abc");
  assert.equal(authUrl.searchParams.get("nonce"), "nonce-xyz");
  assert.equal(authUrl.searchParams.get("scope"), "openid email profile");
});

test("verifyGoogleIdToken accepts valid RS256 token and rejects forged/invalid tokens", async () => {
  const { privateKey, jwk } = await generateRsaTestKey("kid-a");
  const jwks = { keys: [jwk] };
  const nowSec = 1_800_000_000;
  const basePayload = {
    iss: "https://accounts.google.com",
    aud: "client-123.apps.googleusercontent.com",
    sub: "google-sub-001",
    email: "staff@example.com",
    email_verified: true,
    name: "山田 太郎",
    nonce: "expected-nonce",
    iat: nowSec - 10,
    exp: nowSec + 3600,
  };

  const validToken = await signJwt({ alg: "RS256", typ: "JWT", kid: "kid-a" }, basePayload, privateKey);
  const user = await verifyGoogleIdToken({
    idToken: validToken,
    expectedClientId: "client-123.apps.googleusercontent.com",
    expectedNonce: "expected-nonce",
    jwks,
    nowSec,
  });
  assert.deepEqual(user, {
    userId: "google-sub-001",
    email: "staff@example.com",
    displayName: "山田 太郎",
    fullName: "山田 太郎",
  });

  // Tampered payload fails signature verification
  const parts = validToken.split(".");
  const tamperedPayload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ ...basePayload, sub: "attacker" })));
  await assert.rejects(
    verifyGoogleIdToken({
      idToken: `${parts[0]}.${tamperedPayload}.${parts[2]}`,
      expectedClientId: "client-123.apps.googleusercontent.com",
      expectedNonce: "expected-nonce",
      jwks,
      nowSec,
    }),
    /Invalid ID token signature/,
  );

  // alg=none rejected
  const noneToken = `${base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: "none", kid: "kid-a" })))}.${parts[1]}.`;
  await assert.rejects(
    verifyGoogleIdToken({
      idToken: noneToken,
      expectedClientId: "client-123.apps.googleusercontent.com",
      expectedNonce: "expected-nonce",
      jwks,
      nowSec,
    }),
    /Unsupported ID token algorithm/,
  );

  // Unknown kid surfaces UNKNOWN_KID for JWKS refresh
  const unknownKidToken = await signJwt({ alg: "RS256", kid: "kid-rotated" }, basePayload, privateKey);
  await assert.rejects(
    verifyGoogleIdToken({
      idToken: unknownKidToken,
      expectedClientId: "client-123.apps.googleusercontent.com",
      expectedNonce: "expected-nonce",
      jwks,
      nowSec,
    }),
    (err) => err.code === "UNKNOWN_KID",
  );

  // Nonce mismatch, wrong aud, expired, unverified email are rejected
  for (const [label, overrides, pattern] of [
    ["wrong nonce", { nonce: "other" }, /nonce mismatch/],
    ["wrong aud", { aud: "other-client" }, /audience/],
    ["wrong iss", { iss: "https://evil.example" }, /issuer/],
    ["expired", { exp: nowSec - 120 }, /expired/],
    ["unverified email", { email_verified: false }, /not verified/],
  ]) {
    const bad = await signJwt({ alg: "RS256", kid: "kid-a" }, { ...basePayload, ...overrides }, privateKey);
    await assert.rejects(
      verifyGoogleIdToken({
        idToken: bad,
        expectedClientId: "client-123.apps.googleusercontent.com",
        expectedNonce: "expected-nonce",
        jwks,
        nowSec,
      }),
      pattern,
      `Expected rejection for ${label}`,
    );
  }
});

test("stripOaiAuthHeaders removes all spoofed ChatGPT Sites headers while preserving others", () => {
  const req = new Request("https://asobe-inventory-site.workers.dev/api/inventory", {
    headers: {
      "oai-authenticated-user-id": "spoofed-id",
      "OAI-Authenticated-User-Email": "admin@example.com",
      "oai-authenticated-user-full-name": "Spoofed",
      "x-custom": "keep-me",
    },
  });
  const sanitized = stripOaiAuthHeaders(req);
  assert.equal(sanitized.headers.get("oai-authenticated-user-id"), null);
  assert.equal(sanitized.headers.get("oai-authenticated-user-email"), null);
  assert.equal(sanitized.headers.get("oai-authenticated-user-full-name"), null);
  assert.equal(sanitized.headers.get("x-custom"), "keep-me");
});

test("D1 idle session stores user identity, slides expiry, and revokes on staff deactivation", async () => {
  const rows = new Map();
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.startsWith("INSERT INTO app_sessions")) {
                const [tokenHash, userId, email, displayName, lastActivityMs, createdAtMs] = args;
                rows.set(tokenHash, {
                  token_hash: tokenHash,
                  user_id: userId,
                  email,
                  display_name: displayName,
                  last_activity_ms: lastActivityMs,
                  created_at_ms: createdAtMs,
                });
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith("UPDATE app_sessions")) {
                const [now, tokenHash, cutoff] = args;
                const row = rows.get(tokenHash);
                if (!row || row.last_activity_ms <= cutoff) return { meta: { changes: 0 } };
                row.last_activity_ms = now;
                return { meta: { changes: 1 } };
              }
              if (sql.includes("WHERE user_id = ?")) {
                const [userId] = args;
                let changes = 0;
                for (const [k, v] of rows.entries()) {
                  if (v.user_id === userId) {
                    rows.delete(k);
                    changes++;
                  }
                }
                return { meta: { changes } };
              }
              return { meta: { changes: 0 } };
            },
            async first() {
              const [tokenHash] = args;
              return rows.get(tokenHash) ?? null;
            },
          };
        },
      };
    },
  };

  const t0 = 1_000_000;
  const token = await startSession(
    db,
    { userId: "google-sub-1", email: "user@example.com", displayName: "利用者A" },
    t0,
  );
  const active = await getActiveSession(db, token, t0 + 1000);
  assert.equal(active?.userId, "google-sub-1");
  assert.equal(active?.email, "user@example.com");
  assert.equal(active?.displayName, "利用者A");

  assert.equal(await touchSession(db, token, undefined, t0 + 5000), true);
  assert.equal(await getActiveSession(db, token, t0 + 5000 + IDLE_LIMIT_MS + 1), null);

  await revokeUserSessions(db, "google-sub-1");
  assert.equal(await getActiveSession(db, token, t0 + 6000), null);
});
