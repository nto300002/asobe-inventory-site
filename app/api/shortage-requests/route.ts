import { env } from "cloudflare:workers";
import { auditEntry, currentStaff } from '@/lib/staff-auth';
import { validateWriteRequest } from '@/lib/write-request.mjs';

export const dynamic = "force-dynamic";

const error = (message: string, status = 400) => Response.json({ error: message }, { status });
const databaseError = (cause: unknown, action: string) => error(
  cause instanceof Error && cause.message === "D1 binding DB unavailable"
    ? `データベースに接続できないため、${action}できません。しばらく待ってから再試行してください。`
    : `データベースで問題が発生し、${action}できませんでした。時間をおいて再試行し、結果が不明な場合は画面を更新して確認してください。`,
  503,
);
const validDate = (date: unknown): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;

type Entry = { itemId: number; supplier: string; applicationDate: string };

export async function GET(request: Request) {
  const access = await currentStaff('shortage-requests', 'GET');
  if (access.response) return access.response;
  const date = new URL(request.url).searchParams.get("date");
  if (!validDate(date)) return error("在庫基準日が正しくありません。YYYY-MM-DD形式の実在する日付を選択してください。");
  try {
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    const result = await db.prepare("SELECT item_id AS itemId, supplier, application_date AS applicationDate FROM shortage_requests WHERE inventory_date = ?").bind(date).all<Entry>();
    return Response.json({ entries: result.results }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    console.error("Shortage requests load failed", cause);
    return databaseError(cause, "発注情報の読み込みが");
  }
}

export async function PUT(request: Request) {
  const access = await currentStaff('shortage-requests', 'PUT');
  if (access.response) return access.response;
  const invalidRequest = validateWriteRequest(request);
  if (invalidRequest) return invalidRequest;
  let date: string;
  let entries: Entry[];
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return error("送信した発注情報の形式が正しくありません。画面を更新して入力し直してください。");
    const body = parsed as { date?: unknown; entries?: unknown };
    if (!validDate(body.date)) return error("在庫基準日が正しくありません。実在する日付を選択してください。");
    if (!Array.isArray(body.entries) || body.entries.length > 200) return error("一度に保存できる発注情報は200件までです。対象を分けて保存してください。");
    if (!body.entries.every((entry: unknown) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const row = entry as Record<string, unknown>;
      return Number.isSafeInteger(row.itemId) && Number(row.itemId) > 0 &&
        typeof row.supplier === "string" && row.supplier.trim().length <= 100 &&
        (row.applicationDate === "" || validDate(row.applicationDate));
    })) return error("発注先は100文字以内で入力し、申請日は空欄または実在する日付を選択してください。");
    date = body.date;
    entries = (body.entries as Entry[]).map(row => ({ itemId: row.itemId, supplier: row.supplier.trim(), applicationDate: row.applicationDate }));
    if (new Set(entries.map(row => row.itemId)).size !== entries.length) return error("同じ品目が重複しています。");
  } catch { return error("送信した発注情報を読み取れませんでした。画面を更新して入力し直してください。"); }
  try {
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    if (entries.length === 0) return Response.json({ ok: true, saved: 0 });
    const placeholders = entries.map(() => "?").join(", ");
    const existing = await db.prepare(`SELECT id FROM items WHERE id IN (${placeholders}) AND created_on <= ?`).bind(...entries.map(row => row.itemId), date).all();
    if (existing.results.length !== entries.length) return error("品目が見つかりません。画面を更新してください。", 404);
    const now = new Date().toISOString();
    await db.batch([...entries.map(row => db.prepare(`
      INSERT INTO shortage_requests (item_id, inventory_date, supplier, application_date, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(item_id, inventory_date) DO UPDATE SET
        supplier = excluded.supplier, application_date = excluded.application_date, updated_at = excluded.updated_at
    `).bind(row.itemId, date, row.supplier, row.applicationDate, now)),
      ...entries.map(row => auditEntry(db, access.staff!, 'shortage-request.edit', `item:${row.itemId}:${date}`))]);
    return Response.json({ ok: true, saved: entries.length });
  } catch (cause) {
    console.error("Shortage requests save failed", cause);
    return databaseError(cause, "発注情報の保存が");
  }
}
