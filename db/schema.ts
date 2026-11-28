import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const appSessions = sqliteTable("app_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull(),
  email: text("email").notNull().default(""),
  displayName: text("display_name").notNull().default(""),
  lastActivityMs: integer("last_activity_ms").notNull(),
  createdAtMs: integer("created_at_ms").notNull(),
}, table => [index("app_sessions_user_id_idx").on(table.userId)]);

export const oidcAuthStates = sqliteTable("oidc_auth_states", {
  stateHash: text("state_hash").primaryKey(),
  nonce: text("nonce").notNull(),
  codeVerifier: text("code_verifier").notNull(),
  returnTo: text("return_to").notNull(),
  expiresAtMs: integer("expires_at_ms").notNull(),
}, table => [index("oidc_auth_states_expires_idx").on(table.expiresAtMs)]);

export const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // Existing inventory rows receive this default when the business-type migration is applied.
  businessType: text("business_type").notNull().default("シルク"),
  category: text("category"),
  createdOn: text("created_on").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [uniqueIndex("items_business_name_unique").on(table.businessType, table.name)]);

export const dailyInventory = sqliteTable("daily_inventory", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id").notNull().references(() => items.id),
  date: text("date").notNull(),
  supplier: text("supplier").notNull().default(""),
  required: integer("required").notNull().default(0),
  current: integer("current").notNull().default(0),
  amount: integer("amount"),
  purchase: integer("purchase"),
  unit: text("unit").notNull().default("個"),
  notes: text("notes").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, table => [
  uniqueIndex("daily_inventory_item_date_unique").on(table.itemId, table.date),
  index("daily_inventory_item_date_idx").on(table.itemId, table.date),
  index("daily_inventory_date_idx").on(table.date),
]);

export const shortageRequests = sqliteTable("shortage_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id").notNull().references(() => items.id),
  inventoryDate: text("inventory_date").notNull(),
  supplier: text("supplier").notNull().default(""),
  applicationDate: text("application_date").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
}, table => [
  uniqueIndex("shortage_requests_item_date_unique").on(table.itemId, table.inventoryDate),
  index("shortage_requests_date_idx").on(table.inventoryDate),
]);

export const staffAccounts = sqliteTable('staff_accounts', {
  userId: text('user_id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull(),
  active: integer('active').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const auditLogs = sqliteTable('audit_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  actorUserId: text('actor_user_id').notNull(),
  occurredAt: text('occurred_at').notNull(),
  action: text('action').notNull(),
  target: text('target').notNull(),
}, table => [index('audit_logs_occurred_at_idx').on(table.occurredAt)]);
