"use client";
import { useEffect, useRef, useState } from "react";
import { Check, KeyRound } from "lucide-react";
import type { MatrixClient } from "matrix-js-sdk";
import { passwordAuth } from "./device-revocation";
import { readFreshStatus } from "./recovery-status";
import {
  RecoveryError,
  recoveryKeySlot,
  restoreRecovery,
  setupRecovery,
  type RecoveryCrypto,
} from "./recovery";

type Step = "" | "start" | "key" | "finishing" | "password" | "restore";

/**
 * Shown over the inbox when this device can't yet send or read messages: once
 * after joining (save a new key), or on a new phone (enter the saved one).
 */
export function FirstRun({
  client,
  user,
  password,
}: {
  client: MatrixClient;
  user: string;
  /** The password just typed, so that nobody has to type it twice. */
  password: string;
}) {
  const [step, setStep] = useState<Step>("");
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = useRef<((ok: boolean) => void) | null>(null);
  const crypto = client.getCrypto() as unknown as RecoveryCrypto;

  useEffect(() => {
    let alive = true;
    void readFreshStatus(client).then((s) => {
      if (!alive || !s) return;
      if (!s.ssss) setStep("start");
      else if (!s.privateOnDevice || !s.crossSigning) setStep("restore");
    });
    return () => {
      alive = false;
    };
  }, [client]);

  async function setup(secret: string) {
    setError("");
    setSaved(false);
    try {
      await setupRecovery(crypto, {
        confirmKey: (encoded) =>
          new Promise<boolean>((resolve) => {
            confirm.current = resolve;
            setKey(encoded);
            setStep("key");
          }),
        // A first set-up needs no password. Replacing old keys does.
        authUploadDeviceSigningKeys: (send) => send(secret ? passwordAuth(user, secret) : null),
      });
      setKey("");
      setStep("");
    } catch (e) {
      setKey("");
      const needsPassword = (e as { httpStatus?: number })?.httpStatus === 401;
      setError(
        needsPassword
          ? "Type your COVE password to finish."
          : e instanceof RecoveryError
            ? e.message
            : "That didn't work. Check your connection and try again.",
      );
      setStep(needsPassword ? "password" : "start");
    }
  }

  async function save() {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches)
        await navigator.share({ title: "My COVE key", text: `My COVE key: ${key}` });
      else await navigator.clipboard.writeText(key);
      setSaved(true);
    } catch {
      // The person closed the share sheet, so nothing was saved.
    }
  }

  async function restore() {
    setBusy(true);
    setError("");
    try {
      await restoreRecovery(crypto, recoveryKeySlot, typed.replace(/^.*key:/i, ""));
      setTyped("");
      setStep("");
    } catch (e) {
      setError(e instanceof RecoveryError ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!step) return null;
  return (
    <div className="login first-run" role="dialog" aria-label="Finish setting up COVE">
      <form onSubmit={(e) => e.preventDefault()}>
        <KeyRound color="#2576ed" size={34} />
        {step === "start" && (
          <>
            <h2>One last thing</h2>
            <p>COVE will make you a spare key. It gets your messages back if you lose or change your phone.</p>
            <button className="primary" onClick={() => void setup(password)}>
              Make my key
            </button>
          </>
        )}
        {step === "key" && (
          <>
            <h2>Save your spare key</h2>
            <p>Keep it somewhere safe, like your Passwords or Notes app. COVE can&apos;t show it again.</p>
            <p className="spare-key">{key}</p>
            <button type="button" className="primary" onClick={() => void save()}>
              {saved ? "Saved. Save it again" : "Save my key"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!saved}
              onClick={() => {
                setStep("finishing");
                confirm.current?.(true);
              }}
            >
              <Check size={16} /> I&apos;ve saved it, start chatting
            </button>
          </>
        )}
        {step === "finishing" && <h2>Finishing up…</h2>}
        {step === "password" && (
          <>
            <h2>Confirm it&apos;s you</h2>
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <button
              className="primary"
              disabled={!typed}
              onClick={() => {
                const secret = typed;
                setTyped("");
                void setup(secret);
              }}
            >
              Continue
            </button>
          </>
        )}
        {step === "restore" && (
          <>
            <h2>Welcome back</h2>
            <p>This is a new phone or browser. Paste the spare key you saved when you joined, to get your messages back.</p>
            <input
              placeholder="Paste your spare key"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <button className="primary" disabled={busy || !typed.trim()} onClick={() => void restore()}>
              {busy ? "Getting your messages…" : "Get my messages back"}
            </button>
            <button type="button" className="option" onClick={() => setStep("")}>
              Not now (you won&apos;t be able to chat on this device yet)
            </button>
          </>
        )}
        <p role="alert">{error}</p>
      </form>
    </div>
  );
}
