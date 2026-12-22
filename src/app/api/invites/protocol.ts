/**
 * Invite validation rules and constants.
 *
 * Import-free on purpose: this module is used by API routes, the public
 * invite page (client bundle) and `node --test` unit tests, so it must not
 * pull in Next.js, node:crypto or path aliases.
 *
 * The username rules mirror the sign-in regex in `api/session/route.ts` plus
 * the two extra localpart rejections Synapse enforces (leading underscore,
 * all-numeric names), so an accepted invite always yields an account the app
 * itself can sign in to.
 */

/** Invitations are single-use links that expire this many days after creation. */
export const INVITE_TTL_DAYS = 7;

const USER_RE = /^[a-z0-9._=-]{1,64}$/;
const DEVICE_RE = /^COVE_[A-F0-9]{32}$/;
/** base64url encoding of 32 random bytes. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Synapse rejects control characters in display names. */
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export function isValidToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_RE.test(value);
}

export function isValidUsername(value: unknown): value is string {
  return (
    typeof value === "string" &&
    USER_RE.test(value) &&
    !value.startsWith("_") &&
    !/^\d+$/.test(value)
  );
}

/**
 * Phones like to capitalise the first letter and add a trailing space, but
 * usernames are always lower case. Join and sign-in both use this, so the name
 * someone typed when joining also works when they sign in.
 */
export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

/** A starting username from someone's name: "Zoë Smith" becomes "zoe". */
export function suggestUsername(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
}

/** Matches Synapse's password policy in this deployment (16..512 characters). */
export function isValidPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 16 && value.length <= 512;
}

export function isValidDisplayName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 1 &&
    value.trim().length <= 80 &&
    !CONTROL_RE.test(value)
  );
}

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEVICE_RE.test(value);
}

export function isValidInviteId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Expiry timestamp for a new invitation. */
export function inviteExpiry(now = Date.now()): Date {
  return new Date(now + INVITE_TTL_DAYS * 86_400_000);
}
