import type { Config } from "drizzle-kit";

// Used by `drizzle-kit` to generate/inspect migrations during development
// (against a DATABASE_URL). Production schema is applied via db/schema.sql.
export default {
  schema: "./lib/server/schema.ts",
  out: "./db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
} satisfies Config;
