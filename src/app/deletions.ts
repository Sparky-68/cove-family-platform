import type { MatrixClient, Room } from "matrix-js-sdk";
import type { Photo } from "./photo-crypto";
import { forgetPhoto } from "./photos";

/**
 * What one person has taken off their own COVE. Kept in their private settings
 * for the chat on the server, so it follows them to every phone and computer.
 */
const HIDDEN = "uk.familychat.hidden";
export type Hidden = {
  /** Everything up to this moment is hidden: the chat was deleted then. */
  before: number;
  ids: string[];
};

export function parseHidden(content: unknown): Hidden {
  const c = (content ?? {}) as Partial<Hidden>;
  return {
    before: Number.isFinite(c.before) ? Number(c.before) : 0,
    ids: Array.isArray(c.ids) ? c.ids.filter((id) => typeof id === "string") : [],
  };
}

export const isHidden = (hidden: Hidden, id: string, sentAt: number) =>
  sentAt <= hidden.before || hidden.ids.includes(id);

export const hiddenIn = (room: Room) => parseHidden(room.getAccountData(HIDDEN)?.getContent());

const save = (c: MatrixClient, room: string, hidden: Hidden) =>
  c.setRoomAccountData(room, HIDDEN as never, hidden as never);

/** Take your own message out of the chat for everybody. */
export async function deleteForEveryone(c: MatrixClient, room: string, id: string, photo?: Photo) {
  await c.redactEvent(room, id);
  if (photo) forgetPhoto(photo);
}

/** Take somebody else's message off your own COVE only. */
export async function deleteForMe(c: MatrixClient, id: string, message: string, photo?: Photo) {
  const { before, ids } = hiddenIn(c.getRoom(id)!);
  await save(c, id, { before, ids: [...ids.filter((x) => x !== message), message] });
  if (photo) forgetPhoto(photo);
}

/**
 * Empty the chat for this person and drop it from their list. They stay in it,
 * because leaving would mean never hearing from the other person there again.
 */
export async function deleteChat(c: MatrixClient, id: string) {
  const events = c.getRoom(id)!.getLiveTimeline().getEvents();
  const last = events.findLast((e) => !e.status);
  await save(c, id, { before: Math.max(0, ...events.map((e) => e.getTs())), ids: [] });
  if (last) await c.sendReadReceipt(last).catch(() => {});
}
