import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
