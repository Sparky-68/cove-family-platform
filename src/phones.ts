import { sendNotification } from "web-push";
import { pool } from "@/db";
import type { Subscription } from "./push-protocol";
import { vapid } from "./vapid";

/** Phones that COVE itself may notify, renewed each time the app is opened. */
export async function rememberPhone(
  pushkey: string,
  username: string,
  device: string,
  subscription: Subscription,
) {
  await pool.query(
    `INSERT INTO phones (pushkey, username, device, subscription) VALUES ($1, $2, $3, $4)
     ON CONFLICT (pushkey) DO UPDATE
     SET username = $2, device = $3, subscription = $4, seen_at = now()`,
    [pushkey, username, device, JSON.stringify(subscription)],
  );
  // Longer unopened than a session lasts: that phone is signed out.
  await pool.query("DELETE FROM phones WHERE seen_at < now() - interval '31 days'");
}
export const forgetPhone = (pushkey: string) =>
  pool.query("DELETE FROM phones WHERE pushkey = $1", [pushkey]);
export const forgetDevice = (device: string) =>
  pool.query("DELETE FROM phones WHERE device = $1", [device]);

/** Best effort: a missed nudge must never fail the move that caused it. */
export async function nudge(username: string) {
  const keys = vapid();
  if (!keys) return;
  const { rows } = await pool.query("SELECT pushkey, subscription FROM phones WHERE username = $1", [
    username,
  ]);
  await Promise.all(
    rows.map(async ({ pushkey, subscription }) => {
      try {
        await sendNotification(subscription, JSON.stringify({ game: true }), {
          vapidDetails: keys,
          TTL: 12 * 60 * 60,
          timeout: 10000,
        });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await forgetPhone(pushkey);
      }
    }),
  );
}
