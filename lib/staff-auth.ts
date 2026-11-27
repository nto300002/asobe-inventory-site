import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { authorizeStaff, requiredRoleFor } from './staff-access.mjs';
import { staffAccessResponse } from './staff-error.mjs';

export type StaffRole = 'viewer' | 'editor' | 'admin';
export type StaffIdentity = { userId: string; email: string; displayName: string; role: StaffRole };

export async function currentStaff(resource: string, method: string): Promise<{ staff: StaffIdentity | null; response: Response | null }> {
  const outcome = await staffAccessResponse(async () => {
    const user = await getChatGPTUser();
    const db = env.DB;
    if (!db) return { staff: null, response: Response.json({ error: '保存先を利用できません' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }) };
    const result = await authorizeStaff(user, db, requiredRoleFor(resource, method));
    if (result.status !== 200) return { staff: null, response: Response.json({ error: result.status === 401 ? 'サインインしてください' : 'この操作は許可されていません' }, { status: result.status, headers: { 'Cache-Control': 'no-store' } }) };
    return { staff: { ...result.account, role: result.account.role as StaffRole }, response: null };
  });
  return outcome instanceof Response ? { staff: null, response: outcome } : outcome;
}

export async function bootstrapOwner(user: { userId: string; email: string; displayName: string } | null) {
  if (!user || !env.DB) return;
  const bootstrapEmail = (env as unknown as { INVENTORY_BOOTSTRAP_ADMIN_EMAIL?: string }).INVENTORY_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!bootstrapEmail || user.email.trim().toLowerCase() !== bootstrapEmail) return;
  await env.DB.prepare(`INSERT OR IGNORE INTO staff_accounts (user_id, email, display_name, role, active, created_at, updated_at)
    SELECT ?, ?, ?, 'admin', 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM staff_accounts WHERE role = 'admin' AND active = 1)`)
    .bind(user.userId, user.email, user.displayName, new Date().toISOString(), new Date().toISOString()).run();
}

export function auditEntry(db: D1Database, staff: StaffIdentity, action: string, target: string) {
  return db.prepare('INSERT INTO audit_logs (actor_user_id, occurred_at, action, target) VALUES (?, ?, ?, ?)')
    .bind(staff.userId, new Date().toISOString(), action, target);
}
