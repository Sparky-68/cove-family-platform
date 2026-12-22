/**
 * Emoji check requests already dealt with on this device.
 *
 * The SDK forgets them when COVE closes, then finds the old request again in
 * the chat for ten minutes afterwards and reports it as new.
 */
const KEY = "cove.answered-requests.v1";
// Requests expire after ten minutes, so only the latest few can come back.
const KEEP = 20;

export function answeredRequests(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberAnswered(id: string | undefined) {
  if (!id) return;
  try {
    const others = answeredRequests().filter((x) => x !== id);
    localStorage.setItem(KEY, JSON.stringify([...others, id].slice(-KEEP)));
  } catch {
    // Without storage the worst case is being asked once more.
  }
}
