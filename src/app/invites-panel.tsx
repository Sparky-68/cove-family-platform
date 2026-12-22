"use client";
import { useCallback, useEffect, useState } from "react";

type Invite = { id: string; expires_at: string };

/** Shown only to accounts the server lists as admins. */
export function Invites({ device }: { device: string }) {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");

  const call = useCallback(
    (method: string, query = "") =>
      fetch(`/api/invites${query}`, { method, headers: { "X-Cove-Device": device } }),
    [device],
  );
  const load = useCallback(async () => {
    const r = await call("GET");
    return r.ok ? ((await r.json()).invites as Invite[]) : null;
  }, [call]);

  useEffect(() => {
    let alive = true;
    void load().then((next) => {
      if (alive) setInvites(next);
    });
    return () => {
      alive = false;
    };
  }, [load]);

  if (!invites) return null;

  async function create() {
    setNote("");
    const r = await call("POST");
    if (!r.ok) return setNote("Could not create an invite.");
    setLink(`${location.origin}/invite#${(await r.json()).token}`);
    setInvites(await load());
  }
  async function cancel(id: string) {
    await call("DELETE", `?id=${id}`);
    setLink("");
    setInvites(await load());
  }

  return (
    <div style={{ marginTop: 12 }}>
      <h3>Invite family</h3>
      <button className="primary invite-button" onClick={() => void create()}>
        Create invite link
      </button>
      {link && (
        <>
          <p>Send this to one person. It works once, for 7 days.</p>
          <input className="invite-link" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            className="primary invite-button"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(() => setNote("Copied"))
            }
          >
            Copy link
          </button>
        </>
      )}
      <p role="status">{note}</p>
      {invites.map((i) => (
        <button className="option" key={i.id} onClick={() => void cancel(i.id)}>
          Cancel unused invite (expires {new Date(i.expires_at).toLocaleDateString("en-GB")})
        </button>
      ))}
    </div>
  );
}
