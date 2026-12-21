/**
 * Device key-sharing policy for COVE web sessions.
 *
 * Decision (P2): COVE uses the SDK's GLOBAL unverified-device blacklist as the
 * single default. Every room inherits `globalBlacklistUnverifiedDevices = true`,
 * so Megolm room keys are never shared with devices that are not SAS-verified
 * (or cross-signed once cross-signing exists). Room-level policy is NOT set per
 * room: the SDK documents the global flag as the default for rooms without an
 * explicit room-level policy, and mixing per-room overrides would create
 * inconsistent sharing behaviour across rooms as membership changes.
 *
 * This must be applied immediately after `initRustCrypto()` and before
 * `startClient()`: key sharing can begin as soon as the sync loop processes
 * room state, so no outbound room-key event must ever observe the SDK default
 * (`false`).
 *
 * The check reads back the value after writing so a future SDK change that
 * silently drops the write fails loudly instead of sharing keys by default.
 */

/** Structural subset of matrix-js-sdk's CryptoApi used by the policy. */
export type DeviceKeySharingTarget = {
  globalBlacklistUnverifiedDevices: boolean;
};

/**
 * Apply the fail-closed key-sharing policy and return true only when the
 * read-back confirms it took effect.
 */
export function applyDeviceKeySharingPolicy(
  crypto: DeviceKeySharingTarget,
): boolean {
  crypto.globalBlacklistUnverifiedDevices = true;
  return crypto.globalBlacklistUnverifiedDevices === true;
}
