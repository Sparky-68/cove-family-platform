"use client";
import { useEffect, useRef, useState } from "react";
import type { Photo } from "./photo-crypto";
import { openPhoto } from "./photos";

/** A photo in a chat. Fetched only once it is about to scroll into view. */
export function PhotoView({
  photo,
  device,
  zoom,
}: {
  photo: Photo;
  device: string;
  zoom: (url: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [state, setState] = useState<"" | "loading" | "failed">("");
  const box = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (url || state === "failed") return;
    let alive = true;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watch.disconnect();
        setState("loading");
        openPhoto(photo, device).then(
          (next) => alive && setUrl(next),
          () => alive && setState("failed"),
        );
      },
      { rootMargin: "400px" },
    );
    if (box.current) watch.observe(box.current);
    return () => {
      alive = false;
      watch.disconnect();
    };
    // photo is a new object on every refresh; its address says which one it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.url, device, state === "failed", url]);

  return (
    <button
      ref={box}
      className="photo sealed"
      // The shape is known before the photo arrives, so the chat doesn't jump.
      style={{ aspectRatio: `${photo.w} / ${photo.h}`, width: Math.min(260, (320 * photo.w) / photo.h) }}
      onClick={() => (url ? zoom(url) : setState(""))}
    >
      {url ? (
        <img src={url} alt="Shared photo" />
      ) : (
        <span>{state === "failed" ? "Couldn't open. Tap to try again" : "Loading photo…"}</span>
      )}
    </button>
  );
}
