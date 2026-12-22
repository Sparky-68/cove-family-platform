/** Browser side of notifications. The server side is src/app/api/push. */
import { isInstalled } from "./installed";

const OFF = "cove.push.off";

export type PushState = "unsupported" | "blocked" | "off" | "on";

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const headers = (device: string) => ({
  "Content-Type": "application/json",
  "X-Cove-Device": device,
});

async function serverKey(device: string): Promise<string | null> {
  const r = await fetch("/api/push", { headers: headers(device) });
  return r.ok ? (await r.json()).publicKey : null;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const registration = await navigator.serviceWorker.getRegistration();
  return Notification.permission === "granted" &&
    !localStorage.getItem(OFF) &&
    (await registration?.pushManager.getSubscription())
    ? "on"
    : "off";
}

/** Offer notifications once in the installed app, until answered either way. */
export const shouldOfferPush = async () =>
  isInstalled() &&
  !localStorage.getItem(OFF) &&
  (await pushState()) === "off" &&
  Notification.permission === "default";
export const declinePush = () => localStorage.setItem(OFF, "1");

async function subscribe(device: string) {
  const key = await serverKey(device);
  if (!key) throw new Error("Notifications aren't set up on the server yet.");
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  let subscription = await pushManager.getSubscription();
  if (!subscription) {
    subscription = await pushManager.subscribe(options);
  } else {
    // A restored server may have a new key, which makes old subscriptions useless.
    const current = new Uint8Array(subscription.options.applicationServerKey ?? new ArrayBuffer(0));
    const encoded = btoa(String.fromCharCode(...current))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (encoded !== key) {
      await subscription.unsubscribe();
      subscription = await pushManager.subscribe(options);
    }
  }
  const r = await fetch("/api/push", {
    method: "POST",
    headers: headers(device),
    body: JSON.stringify(subscription),
  });
  if (!r.ok) throw new Error("Couldn't turn on notifications. Try again.");
}

/** Must be called from a tap: iPhones only show the permission box then. */
export async function enablePush(device: string) {
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("Notifications are blocked in your phone's settings.");
  await subscribe(device);
  localStorage.removeItem(OFF);
}

/** Every sign-in gets a new session, so tell the server about this phone again. */
export async function renewPush(device: string) {
  if (supported() && Notification.permission === "granted" && !localStorage.getItem(OFF))
    await subscribe(device);
}

export async function disablePush(device: string) {
  localStorage.setItem(OFF, "1");
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await fetch("/api/push", {
    method: "DELETE",
    headers: headers(device),
    body: JSON.stringify(subscription),
  }).catch(() => {});
  await subscription.unsubscribe();
}
