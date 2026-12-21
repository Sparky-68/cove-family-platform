/**
 * Self-service device revocation — runbook model, no COVE-side registry.
 *
 * Synapse is the device registry: deleting a device there revokes its access
 * tokens immediately. The COVE procedure for a lost or stolen device is:
 *   1. remove the device here (password re-entry via Synapse UIA), and
 *   2. if the password may be compromised, the family admin resets that
 *      member's password with `logout_devices` (Synapse admin API), then the
 *      member re-logs on trusted devices and re-verifies them with SAS.
 *
 * Presentation/state-free: this module only builds the UIA auth dict, calls
 * the SDK, and maps errors. It never touches keys, crypto stores or trust.
 */

import type { MatrixClient } from "matrix-js-sdk";

/** UIA auth dict for m.login.password (Matrix CS spec single-shot submission). */
export function passwordAuth(user: string, password: string) {
  return {
    type: "m.login.password",
    identifier: { type: "m.id.user", user },
    password,
  };
}

/** The device currently signed in cannot be deleted here; that is logout. */
export function isCurrentDevice(
  client: Pick<MatrixClient, "getDeviceId">,
  deviceId: string,
): boolean {
  return client.getDeviceId() === deviceId;
}

/**
 * Delete one of the signed-in user's own devices, revoking its tokens.
 * Throws a short user-facing Error on failure; never claims success without
 * the SDK call resolving.
 */
export async function deleteOwnDevice(
  client: Pick<MatrixClient, "deleteDevice" | "getDeviceId" | "getUserId">,
  deviceId: string,
  password: string,
): Promise<void> {
  const user = client.getUserId();
  if (!user) throw new Error("Could not determine the signed-in Matrix user.");
  if (isCurrentDevice(client, deviceId))
    throw new Error("This is the current device: sign out instead.");
  if (!deviceId) throw new Error("No device selected.");
  if (!password) throw new Error("Enter your password to confirm.");
  try {
    // DELETE /devices/{id} with UIA, through the COVE gateway. Synapse
    // invalidates the device's access tokens on success.
    await client.deleteDevice(deviceId, passwordAuth(user, password));
  } catch (error) {
    // The gateway relays Matrix client errors; M_FORBIDDEN here means the UIA
    // password check failed (or the device is not deletable by this user).
    const errcode = (error as { errcode?: unknown })?.errcode;
    if (errcode === "M_FORBIDDEN")
      throw new Error("Password check failed. The device was not removed.");
    throw new Error("Could not remove the device. Nothing was changed.");
  }
}
