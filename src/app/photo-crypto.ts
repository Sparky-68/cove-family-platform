/**
 * Photo encryption: Matrix's standard encrypted attachments (AES-256-CTR with
 * a SHA-256 of the ciphertext). The server stores only the ciphertext; the key
 * travels inside the end-to-end encrypted message.
 */
export type SealedFile = {
  v: "v2";
  url: string;
  key: { kty: "oct"; alg: "A256CTR"; ext: true; k: string; key_ops: string[] };
  iv: string;
  hashes: { sha256: string };
};

export type Photo = SealedFile & { type: string; w: number; h: number };

/** Never SVG or HTML: those could run code. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const toBase64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/=+$/, "");
const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export async function seal(plain: ArrayBuffer) {
  const key = await crypto.subtle.generateKey({ name: "AES-CTR", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  // The low half is the block counter and starts at zero, as the spec requires.
  const iv = new Uint8Array(16);
  crypto.getRandomValues(iv.subarray(0, 8));
  const data = await crypto.subtle.encrypt({ name: "AES-CTR", counter: iv, length: 64 }, key, plain);
  const { k } = await crypto.subtle.exportKey("jwk", key);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const sealed: Omit<SealedFile, "url"> = {
    v: "v2",
    key: { kty: "oct", alg: "A256CTR", ext: true, k: k!, key_ops: ["encrypt", "decrypt"] },
    iv: toBase64(iv),
    hashes: { sha256: toBase64(hash) },
  };
  return { data, sealed };
}

export async function unseal(data: ArrayBuffer, file: SealedFile): Promise<ArrayBuffer> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  if (toBase64(hash) !== file.hashes.sha256.replace(/=+$/, ""))
    throw new Error("This photo was changed or damaged on the way.");
  const key = await crypto.subtle.importKey(
    "raw",
    fromBase64(file.key.k),
    { name: "AES-CTR" },
    false,
    ["decrypt"],
  );
  return crypto.subtle.decrypt(
    { name: "AES-CTR", counter: fromBase64(file.iv), length: 64 },
    key,
    data,
  );
}

const MXC = /^mxc:\/\/([a-z0-9.:-]{1,255})\/([A-Za-z0-9_-]{1,255})$/;
export const mediaPath = (url: string) => {
  const [, host, id] = MXC.exec(url) ?? [];
  return id ? `${host}/${id}` : null;
};

/** Read a photo message, or null if it isn't one this app can safely show. */
export function photoFrom(content: Record<string, unknown>): Photo | null {
  if (content.msgtype !== "m.image") return null;
  const file = content.file as SealedFile | undefined;
  const info = content.info as { mimetype?: unknown; w?: unknown; h?: unknown } | undefined;
  if (
    file?.v !== "v2" ||
    typeof file.url !== "string" ||
    !mediaPath(file.url) ||
    typeof file.key?.k !== "string" ||
    typeof file.iv !== "string" ||
    typeof file.hashes?.sha256 !== "string" ||
    !PHOTO_TYPES.includes(info?.mimetype as string)
  )
    return null;
  const size = (n: unknown) => (typeof n === "number" && n > 0 && n < 100000 ? n : 1);
  return { ...file, type: info!.mimetype as string, w: size(info!.w), h: size(info!.h) };
}
