import type { MatrixClient } from "matrix-js-sdk";
import type { RoomMessageEventContent } from "matrix-js-sdk/lib/@types/events.js";
export type Place = { lat: number; lon: number; /** Metres either way. */ within?: number };

/** The standard Matrix shape for a pin, so other Matrix apps can read it too. */
export const placeContent = (p: Place) => ({
  msgtype: "m.location" as const,
  body: "Location",
  geo_uri: `geo:${p.lat.toFixed(5)},${p.lon.toFixed(5)}${p.within ? `;u=${Math.ceil(p.within)}` : ""}`,
});

const GEO = /^geo:(-?\d{1,3}(?:\.\d{1,15})?),(-?\d{1,3}(?:\.\d{1,15})?)(?:,-?\d+(?:\.\d+)?)?((?:;[a-z0-9-]+(?:=[^;]*)?)*)$/i;

/** Read a location message, or null if it isn't a real place. */
export function placeFrom(content: Record<string, unknown>): Place | null {
  if (content.msgtype !== "m.location" || typeof content.geo_uri !== "string") return null;
  const [, a, b, rest] = GEO.exec(content.geo_uri) ?? [];
  if (a === undefined) return null;
  const lat = Number(a),
    lon = Number(b),
    within = Number(/;u=(\d+(?:\.\d+)?)(?:;|$)/i.exec(rest)?.[1]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, within: within > 0 ? within : undefined };
}

/** Built only from numbers. Apple devices get Apple Maps, the rest Google Maps. */
export function mapLink({ lat, lon }: Place, agent: string) {
  const at = `${lat},${lon}`;
  return /iPhone|iPad|Macintosh/.test(agent)
    ? `https://maps.apple.com/?ll=${at}&q=${at}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(at)}`;
}

export const roughly = (metres: number) =>
  metres < 1000
    ? `${Math.max(10, Math.ceil(metres / 10) * 10)} metres`
    : `${Math.ceil(metres / 1000)} km`;

/** Ask the phone where it is, once. Nothing keeps watching afterwards. */
export function findMe(): Promise<Place> {
  return new Promise((found, failed) => {
    if (!navigator.geolocation)
      return failed(new Error("This phone or computer can't share its location."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        found({ lat: coords.latitude, lon: coords.longitude, within: coords.accuracy }),
      (e) =>
        failed(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? "COVE isn't allowed to see your location. In Settings, allow Location for COVE or your web browser, then try again."
              : "Couldn't find where you are. Try again, or move nearer a window.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

export async function sendPlace(c: MatrixClient, room: string, place: Place) {
  const { assertCanSend } = await import("./messenger");
  await assertCanSend(c, room);
  // The SDK's types want a newer "m.asset" field too, which is optional in Matrix.
  await c.sendMessage(room, placeContent(place) as unknown as RoomMessageEventContent);
}
