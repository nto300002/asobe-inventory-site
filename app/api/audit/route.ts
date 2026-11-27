import { staffAccessResponse } from '@/lib/staff-error.mjs';
import { env } from 'cloudflare:workers';
import { currentStaff } from '@/lib/staff-auth';

export const dynamic = 'force-dynamic';

async function GETHandler() {
  const access = await currentStaff('audit', 'GET');
  if (access.response) return access.response;
  const result = await env.DB!.prepare('SELECT id, actor_user_id AS actorUserId, occurred_at AS occurredAt, action, target FROM audit_logs ORDER BY id DESC LIMIT 200').all();
  return Response.json({ entries: result.results }, { headers: { 'Cache-Control': 'no-store' } });
}

export const GET = (...args: Parameters<typeof GETHandler>) => staffAccessResponse(() => GETHandler(...args));
