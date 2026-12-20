import { useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
type Identity = { user: string; id: string; key: string; verified: boolean };
export function Devices({
  client,
  people,
}: {
  client: MatrixClient;
  people: string[];
}) {
  const [devices, set] = useState<Identity[]>([]),
    [status, show] = useState("");
  const crypto = client.getCrypto()!;
  async function load() {
    try {
      const list: Identity[] = [];
      show("Reading device keys…");
      const users = await crypto.getUserDeviceInfo(people, true);
      for (const [user, entries] of users)
        for (const [id, device] of entries) {
          const key = device.getFingerprint();
          if (
            !key ||
            (user === client.getUserId() && id === client.getDeviceId())
          )
            continue;
          const verified = !!(
            await crypto.getDeviceVerificationStatus(user, id)
          )?.isVerified();
          list.push({ user, id, key, verified });
        }
      set(list);
      show(
        list.length
          ? "Fingerprint checks create local device trust on this browser. This is not interactive SAS verification or cross-signing."
          : "No other devices found.",
      );
    } catch {
      show("Could not load devices.");
    }
  }
  async function verify(d: Identity) {
    const entered = prompt(
      "In person, open Settings → Privacy & devices on the other device. Enter its complete Ed25519 fingerprint. Never use a value sent in chat.",
    );
    if (!entered) return;
    try {
      const current = (await crypto.getUserDeviceInfo([d.user], true))
        .get(d.user)
        ?.get(d.id)
        ?.getFingerprint();
      if (entered.replace(/\s/g, "") !== d.key || current !== d.key) {
        show("Fingerprint mismatch. Device not verified.");
        return;
      }
      await crypto.setDeviceVerified(d.user, d.id, true);
      await load();
    } catch {
      show("Verification failed.");
    }
  }
  return (
    <>
      <button className="option" onClick={load}>
        Check member devices
      </button>
      <p>{status}</p>
      {devices.map((d) => (
        <div key={d.user + d.id}>
          <p>
            {d.user} · {d.id}
          </p>
          {d.verified ? (
            <span>Verified</span>
          ) : (
            <button className="primary" onClick={() => verify(d)}>
              Confirm fingerprint
            </button>
          )}
        </div>
      ))}
    </>
  );
}
