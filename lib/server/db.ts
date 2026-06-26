import { Pool, type PoolConfig } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

// Postgres connection for AWS RDS / Aurora. Dual-mode:
//   • production (EC2/ECS): IAM database authentication — a short-lived (15 min)
//     token is minted per pooled connection via @aws-sdk/rds-signer using the
//     instance role (no static password). Requires SSL.
//   • local dev: a standard DATABASE_URL (password) connection string.
//
// Mode is chosen by DB_AUTH ("iam" | "password"); when unset it defaults to
// "password" if DATABASE_URL is present, otherwise "iam".

type DB = NodePgDatabase<typeof schema>;

let pool: Pool | null = null;
let db: DB | null = null;

function authMode(): "iam" | "password" {
  const m = (process.env.DB_AUTH ?? "").toLowerCase();
  if (m === "iam" || m === "password") return m;
  return process.env.DATABASE_URL ? "password" : "iam";
}

function sslOption(): PoolConfig["ssl"] {
  if (process.env.DB_SSL === "disable") return false; // local Docker Postgres
  if (process.env.DB_CA_CERT) {
    return { ca: process.env.DB_CA_CERT, rejectUnauthorized: true };
  }
  // RDS/IAM requires TLS; encrypt even without a pinned CA (set DB_CA_CERT to
  // enable full verification in production).
  return { rejectUnauthorized: false };
}

function iamConfig(): PoolConfig {
  const host = required("DB_HOST");
  const port = Number(process.env.DB_PORT ?? 5432);
  const user = required("DB_USER");
  const database = required("DB_NAME");
  const region = process.env.AWS_REGION ?? "us-east-1";
  return {
    host,
    port,
    user,
    database,
    ssl: sslOption(),
    max: Number(process.env.DB_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    // pg calls this for every NEW connection, so the 15-minute token never
    // goes stale for the life of the pool.
    password: async () => {
      const { Signer } = await import("@aws-sdk/rds-signer");
      const signer = new Signer({ hostname: host, port, username: user, region });
      return signer.getAuthToken();
    },
  };
}

function passwordConfig(): PoolConfig {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString) {
    return { connectionString, ssl: sslOption(), max: Number(process.env.DB_POOL_MAX ?? 10) };
  }
  // discrete vars fallback
  return {
    host: required("DB_HOST"),
    port: Number(process.env.DB_PORT ?? 5432),
    user: required("DB_USER"),
    database: required("DB_NAME"),
    password: process.env.DB_PASSWORD,
    ssl: sslOption(),
    max: Number(process.env.DB_POOL_MAX ?? 10),
  };
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}`);
  return v;
}

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool(authMode() === "iam" ? iamConfig() : passwordConfig());
    pool.on("error", (err) => console.error("[db] idle client error", err));
  }
  return pool;
}

export function getDb(): DB {
  if (!db) db = drizzle(getPool(), { schema });
  return db;
}

/** True when DB env is present (so callers can degrade gracefully). */
export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || (process.env.DB_HOST && process.env.DB_NAME));
}
