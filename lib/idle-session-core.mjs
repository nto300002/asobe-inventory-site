export const IDLE_LIMIT_MS = 60 * 60 * 1000;

async function tokenHash(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function getActiveSession(db, token, now = Date.now()) {
  if (!token) return null;
  const row = await db
    .prepare("SELECT user_id, email, display_name, last_activity_ms FROM app_sessions WHERE token_hash = ?")
    .bind(await tokenHash(token))
    .first();
  if (!row || row.last_activity_ms <= now - IDLE_LIMIT_MS) return null;
  const email = typeof row.email === "string" ? row.email : "";
  const displayName = typeof row.display_name === "string" && row.display_name ? row.display_name : email;
  return {
    userId: row.user_id,
    email,
    displayName,
    fullName: displayName && displayName !== email ? displayName : null,
    expiresAt: row.last_activity_ms + IDLE_LIMIT_MS,
  };
}

export async function sessionExpiresAt(db, token, userId, now = Date.now()) {
  const session = await getActiveSession(db, token, now);
  if (!session) return null;
  if (userId !== undefined && session.userId !== userId) return null;
  return session.expiresAt;
}

export async function startSession(db, user, now = Date.now()) {
  const userId = typeof user === "string" ? user : user.userId;
  const email = typeof user === "string" ? "" : (user.email ?? "");
  const displayName = typeof user === "string" ? "" : (user.displayName ?? email);
  const token = crypto.randomUUID() + crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO app_sessions (token_hash, user_id, email, display_name, last_activity_ms, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(await tokenHash(token), userId, email, displayName, now, now)
    .run();
  return token;
}

export async function touchSession(db, token, userId, now = Date.now()) {
  if (!token) return false;
  const hash = await tokenHash(token);
  const statement = userId === undefined
    ? db
        .prepare("UPDATE app_sessions SET last_activity_ms = ? WHERE token_hash = ? AND last_activity_ms > ?")
        .bind(now, hash, now - IDLE_LIMIT_MS)
    : db
        .prepare("UPDATE app_sessions SET last_activity_ms = ? WHERE token_hash = ? AND user_id = ? AND last_activity_ms > ?")
        .bind(now, hash, userId, now - IDLE_LIMIT_MS);
  const result = await statement.run();
  return (result.meta.changes ?? 0) === 1;
}

export async function endSession(db, token) {
  if (!token) return;
  await db.prepare("DELETE FROM app_sessions WHERE token_hash = ?")
    .bind(await tokenHash(token)).run();
}

export async function revokeUserSessions(db, userId) {
  if (!userId) return;
  await db.prepare("DELETE FROM app_sessions WHERE user_id = ?").bind(userId).run();
}
