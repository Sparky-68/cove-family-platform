import type { MatrixClient } from "matrix-js-sdk";
import {
  createScopedCryptoDatabasePrefix,
  establishScopedDeviceBinding,
  legacyDeviceBindingKey,
  markScopedCryptoStoreInitializing,
  markScopedCryptoStoreReady,
  pendingScopedDeviceBindingKey,
  requireExistingScopedCryptoStore,
  resolveCryptoStoreBinding,
  resolveScopedCryptoState,
  scopedDeviceBindingKey,
  scopedCryptoStateKey,
  writePendingScopedDeviceBinding,
} from "./crypto-store-binding";
import {
  acquireDeviceBindingLock,
  acquireLegacyCryptoStoreLock,
  acquireScopedCryptoStoreLock,
} from "./crypto-store-lock.mjs";
import { canonicalMatrixUserId as buildCanonicalMatrixUserId } from "./matrix-user-id";
export type Message = {
  id: string;
  from: string;
  text: string;
  time: string;
  pic?: string;
  heart?: boolean;
  day?: string;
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
};
export const time = (date = new Date()) =>
  date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export async function login(
  user: string,
  password: string,
  update: (chats: Chat[]) => void,
  status: (label: string) => void,
  registerNewDevice = false,
  matrixServerName: string,
) {
  const sdk = await import("matrix-js-sdk");
  const account = user.toLowerCase();
  const canonicalMatrixUserId = buildCanonicalMatrixUserId(user, matrixServerName);
  if (!canonicalMatrixUserId) throw new Error("COVE could not confirm this Matrix account.");

  let releaseBindingLock: (() => void) | undefined;
  let releaseDeviceLock: (() => void) | undefined;
  let deviceId = "";
  let databasePrefix = "";
  let legacyStore = false;
  let newRegistration = false;
  let pendingBindingJson = "";
  let sessionConfirmed = false;
  let c: MatrixClient | undefined;

  try {
    // Serialize first-device binding creation before examining or writing it.
    releaseBindingLock = await acquireDeviceBindingLock(canonicalMatrixUserId, location.origin);
    const resolution = resolveCryptoStoreBinding({
      canonicalMatrixUserId,
      legacyDeviceId: localStorage.getItem(legacyDeviceBindingKey(account)),
      scopedBindingJson: localStorage.getItem(scopedDeviceBindingKey(canonicalMatrixUserId)),
      pendingBindingJson: localStorage.getItem(
        pendingScopedDeviceBindingKey(canonicalMatrixUserId),
      ),
    });

    if (resolution.kind === "pending") {
      throw new Error("Device setup was interrupted. Stop and seek help.");
    }
    if (resolution.kind === "malformed" || resolution.kind === "conflicting") {
      throw new Error("Device storage is uncertain. Stop and seek help.");
    }

    if (resolution.kind === "legacy") {
      if (registerNewDevice) throw new Error("This browser already has a device binding.");
      deviceId = resolution.deviceId;
      databasePrefix = resolution.databasePrefix;
      legacyStore = true;
      releaseDeviceLock = await acquireLegacyCryptoStoreLock(location.origin);
      releaseBindingLock();
      releaseBindingLock = undefined;
    } else if (resolution.kind === "scoped") {
      if (registerNewDevice) throw new Error("This browser already has a device binding.");
      deviceId = resolution.deviceId;
      databasePrefix = resolution.databasePrefix;
      releaseDeviceLock = await acquireScopedCryptoStoreLock(databasePrefix, location.origin);
      const cryptoState = resolveScopedCryptoState(
        localStorage.getItem(scopedCryptoStateKey(canonicalMatrixUserId)),
        canonicalMatrixUserId,
        deviceId,
      );
      if (cryptoState !== "ready") {
        throw new Error("Crypto setup was interrupted or is uncertain. Stop and seek help.");
      }
      try {
        await requireExistingScopedCryptoStore(databasePrefix);
      } catch (error) {
        if (error instanceof Error && error.message.includes("missing")) {
          throw new Error("Device crypto storage is missing. Stop and seek help.");
        }
        throw new Error("Device crypto storage cannot be checked in this browser.");
      }
      releaseBindingLock();
      releaseBindingLock = undefined;
    } else {
      if (!registerNewDevice) {
        throw new Error("New browser? Confirm new-device setup first.");
      }
      deviceId = createNewMatrixDeviceId();
      databasePrefix = createScopedCryptoDatabasePrefix(canonicalMatrixUserId, deviceId);
      try {
        pendingBindingJson = writePendingScopedDeviceBinding(
          localStorage,
          canonicalMatrixUserId,
          deviceId,
        );
      } catch {
        throw new Error("Device setup could not be saved. Stop and seek help.");
      }
      newRegistration = true;
    }

    const r = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, password, deviceId }),
    });
    if (!r.ok) {
      throw new Error(
        r.status === 429
          ? "Too many attempts. Try again later."
          : "Sign-in failed. Check your account and server.",
      );
    }
    const response = (await r.json()) as { user_id?: unknown; device_id?: unknown };
    if (response.user_id !== canonicalMatrixUserId || response.device_id !== deviceId) {
      throw new Error("Matrix identity did not match. Stop and seek help.");
    }
    sessionConfirmed = true;

    if (newRegistration) {
      try {
        establishScopedDeviceBinding(
          localStorage,
          canonicalMatrixUserId,
          deviceId,
          pendingBindingJson,
        );
      } catch {
        throw new Error("Device setup could not be saved. Stop and seek help.");
      }
      releaseDeviceLock = await acquireScopedCryptoStoreLock(databasePrefix, location.origin);
      try {
        markScopedCryptoStoreInitializing(localStorage, canonicalMatrixUserId, deviceId);
      } catch {
        throw new Error("Crypto setup could not be saved. Stop and seek help.");
      }
      releaseBindingLock?.();
      releaseBindingLock = undefined;
    }

    c = sdk.createClient({
      fetchFn: (input, init) =>
        fetch(input, {
          ...init,
          headers: deviceHeaders(init?.headers, deviceId),
          credentials: "same-origin",
        }),
      baseUrl: location.origin + "/api/matrix",
      accessToken: "cookie-session",
      userId: canonicalMatrixUserId,
      deviceId,
    });
    if (c.getUserId() !== canonicalMatrixUserId || c.getDeviceId() !== deviceId) {
      throw new Error("Matrix identity did not match. Stop and seek help.");
    }
    // Plain legacy bindings keep the exact existing SDK prefix. Scoped storage
    // is used only after explicit new-device setup or for an established binding.
    if (legacyStore) await c.initRustCrypto();
    else await c.initRustCrypto({ cryptoDatabasePrefix: databasePrefix });
    // Fail closed: do not share room keys with unverified devices by default.
    c.getCrypto()!.globalBlacklistUnverifiedDevices = true;
    const keys = await c.getCrypto()!.getOwnDeviceKeys();
    if (!legacyStore) {
      if (typeof keys.ed25519 !== "string" || !keys.ed25519) {
        throw new Error("Crypto identity could not be confirmed. Stop and seek help.");
      }
      // Only first-time enrollment owns the initializing -> ready transition.
      // An established scoped device was validated as ready before login and
      // must retain that marker on every subsequent open.
      if (newRegistration) {
        try {
          markScopedCryptoStoreReady(localStorage, canonicalMatrixUserId, deviceId);
        } catch {
          throw new Error("Crypto state could not be saved. Stop and seek help.");
        }
      }
    }
    function refresh() {
      const chats: Chat[] = [];
      for (const room of c!.getRooms()) {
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
        for (const e of room.getLiveTimeline().getEvents()) {
          if (!e.isEncrypted() || !e.getId() || e.status) continue;
          const date = new Date(e.getTs());
          const text =
            e.isDecryptionFailure() || e.getType() === "m.room.encrypted"
              ? "Unable to decrypt on this device"
              : e.getType() === "m.room.message" &&
                  e.getContent().msgtype === "m.text"
                ? e.getContent().body
                : null;
          if (typeof text === "string")
            messages.push({
              id: e.getId()!,
              text,
              from: e.getSender() === canonicalMatrixUserId ? "You" : e.getSender()!,
              time: time(date),
              day:
                date.toDateString() === new Date().toDateString()
                  ? "Today"
                  : date.toLocaleDateString(),
            });
        }
        chats.push({
          id: room.roomId,
          name: room.name,
          people: room.getJoinedMembers().map((m) => m.userId),
          group: room.getJoinedMemberCount() > 2,
          unread: room.getUnreadNotificationCount(),
          messages,
          invite,
        });
      }
      update(chats);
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
    await c.startClient({ initialSyncLimit: 100 });
    return {
      client: c,
      user: canonicalMatrixUserId,
      device: deviceId,
      key: keys.ed25519,
      release: releaseDeviceLock!,
    };
  } catch (error) {
    try {
      c?.stopClient();
    } catch {
      // The store lock must still be released if client shutdown fails.
    }
    releaseDeviceLock?.();
    releaseBindingLock?.();
    if (sessionConfirmed || newRegistration) {
      try {
        await fetch("/api/session", {
          method: "DELETE",
          headers: { "X-Cove-Device": deviceId },
        });
      } catch {
        // A failed best-effort logout must not keep either browser lock held.
      }
    }
    if (error instanceof Error && error.message.length < 60) throw error;
    throw new Error("Encrypted session unavailable.");
  }
}

export async function send(c: MatrixClient, id: string, text: string) {
  const room = c.getRoom(id);
  if (
    room?.getMyMembership() !== "join" ||
    room.currentState.getStateEvents("m.room.encryption", "")?.getContent()
      .algorithm !== "m.megolm.v1.aes-sha2" ||
    !(await c.getCrypto()?.isEncryptionEnabledInRoom(id))
  )
    throw Error();
  await c.sendTextMessage(id, text);
}
export async function create(c: MatrixClient, name: string, people: string[]) {
  const sdk = await import("matrix-js-sdk");
  if (!people.every((x) => /^[a-z0-9._=-]{1,64}$/.test(x))) throw Error();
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

/** Generate a device ID only after explicit new-device registration is selected. */
function createNewMatrixDeviceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `COVE_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function deviceHeaders(init: HeadersInit | undefined, id: string) {
  const h = new Headers(init);
  h.set("X-Cove-Device", id);
  return h;
}
