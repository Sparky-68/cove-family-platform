import type { Pool } from "pg";
import { lifecyclePool } from "@/db/lifecycle-pool";

export type LifecycleState = "active" | "revoked" | "unknown" | "mismatch";
export type LoginDecision = "login_allowed" | "login_denied_revoked";

export interface LifecycleStore {
  checkDevice(userId: string, deviceId: string): Promise<LifecycleState>;
  recordDecision(
    userId: string,
    deviceId: string,
    decision: LoginDecision,
  ): Promise<void>;
  recordUnknownDenial(userId: string, deviceId: string, requestId: string): Promise<void>;
  recordMismatchDenial(userId: string, deviceId: string, requestId: string): Promise<void>;
}

/** Typed, parameterized operations over the isolated lifecycle pool. */
export function createLifecycleStore(
  pool: Pick<Pool, "query"> | null,
): LifecycleStore {
  return {
    async checkDevice(userId, deviceId) {
      if (!pool) throw new Error("Lifecycle database is not configured");
      const result = await pool.query<{ status: string }>(
        `SELECT status FROM cove_lifecycle.device_registry
         WHERE matrix_user_id = $1 AND matrix_device_id = $2`,
        [userId, deviceId],
      );
      if (result.rowCount === 0) {
        const binding = await pool.query<{ bound: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM cove_lifecycle.device_registry WHERE matrix_device_id = $1
           ) AS bound`,
          [deviceId],
        );
        return binding.rows[0]?.bound ? "mismatch" : "unknown";
      }
      return result.rows[0]?.status === "active" ? "active" : "revoked";
    },
    async recordDecision(userId, deviceId, decision) {
      if (!pool) throw new Error("Lifecycle database is not configured");
      await pool.query(
        `SELECT cove_lifecycle.append_device_event(
          $1, $2, $3, 'system', NULL, NULL, NULL,
          '{"source":"session_gateway"}'::jsonb
        )`,
        [userId, deviceId, decision],
      );
    },
    async recordUnknownDenial(userId, deviceId, requestId) {
      if (!pool) throw new Error("Lifecycle database is not configured");
      await pool.query(
        "SELECT cove_lifecycle.audit_unknown_device_denial($1, $2, $3::uuid)",
        [userId, deviceId, requestId],
      );
    },
    async recordMismatchDenial(userId, deviceId, requestId) {
      if (!pool) throw new Error("Lifecycle database is not configured");
      await pool.query(
        "SELECT cove_lifecycle.audit_device_mismatch_denial($1, $2, $3::uuid)",
        [userId, deviceId, requestId],
      );
    },
  };
}

export const lifecycleStore = createLifecycleStore(lifecyclePool);
