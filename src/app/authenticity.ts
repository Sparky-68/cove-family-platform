/**
 * Receive-side authenticity indicators for decrypted messages.
 *
 * Maps the pinned matrix-js-sdk 45.4.0 `getEncryptionInfoForEvent()` result
 * (`EventEncryptionInfo { shieldColour, shieldReason }`, see
 * crypto-api/index.d.ts) to three visible states:
 *
 *   verified      — shieldColour NONE with no reason code: no authenticity
 *                   warning for this event on this device.
 *   unverified    — UNVERIFIED_IDENTITY ("Encrypted by an unverified user").
 *   unknown       — everything else: unsigned device (UNSIGNED_DEVICE),
 *                   unknown/deleted device (UNKNOWN_DEVICE), forwarded or
 *                   backup-recovered keys (AUTHENTICITY_NOT_GUARANTEED),
 *                   identity changes (VERIFICATION_VIOLATION), sender/session
 *                   mismatches (MISMATCHED_SENDER, MISMATCHED_SENDER_KEY),
 *                   SENT_IN_CLEAR, the SDK's UNKNOWN bug marker, a
 *                   shieldColour NONE with a stray reason code, or no
 *                   encryption info at all (undecrypted events).
 *
 * This is presentation only: nothing is discarded, no keys are touched, and
 * no device or user verification status is read or written beyond the
 * read-only encryption info. The mapping fails closed — anything not
 * positively clean is never shown as "verified".
 *
 * The shield constants are pinned as numbers so this module stays
 * dependency-free; tests/authenticity.test.mjs asserts they still equal the
 * SDK enums at runtime (drift detection).
 */

export type AuthenticityState = "verified" | "unverified" | "unknown";

const SHIELD_NONE = 0;
const REASON_UNVERIFIED_IDENTITY = 1;

export type ShieldInfo = {
  shieldColour: number;
  shieldReason?: number | null;
} | null | undefined;

export function authenticityFromEncryptionInfo(
  info: ShieldInfo,
): AuthenticityState {
  if (!info) return "unknown";
  if (info.shieldColour !== SHIELD_NONE)
    return info.shieldReason === REASON_UNVERIFIED_IDENTITY
      ? "unverified"
      : "unknown";
  return (info.shieldReason ?? null) === null ? "verified" : "unknown";
}

const LABELS: Record<AuthenticityState, string> = {
  verified: "Verified",
  unverified: "Unverified",
  unknown: "Unknown/unsigned",
};

const TITLES: Record<AuthenticityState, string> = {
  verified: "Sent by a device with no authenticity warnings.",
  unverified: "Encrypted by an unverified user.",
  unknown:
    "Encrypted by an unknown, unsigned or otherwise unconfirmable device.",
};

export function authenticityLabel(state: AuthenticityState): string {
  return LABELS[state];
}

export function authenticityTitle(state: AuthenticityState): string {
  return TITLES[state];
}

// createElement (not JSX) so the component is importable from node test
// scripts under --experimental-strip-types.
import { createElement } from "react";

export function AuthenticityBadge(props: {
  state: AuthenticityState;
}): ReturnType<typeof createElement> {
  return createElement(
    "span",
    {
      className: `authenticity ${props.state}`,
      title: authenticityTitle(props.state),
      "data-authenticity": props.state,
    },
    authenticityLabel(props.state),
  );
}
