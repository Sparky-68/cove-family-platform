import type { MatrixClient, MatrixEvent } from "matrix-js-sdk";
import { CryptoEvent } from "matrix-js-sdk/lib/crypto-api/CryptoEvent.js";
import { DecryptionFailureCode, OnlySignedDevicesIsolationMode } from "matrix-js-sdk/lib/crypto-api/index.js";
import type { VerificationRequest } from "matrix-js-sdk/lib/crypto-api/verification.js";
import {
  authenticityFromEncryptionInfo,
  type AuthenticityState,
} from "./authenticity";
import { normalizeUsername } from "./api/invites/protocol";
import { hiddenIn, isHidden } from "./deletions";
import { restoreDeviceKeys } from "./device-repair";
import { applyDeviceKeySharingPolicy } from "./device-policy";
import { deviceName, isInstalled } from "./installed";
import { placeFrom, type Place } from "./location";
import { photoFrom, type Photo } from "./photo-crypto";
import { makeSecretStorageCallbacks, recoveryKeySlot } from "./recovery";
import { VerificationRequestQueue } from "./verification-request-queue";
export type Message = {
  id: string;
  from: string;
  text: string;
  time: string;
  pic?: string;
  photo?: Photo;
  place?: Place;
  heart?: boolean;
  day?: string;
  /** Receive-side authenticity state; absent until enrichment resolves. */
  trust?: AuthenticityState;
};
export type Chat = {
  id: string;
  name: string;
  people: string[];
  messages: Message[];
  unread: number;
  avatar?: string;
  invite?: boolean;
  group?: boolean;
  /** Deleted by this person, and nobody has written in it since. */
  deleted?: boolean;
};
export const time = (date = new Date()) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** The account the installed app should reopen into. A name, never a secret. */
const RESUME = "cove.resume.v1";
export const savedAccount = () => {
  try {
    return localStorage.getItem(RESUME);
  } catch {
    return null;
  }
};
export const forgetAccount = () => localStorage.removeItem(RESUME);

/** The saved session has ended, so the person has to type their password. */
export class SessionEnded extends Error {}

export function login(
  typedUser: string,
  password: string,
  update: (chats: Chat[]) => void,
  status: (label: string) => void,
) {
  return connect(normalizeUsername(typedUser), password, update, status);
}

/** Reopen the installed app with the session cookie it already holds. */
export function resume(
  account: string,
  update: (chats: Chat[]) => void,
  status: (label: string) => void,
) {
  return connect(account, null, update, status);
}

async function connect(
  account: string,
  password: string | null,
  update: (chats: Chat[]) => void,
  status: (label: string) => void,
) {
  const sdk = await import("matrix-js-sdk");
  // Acquire before issuing login: each Matrix login can create a new device,
  // so the lock must be account-scoped rather than based on the returned ID.
  const stay = isInstalled();
  const releaseDeviceLock = await acquireDeviceLock(
    `cove-matrix-crypto:${location.origin}:${account}`,
  );
  let deviceId: string;
  try {
    deviceId = getStableDeviceId(account);
  } catch {
    releaseDeviceLock();
    throw new Error("Browser storage is unavailable. COVE cannot safely identify this device.");
  }
  let r: Response;
  try {
    r = await (password === null
      ? fetch("/api/session", { headers: { "X-Cove-Device": deviceId } })
      : fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ user: account, password, deviceId, stay }),
        }));
    if (!r.ok) {
      if (password === null && r.status === 401)
        throw new SessionEnded("Please sign in again.");
      throw Error(
        r.status === 429
          ? "Too many attempts. Try again later."
          : r.status < 500
            ? "Wrong username or password."
            : "The chat server isn't answering. Try again soon.",
      );
    }
  } catch (error) {
    releaseDeviceLock();
    throw error;
  }
  let response: { user_id?: string; device_id?: string };
  try {
    response = await r.json();
    if (typeof response.user_id !== "string" || response.device_id !== deviceId) {
      throw new Error("Unexpected Matrix device identity");
    }
  } catch {
    releaseDeviceLock();
    throw new Error("Unable to confirm this browser's Matrix device identity.");
  }
  const { user_id, device_id } = response as { user_id: string; device_id: string };
  // A failed new sign-in is revoked. A failed reopen is not: signing out would
  // delete this phone's Matrix device over what may be a passing problem.
  const abandon = async () => {
    if (password !== null)
      await fetch("/api/session", { method: "DELETE", headers: { "X-Cove-Device": device_id } });
  };
  // Hold the account lock for the complete crypto client lifetime.
  let c: MatrixClient;
  try {
    c = sdk.createClient({
    fetchFn: (input, init) =>
      fetch(input, {
        ...init,
        headers: deviceHeaders(init?.headers, device_id),
        credentials: "same-origin",
      }),
    baseUrl: location.origin + "/api/matrix",
    accessToken: "cookie-session",
    userId: user_id,
    deviceId: device_id,
    // Recovery key-only (owner decision 21 December 2026): the decoded
    // recovery key enters the SDK only through getSecretStorageKey, served
    // from session memory (src/app/recovery.ts). Never persisted anywhere.
    cryptoCallbacks: makeSecretStorageCallbacks(recoveryKeySlot),
    });
  } catch {
    releaseDeviceLock();
    await abandon();
    throw new Error("Unable to create the encrypted session.");
  }
  try {
    // In browsers, matrix-js-sdk defaults to its persistent IndexedDB Rust crypto store.
    // Do not disable it: doing so makes this device crypto state ephemeral.
    // Keep exactly one MatrixClient active for this IndexedDB at a time (SDK requirement).
    // The first account on a browser keeps the SDK's default store (existing
    // keys live there). Any other account gets its own store, because the SDK
    // refuses to open one that belongs to somebody else.
    try {
      await c.initRustCrypto();
    } catch (error) {
      if (!String(error).includes("doesn't match")) throw error;
      await c.initRustCrypto({ cryptoDatabasePrefix: `cove-crypto-${user_id}` });
    }
    // Fail closed: do not share room keys with unverified devices by default.
    // Applied before startClient() so no outbound room-key event can ever
    // observe the SDK default (sharing enabled). See src/app/device-policy.ts.
    if (!applyDeviceKeySharingPolicy(c.getCrypto()!, new OnlySignedDevicesIsolationMode())) {
      throw new Error("Unable to apply device key-sharing policy");
    }
    const keys = await c.getCrypto()!.getOwnDeviceKeys();
    // Not fatal: older messages still open, and the next start tries again.
    await restoreDeviceKeys(c).catch((e) => console.error("Device keys not restored", e));
    let refreshSeq = 0;
    function refresh() {
      const chats: Chat[] = [];
      const rendered: [string, MatrixEvent][] = [];
      for (const room of c.getRooms()) {
        const invite = room.getMyMembership() === "invite";
        if (
          !invite &&
          (room.getMyMembership() !== "join" ||
            room.currentState
              .getStateEvents(sdk.EventType.RoomEncryption, "")
              ?.getContent().algorithm !== "m.megolm.v1.aes-sha2")
        )
          continue;
        const messages: Message[] = [];
        const hidden = hiddenIn(room);
        for (const e of room.getLiveTimeline().getEvents()) {
          if (!e.isEncrypted() || !e.getId() || e.status || e.isRedacted()) continue;
          if (isHidden(hidden, e.getId()!, e.getTs())) continue;
          const date = new Date(e.getTs());
          const photo =
            e.getType() === "m.room.message" ? photoFrom(e.getContent()) : null;
          const place =
            e.getType() === "m.room.message" ? placeFrom(e.getContent()) : null;
          const text = photo || place
            ? ""
            : e.isDecryptionFailure() || e.getType() === "m.room.encrypted"
              ? // The sender's app holds keys back from a device that isn't set up,
                // and never sends them later, so say it can't be fixed here.
                e.decryptionFailureReason ===
                DecryptionFailureCode.MEGOLM_KEY_WITHHELD_FOR_UNVERIFIED_DEVICE
                ? "Sent before this device was set up, so it can't be opened here"
                : "Unable to decrypt on this device"
              : e.getType() === "m.room.message" &&
                  e.getContent().msgtype === "m.text"
                ? e.getContent().body
                : null;
          if (typeof text === "string") {
            rendered.push([e.getId()!, e]);
            messages.push({
              id: e.getId()!,
              text,
              photo: photo ?? undefined,
              place: place ?? undefined,
              from: e.getSender() === user_id ? "You" : e.getSender()!,
              time: time(date),
              day:
                date.toDateString() === new Date().toDateString()
                  ? "Today"
                  : date.toLocaleDateString(),
            });
          }
        }
        chats.push({
          id: room.roomId,
          name: room.name,
          people: room.getJoinedMembers().map((m) => m.userId),
          group: room.getJoinedMemberCount() > 2,
          unread: room.getUnreadNotificationCount(),
          messages,
          invite,
          deleted: !invite && hidden.before > 0 && !messages.length,
        });
      }
      update(chats);
      // Receive-side authenticity: second pass with the SDK's read-only
      // getEncryptionInfoForEvent(). Messages render immediately without an
      // indicator, then gain one when the info resolves (nothing is dropped,
      // no keys or trust state are touched). A stale pass is discarded when a
      // newer refresh has already started.
      const seq = ++refreshSeq;
      if (rendered.length && c.getCrypto()) {
        void Promise.all(
          rendered.map(async ([id, event]) => {
            const info = await c
              .getCrypto()!
              .getEncryptionInfoForEvent(event)
              .catch(() => null);
            return [id, info] as const;
          }),
        ).then((rows) => {
          if (seq !== refreshSeq) return;
          const infoById = new Map(rows);
          update(
            chats.map((chat) => ({
              ...chat,
              messages: chat.messages.map((m) => ({
                ...m,
                trust: authenticityFromEncryptionInfo(infoById.get(m.id)),
              })),
            })),
          );
        });
      }
    }
    c.on(sdk.ClientEvent.Sync, (state) => {
      status(
        ["PREPARED", "SYNCING"].includes(state)
          ? "Connected"
          : state === "ERROR"
            ? "Sync interrupted"
            : "Connecting",
      );
      refresh();
    });
    c.on(sdk.MatrixEventEvent.Decrypted, refresh);
    // Buffer verification requests from before the React panel mounts: its
    // own listener attaches only after the session state renders it, while
    // the sync loop below can deliver DM requests during initial sync.
    const verificationQueue = new VerificationRequestQueue<VerificationRequest>();
    c.on(CryptoEvent.VerificationRequestReceived, (request: VerificationRequest) =>
      verificationQueue.push(request),
    );
    await c.startClient({ initialSyncLimit: 100 });
    if (stay) localStorage.setItem(RESUME, account);
    // A name people will recognise under "Where you're signed in".
    void c.setDeviceDetails(device_id, { display_name: deviceName() }).catch(() => {});
    return {
      client: c,
      user: user_id,
      device: device_id,
      key: keys.ed25519,
      verificationQueue,
      release: releaseDeviceLock,
    };
  } catch {
    c.stopClient();
    releaseDeviceLock();
    await abandon();
    throw Error("Encrypted session unavailable.");
  }
}
/** Refuse to send anything into a chat that isn't joined and encrypted. */
export async function assertCanSend(c: MatrixClient, id: string) {
  const room = c.getRoom(id);
  if (
    room?.getMyMembership() !== "join" ||
    room.currentState.getStateEvents("m.room.encryption", "")?.getContent()
      .algorithm !== "m.megolm.v1.aes-sha2" ||
    !(await c.getCrypto()?.isEncryptionEnabledInRoom(id))
  )
    throw Error();
}
export async function send(c: MatrixClient, id: string, text: string) {
  await assertCanSend(c, id);
  await c.sendTextMessage(id, text);
}
export async function create(c: MatrixClient, name: string, typed: string[]) {
  const sdk = await import("matrix-js-sdk");
  const people = typed.map(normalizeUsername);
  if (!people.every((x) => /^[a-z0-9._=-]{1,64}$/.test(x))) throw Error();
  // One private chat per person: reopen it rather than start a second one.
  if (!name && people.length === 1) {
    const pair = [c.getUserId(), `@${people[0]}:${c.getDomain()}`];
    const existing = c.getRooms().find((room) => {
      if (room.getMyMembership() !== "join") return false;
      if (room.currentState.getStateEvents("m.room.name", "")?.getContent().name) return false;
      const members = room
        .getMembers()
        .filter((m) => m.membership === "join" || m.membership === "invite");
      return members.length === 2 && pair.every((id) => members.some((m) => m.userId === id));
    });
    if (existing) return existing.roomId;
  }
  return (
    await c.createRoom({
      name: name || undefined,
      invite: people.map((x) => `@${x}:${c.getDomain()}`),
      preset: sdk.Preset.PrivateChat,
      creation_content: { "m.federate": false },
      initial_state: [
        {
          type: sdk.EventType.RoomEncryption,
          state_key: "",
          content: { algorithm: "m.megolm.v1.aes-sha2" },
        },
      ],
    })
  ).room_id;
}

/**
 * The Matrix device ID is an opaque, non-secret identifier. It is stored in
 * localStorage only; passwords, access tokens and encryption keys never are.
 * Keep it per account so one browser profile can safely hold multiple users.
 */
function getStableDeviceId(account: string): string {
  const key = `cove.matrix.device.v1:${account}`;
  const existing = localStorage.getItem(key);
  if (existing) {
    if (!/^COVE_[A-F0-9]{32}$/.test(existing)) throw new Error("Invalid stored device identifier.");
    return existing;
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = `COVE_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  localStorage.setItem(key, id);
  return id;
}

function deviceHeaders(init: HeadersInit | undefined, id: string) {
  const h = new Headers(init);
  h.set("X-Cove-Device", id);
  return h;
}

/**
 * Acquire an exclusive browser lock for this Matrix device. The lock is held
 * until the returned release function is called. Browser lock ownership is
 * automatically released if the tab/process exits or crashes.
 */
function acquireDeviceLock(name: string): Promise<() => void> {
  if (!("locks" in navigator) || !navigator.locks?.request) {
    throw new Error("This browser cannot safely coordinate encrypted sessions. Use a supported browser.");
  }
  return new Promise((resolve, reject) => {
    let release!: () => void;
    let acquired = false;
    const held = new Promise<void>((done) => {
      release = done;
    });
    const task = navigator.locks.request(
      name,
      { mode: "exclusive", ifAvailable: true },
      async (lock) => {
        if (!lock) throw new Error("This Matrix device is already active in another tab.");
        acquired = true;
        resolve(() => release());
        await held;
      },
    );
    void task.catch((error: unknown) => {
      if (!acquired) reject(error);
    });
  });
}
