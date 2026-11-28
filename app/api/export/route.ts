import { env } from 'cloudflare:workers';
import { currentStaff, auditEntry, type StaffIdentity } from '@/lib/staff-auth';
import { staffAccessResponse } from '@/lib/staff-error.mjs';
import { sha256, storedZip } from '@/lib/export-zip';

export const dynamic = 'force-dynamic';

const businessColumns = {
  items: ['id', 'name', 'business_type', 'category', 'created_on', 'created_at'],
  daily_inventory: ['id', 'item_id', 'date', 'supplier', 'required', 'current', 'amount', 'purchase', 'unit', 'notes', 'updated_at'],
  shortage_requests: ['id', 'item_id', 'inventory_date', 'supplier', 'application_date', 'updated_at'],
} as const;
const excludedTables = ['app_sessions', 'audit_logs', 'oidc_auth_states', 'staff_accounts'] as const;
const allTables = [...Object.keys(businessColumns), ...excludedTables].sort();
type Row = Record<string, unknown>;

function quoteIdentifier(name: string) {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('Unknown table identifier');
  return `"${name}"`;
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(text);
}

function encodeValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) return { $type: 'blob', base64: base64(new Uint8Array(value)) };
  if (value instanceof Uint8Array) return { $type: 'blob', base64: base64(value) };
  if (typeof value === 'bigint') return { $type: 'integer', value: value.toString() };
  return value;
}

async function createArchive(staff: StaffIdentity) {
  const db = env.DB!;
  await auditEntry(db, staff, 'export.started', 'business-data-and-schema').run();

  const statements: D1PreparedStatement[] = [db.prepare(`SELECT name, type, tbl_name AS tableName, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name NOT IN ('d1_migrations', '__drizzle_migrations', '__appgarden_migrations') ORDER BY type, name`)];
  for (const table of allTables) {
    statements.push(db.prepare(`PRAGMA table_xinfo(${quoteIdentifier(table)})`));
    statements.push(db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(table)})`));
    statements.push(db.prepare(`PRAGMA index_list(${quoteIdentifier(table)})`));
    statements.push(db.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`));
  }
  for (const table of Object.keys(businessColumns)) statements.push(db.prepare(`SELECT * FROM ${quoteIdentifier(table)} ORDER BY rowid`));
  const results = await db.batch(statements);
  const schema = results[0].results as Row[];
  const foundTables = schema.filter(row => row.type === 'table').map(row => String(row.name)).sort();
  if (JSON.stringify(foundTables) !== JSON.stringify(allTables)) throw new Error(`Database tables differ from the approved export policy: ${foundTables.join(', ')}`);
  const tables: Record<string, unknown>[] = [];
  let position = 1;
  for (const table of allTables) {
    const columns = results[position++].results as Row[];
    const foreignKeys = results[position++].results as Row[];
    const indexes = results[position++].results as Row[];
    const count = Number((results[position++].results as Row[])[0]?.count);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid row count for ${table}`);
    if (table in businessColumns) {
      const expected = businessColumns[table as keyof typeof businessColumns];
      const actual = columns.filter(row => Number(row.hidden) === 0).map(row => String(row.name)).sort();
      if (JSON.stringify(actual) !== JSON.stringify([...expected].sort())) throw new Error(`Database columns differ from the approved export policy: ${table}`);
    }
    tables.push({ name: table, columns, foreignKeys, indexes, count, classification: table in businessColumns ? 'business-data' : 'schema-and-count-only', excludedReason: table in businessColumns ? null : 'authentication-or-audit-data' });
  }
  const files: Array<{ name: string; bytes: Uint8Array }> = [];
  const encoder = new TextEncoder();
  const definitions = schema.filter(row => typeof row.sql === 'string').sort((a, b) => {
    const rank = (row: Row) => row.type === 'table' ? 0 : row.type === 'index' ? 1 : row.type === 'view' ? 2 : 3;
    return rank(a) - rank(b);
  });
  files.push({ name: 'schema/schema.sql', bytes: encoder.encode(definitions.map(row => `${String(row.sql).replace(/;\s*$/, '')};`).join('\n\n') + '\n') });
  files.push({ name: 'schema/tables.json', bytes: encoder.encode(JSON.stringify(tables, null, 2) + '\n') });
  const counts: Record<string, number> = {};
  for (const [index, table] of Object.keys(businessColumns).entries()) {
    const rows = results[position + index].results as Row[];
    const count = Number(tables.find(entry => entry.name === table)?.count);
    if (rows.length !== count) throw new Error(`Incomplete export for ${table}`);
    counts[table] = rows.length;
    const jsonl = rows.map(row => JSON.stringify(row, (_key, value: unknown) => encodeValue(value))).join('\n');
    files.push({ name: `data/${table}.jsonl`, bytes: encoder.encode(jsonl ? `${jsonl}\n` : '') });
  }
  const manifestFiles = await Promise.all(files.map(async file => ({ path: file.name, size: file.bytes.length, sha256: await sha256(file.bytes) })));
  const timestamp = new Date().toISOString();
  const manifest = {
    formatVersion: 1,
    exportId: crypto.randomUUID(),
    siteUrl: env.APP_ORIGIN?.trim() || 'https://asobe-inventory-site.workers.dev',
    generatedAt: timestamp,
    policyVersion: 1,
    snapshotMethod: 'single D1 batch transaction',
    tables: tables.map(table => ({ name: table.name, classification: table.classification, count: table.count, exportedRows: counts[String(table.name)] ?? 0, excludedReason: table.excludedReason })),
    files: manifestFiles,
    complete: true,
  };
  files.unshift({ name: 'manifest.json', bytes: encoder.encode(JSON.stringify(manifest, null, 2) + '\n') });
  const zip = storedZip(files);
  const zipHash = await sha256(zip);
  const filename = `asobe-inventory-${timestamp.replace(/[:.]/g, '-')}.zip`;
  const responseBytes = new Uint8Array(zip.byteLength);
  responseBytes.set(zip);
  return new Response(responseBytes.buffer, { headers: {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-Export-SHA256': zipHash,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  } });
}

export const GET = () => staffAccessResponse(async () => {
  const access = await currentStaff('export', 'GET');
  if (access.response) return access.response;
  try { return await createArchive(access.staff!); }
  catch (error) {
    console.error('Inventory export failed', error);
    return Response.json({ error: error instanceof Error ? error.message : 'エクスポートに失敗しました' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
});
