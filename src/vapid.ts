import { readFileSync } from "node:fs";

export type Vapid = { subject: string; publicKey: string; privateKey: string };

/** This server's push identity, or null where notifications aren't set up. */
export function vapid(): Vapid | null {
  try {
    const v = JSON.parse(readFileSync(process.env.VAPID_FILE!, "utf8"));
    return v.subject && v.publicKey && v.privateKey ? v : null;
  } catch {
    return null;
  }
}
