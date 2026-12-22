import { createHash } from "node:crypto";

/**
 * Pure helpers for web push. No network or environment access, so they are
 * unit-tested directly (tests/push.test.mjs).
 *
 * A browser subscription is stored only inside its Synapse pusher, which
 * Synapse deletes when that session signs out.
 */
export const PUSH_APP_ID = "uk.familychat.cove.web";

export type Subscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

// The push services browsers actually use. Anything else is refused, so the
// server can never be told to send requests to an address of someone's choosing.
const PUSH_HOSTS = [
  /^([a-z0-9-]+\.)+push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)+notify\.windows\.com$/,
];

export function parseSubscription(value: unknown): Subscription | null {
  const { endpoint, keys } = (value ?? {}) as Partial<Subscription>;
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 1024 ||
    typeof keys?.p256dh !== "string" ||
    !/^[\w-]{87}=?$/.test(keys.p256dh) ||
    typeof keys.auth !== "string" ||
    !/^[\w-]{22}(==)?$/.test(keys.auth)
  )
    return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !PUSH_HOSTS.some((host) => host.test(url.hostname))
  )
    return null;
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** Synapse limits pushkeys to 512 bytes and endpoints can be longer. */
export const pushkeyFor = (endpoint: string) =>
  createHash("sha256").update(endpoint).digest("hex");

export function pusherBody(subscription: Subscription, gatewayUrl: string) {
  return {
    kind: "http",
    app_id: PUSH_APP_ID,
    app_display_name: "COVE",
    device_display_name: "COVE app",
    pushkey: pushkeyFor(subscription.endpoint),
    lang: "en",
    // Another account that used this phone before must stop getting its alerts.
    append: false,
    data: { url: gatewayUrl, format: "event_id_only", ...subscription },
  };
}

export type PushTarget = { pushkey: string; subscription: Subscription | null };

/**
 * Read Synapse's notify request. Badge-only updates carry no event and return
 * no targets: iPhones require every push to show a visible notification.
 */
export function parseNotification(body: unknown): { unread: number; targets: PushTarget[] } {
  const n = (body as { notification?: Record<string, unknown> })?.notification;
  if (!n || typeof n.event_id !== "string" || !Array.isArray(n.devices))
    return { unread: 0, targets: [] };
  const unread = Number((n.counts as { unread?: number })?.unread) || 0;
  const targets = n.devices
    .filter((d) => d?.app_id === PUSH_APP_ID && typeof d.pushkey === "string")
    .slice(0, 10)
    .map((d) => {
      const subscription = parseSubscription(d.data);
      return {
        pushkey: d.pushkey as string,
        subscription:
          subscription && pushkeyFor(subscription.endpoint) === d.pushkey ? subscription : null,
      };
    });
  return { unread, targets };
}
