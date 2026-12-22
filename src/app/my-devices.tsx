"use client";
import { useCallback, useEffect, useState } from "react";
import type { IMyDevice, MatrixClient } from "matrix-js-sdk";
import { deleteOwnDevice } from "./device-revocation";

/** Everywhere this account is signed in, so that a stranger would stand out. */
export function MyDevices({ client }: { client: MatrixClient }) {
  const [devices, setDevices] = useState<IMyDevice[]>();
  const [removing, setRemoving] = useState("");
  const [password, setPassword] = useState("");
  const [note, setNote] = useState("");
  const current = client.getDeviceId();

  const load = useCallback(
    () =>
      client.getDevices().then(
        (r) =>
          // Show everything, including sign-ins from apps other than COVE.
          r.devices.sort((a, b) => (b.last_seen_ts ?? 0) - (a.last_seen_ts ?? 0)),
        () => undefined,
      ),
    [client],
  );
  useEffect(() => {
    let alive = true;
    void load().then((next) => {
      if (alive) setDevices(next);
    });
    return () => {
      alive = false;
    };
  }, [load]);

  async function remove(id: string) {
    try {
      await deleteOwnDevice(client, id, password);
      setNote("Signed out there.");
      setRemoving("");
      setDevices(await load());
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not sign that device out.");
    } finally {
      setPassword("");
    }
  }

  if (!devices) return null;
  return (
    <div style={{ marginTop: 12 }}>
      <h3>Where you&apos;re signed in</h3>
      {devices.map((d) => (
        <div key={d.device_id} className="my-device">
          <p>
            <b>{d.display_name || "Unnamed sign-in"}</b>
            {d.device_id === current
              ? " (this one)"
              : d.last_seen_ts
                ? `, last used ${new Date(d.last_seen_ts).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`
                : ", never used"}
            <br />
            <small>{d.device_id}</small>
          </p>
          {d.device_id !== current &&
            (removing === d.device_id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void remove(d.device_id);
                }}
              >
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="Your COVE password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button className="primary" disabled={!password}>
                  Sign it out
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNote("");
                  setPassword("");
                  setRemoving(d.device_id);
                }}
              >
                <b>Not you? Sign it out</b>
              </button>
            ))}
        </div>
      ))}
      <p role="status">{note}</p>
    </div>
  );
}
