import { Pool } from "pg";

/** Dedicated lifecycle connection; it never falls back to DATABASE_URL. */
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
