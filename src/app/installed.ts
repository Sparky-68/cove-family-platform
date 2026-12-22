/** Is COVE running as an installed app rather than in a browser tab? */
export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** iPads report themselves as Macs, but Macs have no touch screen. */
export const isAppleMobile = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export const isAndroid = () => /Android/.test(navigator.userAgent);

/** "COVE app on iPhone" or "Brave on Mac", for the list of sign-ins. */
export function deviceName() {
  const ua = navigator.userAgent;
  const where = /iPhone/.test(ua)
    ? "iPhone"
    : isAppleMobile()
      ? "iPad"
      : isAndroid()
        ? "Android"
        : /Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : "a computer";
  if (isInstalled()) return `COVE app on ${where}`;
  const browser =
    "brave" in navigator
      ? "Brave"
      : /Edg/.test(ua)
        ? "Edge"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome|CriOS/.test(ua)
            ? "Chrome"
            : /Safari/.test(ua)
              ? "Safari"
              : "Browser";
  return `${browser} on ${where}`;
}
