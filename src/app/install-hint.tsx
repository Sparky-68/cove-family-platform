"use client";
import { useEffect, useState } from "react";
import { Share, SquarePlus } from "lucide-react";
import { isAndroid, isAppleMobile, isInstalled } from "./installed";

type InstallPrompt = Event & { prompt: () => Promise<unknown> };

/**
 * Shown before sign-in on a phone browser. On iPhone the Home Screen app has
 * its own storage, so signing in here first would create a second device that
 * can't read the first one's messages.
 */
export function InstallHint() {
  const [phone, setPhone] = useState<"apple" | "android">();
  const [install, setInstall] = useState<InstallPrompt>();

  useEffect(() => {
    const ready = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", ready);
    // After mount, because the server can't know which phone this is.
    void Promise.resolve().then(() => {
      if (!isInstalled()) setPhone(isAppleMobile() ? "apple" : isAndroid() ? "android" : undefined);
    });
    return () => window.removeEventListener("beforeinstallprompt", ready);
  }, []);

  if (phone === "apple")
    return (
      <div className="install">
        <strong>Get the COVE app first</strong>
        <ol>
          <li>
            Tap <Share size={16} aria-label="Share" /> <b>Share</b> in Safari
          </li>
          <li>
            Tap <SquarePlus size={16} aria-hidden /> <b>Add to Home Screen</b>, then <b>Add</b>
          </li>
          <li>Open COVE from your Home Screen and sign in there</li>
        </ol>
      </div>
    );
  if (phone === "android")
    return (
      <div className="install">
        <strong>Get the COVE app first</strong>
        {install && (
          <button type="button" className="primary" onClick={() => void install.prompt()}>
            Install COVE
          </button>
        )}
        <a className="primary" href="/cove.apk" download>
          Download the Android app (APK)
        </a>
      </div>
    );
  return null;
}
