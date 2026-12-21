const ROOM_SEND_PATH =
  /^\/_matrix\/client\/(?:v3|r0|v1|unstable)\/rooms\/[^/]+\/send\/([^/]+)\/[^/]+$/;

// These are the native in-room verification event types understood by the
// pinned Rust crypto implementation. The initial request is the exception:
// Matrix represents it as an m.room.message with a verification msgtype.
const VERIFICATION_EVENT_TYPES = new Set([
  "m.key.verification.accept",
  "m.key.verification.cancel",
  "m.key.verification.done",
  "m.key.verification.key",
  "m.key.verification.mac",
  "m.key.verification.ready",
  "m.key.verification.start",
]);

/**
 * Return whether a room send is native Matrix verification traffic.
 *
 * This is deliberately not a general plaintext-message exception. Only the
 * initial m.room.message request is inspected by msgtype; subsequent native
 * verification events already have their own event types.
 */
export function isNativeVerificationSend(
  path: string,
  method: string,
  body?: ArrayBuffer,
): boolean {
  if (method !== "PUT") return false;
  const match = ROOM_SEND_PATH.exec(path);
  if (!match) return false;

  let eventType: string;
  try {
    eventType = decodeURIComponent(match[1]);
  } catch {
    return false;
  }
  if (eventType !== "m.room.message")
    return VERIFICATION_EVENT_TYPES.has(eventType);
  if (!body) return false;

  try {
    const content: unknown = JSON.parse(new TextDecoder().decode(body));
    return (
      typeof content === "object" &&
      content !== null &&
      (content as { msgtype?: unknown }).msgtype ===
        "m.key.verification.request"
    );
  } catch {
    return false;
  }
}
