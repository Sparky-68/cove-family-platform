/** Preparing, sending and opening photos in the browser. */
import type { MatrixClient } from "matrix-js-sdk";
import { mediaPath, seal, unseal, type Photo } from "./photo-crypto";
import { assertCanSend } from "./messenger";

const LONGEST_SIDE = 2048;

/**
 * Shrink to a sensible size and re-save as JPEG. That also drops everything
 * hidden in the original file, including where the photo was taken.
 */
async function shrink(file: Blob) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const paint = canvas.getContext("2d")!;
    // JPEG has no transparency; without this, see-through parts turn black.
    paint.fillStyle = "white";
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    if (!blob) throw new Error();
    return { blob, w: canvas.width, h: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function sendPhoto(c: MatrixClient, room: string, device: string, file: Blob) {
  await assertCanSend(c, room);
  const { blob, w, h } = await shrink(file);
  const { data, sealed } = await seal(await blob.arrayBuffer());
  const r = await fetch("/api/photos", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-Cove-Device": device },
    body: data,
  });
  if (!r.ok) throw new Error();
  const { content_uri } = await r.json();
  const { MsgType } = await import("matrix-js-sdk");
  await c.sendMessage(room, {
    msgtype: MsgType.Image,
    body: "Photo",
    file: { ...sealed, url: content_uri },
    info: { mimetype: blob.type, size: blob.size, w, h },
  });
}

/** Opened photos, kept until COVE closes so scrolling back is instant. */
const opened = new Map<string, Promise<string>>();
/** The page's security policy forbids fetching blob: addresses, so keep the data. */
const blobs = new Map<string, Blob>();

export function openPhoto(photo: Photo, device: string): Promise<string> {
  let url = opened.get(photo.url);
  if (!url) {
    url = (async () => {
      const r = await fetch(`/api/photos?file=${encodeURIComponent(mediaPath(photo.url)!)}`, {
        headers: { "X-Cove-Device": device },
      });
      if (!r.ok) throw new Error();
      const blob = new Blob([await unseal(await r.arrayBuffer(), photo)], { type: photo.type });
      const next = URL.createObjectURL(blob);
      blobs.set(next, blob);
      return next;
    })();
    opened.set(photo.url, url);
    // A failure may be a lost signal, so let the next tap try again.
    url.catch(() => opened.delete(photo.url));
  }
  return url;
}

/** Drop a deleted photo from this phone's memory. */
export function forgetPhoto(photo: Photo) {
  void opened.get(photo.url)?.then(
    (url) => {
      URL.revokeObjectURL(url);
      blobs.delete(url);
    },
    () => {},
  );
  opened.delete(photo.url);
}

/** iPhones save through the share menu; everything else downloads. */
export async function savePhoto(url: string) {
  const blob = blobs.get(url);
  if (!blob) return;
  const name = `COVE photo.${blob.type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg"}`;
  const files = [new File([blob], name, { type: blob.type })];
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files }))
    return navigator.share({ files }).catch(() => {});
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
