"use client";
import { useEffect, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { isAppleMobile, isInstalled } from "./installed";
import {
  declinePush,
  disablePush,
  enablePush,
  pushState,
  shouldOfferPush,
  type PushState,
} from "./push";

export function Notifications({ device }: { device: string }) {
  const [state, setState] = useState<PushState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void pushState().then(setState);
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await (state === "on" ? disablePush(device) : enablePush(device));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change notifications.");
    }
    setState(await pushState());
    setBusy(false);
  }

  if (!state) return null;
  if (state === "unsupported")
    return isAppleMobile() && !isInstalled() ? (
      <p>For notifications, open COVE from its icon on your Home Screen.</p>
    ) : null;
  if (state === "blocked")
    return <p>Notifications are blocked. Allow COVE in your phone&apos;s notification settings.</p>;
  return (
    <>
      <button className="option" disabled={busy} onClick={toggle}>
        <Bell size={20} />
        {busy ? "One moment…" : state === "on" ? "Notifications are on" : "Turn on notifications"}
        {state === "on" && <Check />}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

/** The one-time offer above the chat list. Settings has the lasting switch. */
export function NotificationOffer({ device }: { device: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void shouldOfferPush().then(setOpen);
  }, []);
  if (!open) return null;
  return (
    <div className="offer">
      <button
        onClick={() =>
          enablePush(device).then(
            () => setOpen(false),
            (e) => setError(e instanceof Error ? e.message : "Couldn't turn on notifications."),
          )
        }
      >
        <Bell size={18} /> {error || "Turn on notifications"}
      </button>
      <button
        aria-label="Not now"
        onClick={() => {
          declinePush();
          setOpen(false);
        }}
      >
        <X size={16} />
      </button>
    </div>
  );
}
