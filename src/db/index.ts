import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);

/** Dedicated device lifecycle store. This pool never falls back to DATABASE_URL. */
const lifecycleUrl = process.env.COVE_LIFECYCLE_DATABASE_URL;
const globalForLifecycleDb = globalThis as typeof globalThis & {
  __coveLifecyclePostgresqlPool?: Pool;
};

export const lifecyclePool = lifecycleUrl
  ? (globalForLifecycleDb.__coveLifecyclePostgresqlPool ??
    new Pool({ connectionString: lifecycleUrl }))
  : null;

if (lifecyclePool && process.env.NODE_ENV !== "production") {
  globalForLifecycleDb.__coveLifecyclePostgresqlPool = lifecyclePool;
}
