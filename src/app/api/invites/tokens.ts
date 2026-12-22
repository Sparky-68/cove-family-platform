/**
 * Invite token generation and the Synapse shared-secret registration MAC.
 *
 * Server-only (node:crypto). Tokens are shown to the sender exactly once and
 * only their SHA-256 digest is stored, so a database leak yields no usable
 * invitation links.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";

/** 32 random bytes as base64url (43 characters) — the value in the invite URL. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Digest stored in the invite database; never store the token itself. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * HMAC-SHA1 matching Synapse's `UserRegisterServlet` for the shared-secret
 * registration endpoint (`/_synapse/admin/v1/register`):
 *   nonce \0 username \0 password \0 ("admin" | "notadmin")
 * COVE always registers non-admin accounts, but `admin` stays a parameter so
 * the construction can be tested against vectors for both branches.
 */
export function registrationMac(
  secret: string,
  nonce: string,
  username: string,
  password: string,
  admin = false,
): string {
  const mac = createHmac("sha1", secret);
  mac.update(nonce);
  mac.update("\0");
  mac.update(username);
  mac.update("\0");
  mac.update(password);
  mac.update("\0");
  mac.update(admin ? "admin" : "notadmin");
  return mac.digest("hex");
}
