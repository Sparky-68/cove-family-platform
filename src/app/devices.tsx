"use client";

import { useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import type { VerificationRequest } from "matrix-js-sdk/lib/crypto-api/verification.js";
import { deleteOwnDevice } from "./device-revocation";
import { SasVerificationPanel } from "./sas-verification-panel";

type Identity = { user: string; id: string; key: string; verified: boolean };
type ActiveVerification = {
  request: VerificationRequest;
  identity: Identity;
  userVerification: boolean;
};

function verificationError(error: unknown): string {
  if (error instanceof Error && error.message.length < 180) return error.message;
  return "Could not start SAS verification. No trust was changed.";
}

export function Devices({
  client,
  people,
  roomId,
  group = false,
}: {
  client: MatrixClient;
  people: string[];
  /** Required for verifying another user's identity through a DM. */
  roomId?: string;
  group?: boolean;
}) {
  const [devices, set] = useState<Identity[]>([]);
  const [status, show] = useState("");
  const [active, setActive] = useState<ActiveVerification>();
  const [removing, setRemoving] = useState<Identity | undefined>();
  const [password, setPassword] = useState("");
  const crypto = client.getCrypto()!;
  const currentUser = client.getUserId();

  async function load() {
    try {
      const list: Identity[] = [];
      show("Reading device keys…");
      // Include our own other devices as well as the people in this room.
      const users = Array.from(
        new Set(
          [currentUser, ...people].filter(
            (user): user is string => typeof user === "string",
          ),
        ),
      );
      const userDevices = await crypto.getUserDeviceInfo(users, true);
      for (const [user, entries] of userDevices)
        for (const [id, device] of entries) {
          const key = device.getFingerprint();
          if (!key || (user === currentUser && id === client.getDeviceId())) continue;
          const verified = !!(
            await crypto.getDeviceVerificationStatus(user, id)
          )?.isVerified();
          list.push({ user, id, key, verified });
        }
      set(list);
      show(
        list.length
          ? "Use SAS verification to compare both devices. Acceptance alone does not verify a device."
          : "No other devices found.",
      );
    } catch {
      show("Could not load devices.");
    }
  }

  async function start(identity: Identity) {
    if (active) return;
    if (!currentUser) {
      show("Could not determine the signed-in Matrix user.");
      return;
    }
    show("Starting SAS verification…");
    try {
      // Refresh the key before starting so a stale device list cannot select a
      // different device after the user clicked Verify.
      const current = (await crypto.getUserDeviceInfo([identity.user], true))
        .get(identity.user)
        ?.get(identity.id)
        ?.getFingerprint();
      if (current !== identity.key) {
        await load();
        show("The device keys changed. Review the device list and try again.");
        return;
      }

      const userVerification = identity.user !== currentUser;
      if (!userVerification) {
        const request = await crypto.requestDeviceVerification(
          identity.user,
          identity.id,
        );
        setActive({ request, identity, userVerification });
        return;
      }

      // Verifying another user is an identity verification, not a licence to
      // mark an arbitrary device trusted. The Rust SDK requires a DM room for
      // this flow; do not use a group conversation as a substitute.
      if (!roomId || group) {
        show(
          "SAS verification for another user requires a direct message. Open a DM with this user; no trust was changed.",
        );
        return;
      }
      const request =
        crypto.findVerificationRequestDMInProgress(roomId, identity.user) ??
        (await crypto.requestVerificationDM(identity.user, roomId));
      setActive({ request, identity, userVerification });
    } catch (error) {
      show(verificationError(error));
    }
  }

  async function finish(verification: ActiveVerification) {
    const { identity, userVerification } = verification;
    let verified = false;
    try {
      verified = userVerification
        ? (await crypto.getUserVerificationStatus(identity.user)).isCrossSigningVerified()
        : !!(await crypto.getDeviceVerificationStatus(identity.user, identity.id))
            ?.isVerified();
    } catch {
      // The completion message below deliberately does not claim trust when
      // the status cannot be read.
    }
    setActive(undefined);
    await load();
    show(
      verified
        ? userVerification
          ? `${identity.user} was verified with SAS.`
          : `Device ${identity.id} was verified with SAS.`
        : "SAS finished, but Matrix did not mark it verified. Check the cross-signing setup; it was not trusted.",
    );
  }

  async function remove(identity: Identity) {
    if (!removing) return;
    show("Removing device…");
    try {
      await deleteOwnDevice(client, identity.id, password);
      setRemoving(undefined);
      setPassword("");
      // Re-list so the removed device disappears from the panel.
      await load();
      show(
        `Device ${identity.id} was removed and its sessions revoked. ` +
          "If its password may be known to someone else, reset this account's " +
          "password with logout_devices (see SECURITY.md runbook).",
      );
    } catch (error) {
      show(
        error instanceof Error && error.message.length < 180
          ? error.message
          : "Could not remove the device.",
      );
    }
  }

  if (active)
    return (
      <SasVerificationPanel
        key={`${active.identity.user}:${active.identity.id}`}
        request={active.request}
        // A DM lookup can discover an incoming request. Do not accept it
        // implicitly merely because the user opened the device list.
        autoStart={active.request.initiatedByMe}
        onDone={() => void finish(active)}
        onClose={() => setActive(undefined)}
      />
    );

  return (
    <>
      <button className="option" onClick={() => void load()}>
        Check member devices
      </button>
      <p>{status}</p>
      {devices.map((device) => {
        const userVerification = device.user !== currentUser;
        return (
          <div key={`${device.user}:${device.id}`}>
            <p>
              {device.user} · {device.id}
            </p>
            {device.verified ? (
              <span>Verified</span>
            ) : (
              <button
                className="primary"
                disabled={Boolean(active)}
                onClick={() => void start(device)}
              >
                {userVerification ? "Verify user with SAS" : "Verify device with SAS"}
              </button>
            )}
            {!userVerification &&
              (removing?.id === device.id ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void remove(device);
                  }}
                >
                  <input
                    type="password"
                    value={password}
                    placeholder="Account password"
                    aria-label="Account password to confirm device removal"
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button type="submit" className="primary">
                    Confirm removal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRemoving(undefined);
                      setPassword("");
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  onClick={() => {
                    setRemoving(device);
                    setPassword("");
                  }}
                >
                  Remove device
                </button>
              ))}
          </div>
        );
      })}
    </>
  );
}
