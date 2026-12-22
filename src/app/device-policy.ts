/**
 * Who COVE shares message keys with.
 *
 * Every phone or browser must be signed by its owner's account identity, which
 * happens when they save their recovery key. COVE never encrypts to, or shows
 * messages from, a device that isn't. This is the SDK's
 * OnlySignedDevicesIsolationMode ("exclude insecure devices", MSC4153).
 *
 * The emoji check between two people is optional. Without it, COVE trusts the
 * family's own server the first time it says which identity belongs to whom.
 * Someone who controlled that server could lie at that point; the emoji check
 * is what rules that out. Once a person has been checked, sending fails if
 * their identity later changes.
 *
 * Must be applied after initRustCrypto() and before startClient(), so no key is
 * ever shared under the SDK's looser default. The blacklist flag stays on: the
 * SDK ignores it in this mode, and it fails closed if the mode is ever dropped.
 */
export type DeviceKeySharingTarget<Mode> = {
  globalBlacklistUnverifiedDevices: boolean;
  setDeviceIsolationMode(mode: Mode): void;
};

/** Returns true only when the read-back confirms the fallback flag took effect. */
export function applyDeviceKeySharingPolicy<Mode>(
  crypto: DeviceKeySharingTarget<Mode>,
  onlySignedDevices: Mode,
): boolean {
  crypto.globalBlacklistUnverifiedDevices = true;
  crypto.setDeviceIsolationMode(onlySignedDevices);
  return crypto.globalBlacklistUnverifiedDevices === true;
}
