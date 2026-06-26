import {
  bigint,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// Drizzle schema for the AWS RDS PostgreSQL database. Kept in sync with
// db/schema.sql (the plain-SQL init script run once against a fresh cluster).

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const admins = pgTable("admins", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  email: text("email"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A user's gallery: the actual image bytes live in S3 (s3Key); this row is the
// durable, cross-device record. `src` is never stored here (no base64 bloat).
export const assets = pgTable("assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  s3Key: text("s3_key").notNull(),
  mimeType: text("mime_type").notNull(),
  naturalWidth: integer("natural_width").notNull().default(0),
  naturalHeight: integer("natural_height").notNull().default(0),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  dpi: integer("dpi"),
  bgRemoved: boolean("bg_removed").notNull().default(false),
  upscaled: boolean("upscaled").notNull().default(false),
  cropped: boolean("cropped").notNull().default(false),
  textRemoved: boolean("text_removed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const exportHistory = pgTable("export_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  orderId: text("order_id").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  format: text("format").notNull(),
  dpi: integer("dpi").notNull(),
  includeBackground: boolean("include_background").notNull().default(false),
  cropMarks: boolean("crop_marks").notNull().default(false),
  includeBleed: boolean("include_bleed").notNull().default(false),
  widthIn: numeric("width_in").notNull().default("22.5"),
  heights: jsonb("heights").notNull().default([]),
  itemCount: integer("item_count").notNull().default(0),
  sheetCount: integer("sheet_count").notNull().default(0),
  // immutable S3 prefix holding the exact exported files for this order
  storagePrefix: text("storage_prefix"),
  snapshot: jsonb("snapshot").notNull().default([]),
});

export type UserRow = typeof users.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type ExportRow = typeof exportHistory.$inferSelect;
