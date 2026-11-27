import { env } from "cloudflare:workers";
import { businessFor, categories, categoryFor, type BusinessType, type Category } from "../../inventory-catalog";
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
const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
  new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
const quantity = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 100000000;
const validBusinessType = (value: unknown): value is BusinessType => value === "asobe" || value === "シルク";
const validCategory = (value: unknown): value is Category => typeof value === "string" && categories.includes(value as Category);

type SeedRow = { name: string; date: string; supplier: string; required: number; current: number; unit: string; notes: string };

async function seedInitialInventory(db: D1Database) {
  const raw = (env as unknown as { INITIAL_INVENTORY_DATA?: string }).INITIAL_INVENTORY_DATA;
  if (!raw) return;
  const count = await db.prepare("SELECT COUNT(*) AS count FROM items").first<{ count: number }>();
  if (count?.count) return;
  // An empty inventory after deletion must not be seeded again.
  const previouslyInserted = await db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'items'").first();
  if (previouslyInserted) return;
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Invalid initial inventory");
  const rows = parsed as SeedRow[];
  if (!rows.every(row => row && typeof row.name === "string" && row.name.length > 0 && validDate(row.date) &&
    typeof row.supplier === "string" && quantity(row.required) && quantity(row.current) &&
    typeof row.unit === "string" && row.unit.length > 0 && typeof row.notes === "string")) {
    throw new Error("Invalid initial inventory rows");
  }
  const now = new Date().toISOString();
  await db.batch(rows.flatMap(row => [
    db.prepare("INSERT OR IGNORE INTO items (name, created_on, created_at) VALUES (?, ?, ?)").bind(row.name, row.date, now),
    db.prepare(`
      INSERT INTO daily_inventory (item_id, date, supplier, required, current, unit, notes, updated_at)
      SELECT id, ?, ?, ?, ?, ?, ?, ? FROM items WHERE name = ?
      ON CONFLICT(item_id, date) DO UPDATE SET
        supplier = excluded.supplier, required = excluded.required, current = excluded.current,
        unit = excluded.unit, notes = excluded.notes, updated_at = excluded.updated_at
    `).bind(row.date, row.supplier, row.required, row.current, row.unit, row.notes, now, row.name),
  ]));
}

export async function GET(request: Request) {
  const access = await currentStaff('inventory', 'GET');
  if (access.response) return access.response;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!validDate(date)) return error("在庫の日付が正しくありません。YYYY-MM-DD形式の実在する日付を選択してください。");
  try {
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    await seedInitialInventory(db);
    const [itemResult, nameResult, dateResult] = await Promise.all([
      db.prepare(`
        SELECT i.id, i.name, i.business_type AS businessType, COALESCE(i.category, '') AS category,
          COALESCE(d.supplier, '') AS supplier,
          COALESCE(d.required, 0) AS required,
          COALESCE(d.current, 0) AS current,
          d.amount AS amount,
          d.purchase AS purchaseOverride,
          COALESCE(d.unit, '個') AS unit,
          COALESCE(d.notes, '') AS notes,
          COALESCE(d.date, '') AS updatedOn
        FROM items i
        LEFT JOIN daily_inventory d ON d.id = (
          SELECT x.id FROM daily_inventory x
          WHERE x.item_id = i.id AND x.date <= ?
          ORDER BY x.date DESC LIMIT 1
        )
        WHERE i.created_on <= ?
      `).bind(date, date).all(),
      db.prepare("SELECT name, business_type AS businessType, COALESCE(category, '') AS category FROM items").all<{ name: string; businessType: string; category: string }>(),
      db.prepare("SELECT DISTINCT date FROM daily_inventory ORDER BY date").all<{ date: string }>(),
    ]);
    return Response.json({
      items: itemResult.results.map(row => ({ ...row, businessType: businessFor(String(row.businessType)), category: categoryFor(String(row.name), String(row.category)) })),
      names: nameResult.results.map(row => ({ ...row, businessType: businessFor(row.businessType), category: categoryFor(row.name, row.category) })),
      recordedDates: dateResult.results.map(row => row.date),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    console.error("Inventory load failed", cause);
    return databaseError(cause, "在庫の読み込みが");
  }
}

export async function POST(request: Request) {
  const access = await currentStaff('inventory', 'POST');
  if (access.response) return access.response;
  const invalidRequest = validateWriteRequest(request);
  if (invalidRequest) return invalidRequest;
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return error("送信した品目データの形式が正しくありません。画面を更新して入力し直してください。");
    body = parsed as Record<string, unknown>;
  } catch { return error("送信した品目データを読み取れませんでした。画面を更新して入力し直してください。"); }
  const date = body.date;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const category = body.category;
  const businessType = body.businessType;
  const supplier = typeof body.supplier === "string" ? body.supplier.trim() : "";
  const unit = typeof body.unit === "string" ? body.unit.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const amount = body.amount == null ? null : body.amount;
  if (typeof date !== "string" || !validDate(date)) return error("在庫の日付が正しくありません。YYYY-MM-DD形式の実在する日付を選択してください。");
  if (!name || name.length > 100) return error("品名を100文字以内で入力してください。");
  if (!validBusinessType(businessType)) return error("業務種別をasobe(野溝)またはシルク(上土)から選択してください。");
  if (!validCategory(category)) return error("メインカテゴリを選択してください。");
  if (supplier.length > 100 || notes.length > 500 || !unit || unit.length > 12) return error("発注先は100文字以内、単位は必須・12文字以内、備考は500文字以内で入力してください。");
  if (!quantity(body.required) || !quantity(body.current)) return error("必要在庫と現在庫は、それぞれ0〜100,000,000の整数で入力してください。");
  if (amount !== null && !quantity(amount)) return error("金額は空欄、または0〜100,000,000の整数で入力してください。");
  try {
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    const now = new Date().toISOString();
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO items (name, business_type, category, created_on, created_at) VALUES (?, ?, ?, ?, ?)").bind(name, businessType, category, date, now),
      db.prepare("UPDATE items SET category = ? WHERE name = ? AND business_type = ?").bind(category, name, businessType),
      db.prepare("UPDATE items SET created_on = ? WHERE name = ? AND business_type = ? AND created_on > ?").bind(date, name, businessType, date),
      db.prepare(`
        INSERT INTO daily_inventory (item_id, date, supplier, required, current, amount, unit, notes, updated_at)
        SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM items WHERE name = ? AND business_type = ?
        ON CONFLICT(item_id, date) DO UPDATE SET
          supplier = excluded.supplier, required = excluded.required, current = excluded.current,
          amount = excluded.amount, unit = excluded.unit, notes = excluded.notes, updated_at = excluded.updated_at
      `).bind(date, supplier, body.required, body.current, amount, unit, notes, now, name, businessType),
      auditEntry(db, access.staff!, 'inventory.save', `${businessType}:${name}:${date}`),
    ]);
    return Response.json({ ok: true });
  } catch (cause) {
    console.error("Inventory save failed", cause);
    return databaseError(cause, "品目の保存が");
  }
}

type EditedItem = {
  id: number; name: string; businessType: string; category: string; supplier: string;
  required: number; current: number; purchaseOverride: number | null;
  amount: number | null; unit: string; notes: string;
};

export async function PUT(request: Request) {
  const access = await currentStaff('inventory', 'PUT');
  if (access.response) return access.response;
  const invalidRequest = validateWriteRequest(request);
  if (invalidRequest) return invalidRequest;
  let date: string;
  let entries: EditedItem[];
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return error("送信した編集データの形式が正しくありません。画面を更新して入力し直してください。");
    const payload = body as { date?: unknown; entries?: unknown };
    if (typeof payload.date !== "string" || !validDate(payload.date)) return error("在庫の日付が正しくありません。実在する日付を選択してください。");
    if (!Array.isArray(payload.entries) || payload.entries.length > 200) return error("一度に保存できる品目は200件までです。対象を分けて保存してください。");
    if (!payload.entries.every((entry: unknown) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const row = entry as Record<string, unknown>;
      return Number.isSafeInteger(row.id) && Number(row.id) > 0 &&
        typeof row.name === "string" && row.name.trim().length > 0 && row.name.trim().length <= 100 &&
        validBusinessType(row.businessType) &&
        (row.category === "" || validCategory(row.category)) &&
        typeof row.supplier === "string" && row.supplier.trim().length <= 100 &&
        quantity(row.required) && quantity(row.current) &&
        (row.purchaseOverride === null || quantity(row.purchaseOverride)) &&
        (row.amount === null || quantity(row.amount)) &&
        typeof row.unit === "string" && row.unit.trim().length > 0 && row.unit.trim().length <= 12 &&
        typeof row.notes === "string" && row.notes.trim().length <= 500;
    })) return error("編集内容を確認してください。品名は必須・100文字以内、発注先は100文字以内、備考は500文字以内、数量と金額は0〜100,000,000の整数です。");
    date = payload.date;
    entries = (payload.entries as EditedItem[]).map(row => ({ ...row, name: row.name.trim(), supplier: row.supplier.trim(), unit: row.unit.trim(), notes: row.notes.trim() }));
    if (new Set(entries.map(row => row.id)).size !== entries.length || new Set(entries.map(row => `${row.businessType}\0${row.name}`)).size !== entries.length) return error("同じ業務種別内で品名が重複しています。");
  } catch { return error("送信した編集データを読み取れませんでした。画面を更新して入力し直してください。"); }
  try {
    if (!entries.length) return Response.json({ ok: true, saved: 0 });
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    const allItems = await db.prepare("SELECT id, name, business_type AS businessType, created_on AS createdOn FROM items").all<{ id: number; name: string; businessType: string; createdOn: string }>();
    const byId = new Map(allItems.results.map(row => [row.id, row]));
    if (entries.some(row => !byId.has(row.id) || byId.get(row.id)!.createdOn > date)) return error("品目が見つかりません。画面を更新してください。", 404);
    const editedIds = new Set(entries.map(row => row.id));
    if (allItems.results.some(row => !editedIds.has(row.id) && entries.some(entry => entry.businessType === row.businessType && entry.name === row.name))) return error("同じ業務種別に同じ品名の品目が既にあります。");
    // Renames to another edited item's current name would conflict with the unique name constraint.
    if (entries.some(entry => allItems.results.some(row => row.id !== entry.id && row.businessType === entry.businessType && row.name === entry.name))) return error("同じ業務種別の別品目で使われている品名は指定できません。");
    const now = new Date().toISOString();
    await db.batch([...entries.flatMap(row => [
      db.prepare("UPDATE items SET name = ?, business_type = ?, category = ? WHERE id = ?").bind(row.name, row.businessType, row.category, row.id),
      db.prepare(`
        INSERT INTO daily_inventory (item_id, date, supplier, required, current, purchase, amount, unit, notes, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(item_id, date) DO UPDATE SET
          supplier = excluded.supplier, required = excluded.required, current = excluded.current,
          purchase = excluded.purchase, amount = excluded.amount, unit = excluded.unit,
          notes = excluded.notes, updated_at = excluded.updated_at
      `).bind(row.id, date, row.supplier, row.required, row.current, row.purchaseOverride, row.amount, row.unit, row.notes, now),
    ]), ...entries.map(row => auditEntry(db, access.staff!, 'inventory.edit', `item:${row.id}:${date}`))]);
    return Response.json({ ok: true, saved: entries.length });
  } catch (cause) {
    console.error("Inventory bulk edit failed", cause);
    return databaseError(cause, "在庫の編集・保存が");
  }
}

export async function DELETE(request: Request) {
  const access = await currentStaff('inventory', 'DELETE');
  if (access.response) return access.response;
  const invalidRequest = validateWriteRequest(request);
  if (invalidRequest) return invalidRequest;
  let ids: number[];
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return error("削除する品目を選択してください。");
    const rawIds = (parsed as { ids?: unknown }).ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 200 ||
      !rawIds.every(id => Number.isSafeInteger(id) && id > 0) || new Set(rawIds).size !== rawIds.length) {
      return error("削除対象は重複のない1〜200件の品目を選択してください。画面を更新して選び直してください。");
    }
    ids = rawIds as number[];
  } catch { return error("削除する品目を確認してください。"); }
  try {
    const db = env.DB;
    if (!db) throw new Error("D1 binding DB unavailable");
    const placeholders = ids.map(() => "?").join(", ");
    const selected = await db.prepare(`SELECT id FROM items WHERE id IN (${placeholders})`).bind(...ids).all();
    if (selected.results.length !== ids.length) return error("選択した品目が見つかりません。画面を更新してください。", 404);
    await db.batch([
      ...ids.map(id => auditEntry(db, access.staff!, 'inventory.delete', `item:${id}`)),
      db.prepare(`DELETE FROM shortage_requests WHERE item_id IN (${placeholders})`).bind(...ids),
      db.prepare(`DELETE FROM daily_inventory WHERE item_id IN (${placeholders})`).bind(...ids),
      db.prepare(`DELETE FROM items WHERE id IN (${placeholders})`).bind(...ids),
    ]);
    return Response.json({ ok: true, deleted: ids.length });
  } catch (cause) {
    console.error("Inventory delete failed", cause);
    return databaseError(cause, "品目の削除が");
  }
}
