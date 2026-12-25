"use client";
import { useEffect, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import { MapPin } from "lucide-react";
import { findMe, mapLink, roughly, sendPlace, type Place } from "./location";

/** A pin in a chat. It opens the phone's own maps app; COVE loads no map itself. */
export function PlaceView({ place }: { place: Place }) {
  return (
    <a
      className="place"
      href={mapLink(place, navigator.userAgent)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      <MapPin size={26} />
      <span>
        <strong>Location</strong>
        <small>
          Tap to open in maps
          {place.within ? `, within ${roughly(place.within)}` : ""}
        </small>
      </span>
    </a>
  );
}

/** Finds you once when opened, and sends nothing until you press Send. */
export function SendLocation({
  client,
  room,
  to,
  group,
  done,
}: {
  client: MatrixClient;
  room: string;
  to: string;
  group?: boolean;
  done: () => void;
}) {
  const [attempt, again] = useState(0),
    [place, found] = useState<Place>(),
    [busy, wait] = useState(false),
    [error, notify] = useState("");
  useEffect(() => {
    let open = true;
    findMe().then(
      (p) => open && found(p),
      (e: Error) => open && notify(e.message),
    );
    return () => {
      open = false;
    };
  }, [attempt]);
  async function submit() {
    if (!place || busy) return;
    wait(true);
    notify("");
    try {
      await sendPlace(client, room, place);
      done();
    } catch {
      notify("Your location didn't send. Check your signal and try again.");
      wait(false);
    }
  }
  return (
    <>
      <p>
        This sends {to} a pin of where you are right now.
        {group ? " Everyone in the chat will see it." : ""} It won&apos;t follow you when you move.
      </p>
      {place ? (
        <PlaceView place={place} />
      ) : (
        !error && <p role="status">Finding where you are…</p>
      )}
      {error && <p role="alert">{error}</p>}
      {error && !place ? (
        <button
          className="primary"
          onClick={() => {
            notify("");
            again(attempt + 1);
          }}
        >
          Try again
        </button>
      ) : (
        <button className="primary" disabled={!place || busy} onClick={() => void submit()}>
          {busy ? "Sending…" : "Send my location"}
        </button>
      )}
    </>
  );
}
