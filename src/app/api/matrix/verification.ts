const ROOM_SEND_PATH =
  /^\/_matrix\/client\/(?:v3|r0|v1|unstable)\/rooms\/[^/]+\/send\/([^/]+)\/[^/]+$/;

// Percent-encoded path separators must never reach the upstream: if Synapse or
// an intermediary decodes them before routing, a path that looks harmless to
// COVE can become a different request upstream. No supported SDK traffic
// contains them, so the gateway rejects them outright.
const ENCODED_SEPARATORS = /%2f|%5c/i;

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
 * Extract the decoded event type from a room-send path, or null when the path
 * is not a well-formed /rooms/{roomId}/send/{eventType}/{txnId} request or the
 * event type is not valid percent-encoding.
 */
export function roomSendEventType(path: string): string | null {
  const match = ROOM_SEND_PATH.exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/**
 * True only for an exact m.room.encrypted room send. Lookalikes such as
 * m.room.encrypted.v2, differently-cased spellings, or event types whose
 * decoded form contains separators are rejected: the match is exact, never a
 * substring test on the raw path.
 */
export function isEncryptedRoomSend(path: string): boolean {
  return roomSendEventType(path) === "m.room.encrypted";
}

// ---------------------------------------------------------------------------
// Initial DM verification request (the m.room.message exception).
//
// Content shape is pinned to what matrix-js-sdk 45.4.0 actually sends:
// requestVerificationDM() serialises Ruma 0.18's KeyVerificationRequestEventContent
// (matrix-sdk-crypto 0.21.0 VerificationRequest::request) and adds `msgtype`
// (matrix-js-sdk rust-crypto.js, matrix-rust-sdk issue 5643 fix-up). Exact keys:
// msgtype, body, methods, from_device, to. The body is a fixed template with
// the sender's own user ID interpolated. Anything else is rejected so the
// exception cannot be used to smuggle arbitrary plaintext into room history.
// ---------------------------------------------------------------------------

const REQUEST_BODY_SUFFIX =
  " is requesting to verify your key, but your client does not support " +
  "in-chat key verification. You will need to use legacy key verification " +
  "to verify keys.";
const USER_ID_LIKE = /^@[^\s:]{1,64}:[^\s]{1,255}$/;
const DEVICE_ID_LIKE = /^[^:\s/]{1,255}$/;
const VERIFICATION_METHODS = new Set([
  "m.sas.v1",
  "m.qr_code.scan.v1",
  "m.qr_code.show.v1",
  "m.reciprocate.v1",
]);
const REQUEST_CONTENT_KEYS = new Set([
  "msgtype",
  "body",
  "methods",
  "from_device",
  "to",
]);

function isInitialVerificationRequest(body: ArrayBuffer): boolean {
  let content: unknown;
  try {
    content = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return false;
  }
  if (typeof content !== "object" || content === null) return false;
  const c = content as Record<string, unknown>;

  // Exactly the pinned SDK's keys: no formatted_body, no custom extras.
  const keys = Object.keys(c);
  if (
    keys.length !== REQUEST_CONTENT_KEYS.size ||
    keys.some((k) => !REQUEST_CONTENT_KEYS.has(k))
  )
    return false;

  if (c["msgtype"] !== "m.key.verification.request") return false;
  if (typeof c["body"] !== "string") return false;
  // Template body: sender's user ID + fixed suffix. The prefix must look like
  // a user ID (no free text).
  if (!c["body"].endsWith(REQUEST_BODY_SUFFIX)) return false;
  const prefix = c["body"].slice(0, -REQUEST_BODY_SUFFIX.length);
  if (!USER_ID_LIKE.test(prefix)) return false;
  if (typeof c["to"] !== "string" || !USER_ID_LIKE.test(c["to"])) return false;
  if (
    typeof c["from_device"] !== "string" ||
    !DEVICE_ID_LIKE.test(c["from_device"])
  )
    return false;
  return (
    Array.isArray(c["methods"]) &&
    c["methods"].length > 0 &&
    c["methods"].every((m) => typeof m === "string" && VERIFICATION_METHODS.has(m))
  );
}

/**
 * Return whether a room send is native Matrix verification traffic.
 *
 * This is deliberately not a general plaintext-message exception. Only the
 * initial m.room.message request is accepted, and only in the exact content
 * shape the pinned SDK produces; subsequent native verification events
 * already have their own event types.
 */
export function isNativeVerificationSend(
  path: string,
  method: string,
  body?: ArrayBuffer,
): boolean {
  if (method !== "PUT") return false;
  const eventType = roomSendEventType(path);
  if (!eventType) return false;
  if (eventType !== "m.room.message")
    return VERIFICATION_EVENT_TYPES.has(eventType);
  return body !== undefined && isInitialVerificationRequest(body);
}

/**
 * Full plaintext-send gate decision for the matrix proxy: true when the
 * request may proceed.
 *
 * Fail-closed rules, in order:
 *  - any percent-encoded path separator rejects the request;
 *  - any room send (matched case-insensitively so /SEND/ cannot dodge the
 *    gate) must be exactly m.room.encrypted or native verification traffic.
 *
 * Non-send paths pass this gate and are still subject to the proxy's endpoint
 * allowlist and same-origin checks.
 */
export function isPermittedRoomSend(
  path: string,
  method: string,
  body?: ArrayBuffer,
): boolean {
  if (ENCODED_SEPARATORS.test(path)) return false;
  if (!path.toLowerCase().includes("/send/")) return true;
  return (
    isEncryptedRoomSend(path) || isNativeVerificationSend(path, method, body)
  );
}
