"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound, ShieldCheck, X } from "lucide-react";
import type { MatrixClient } from "matrix-js-sdk";
import { passwordAuth } from "./device-revocation";
import {
  RecoveryError,
  recoveryKeyMatches,
  recoveryKeySlot,
  restoreRecovery,
  setupRecovery,
  type RecoveryCrypto,
} from "./recovery";

type Status = {
  ssss: boolean;
  crossSigning: boolean;
  privateInSsss: boolean;
  privateOnDevice: boolean;
  backupTrusted: boolean | null;
};

function messageOf(error: unknown): string {
  return error instanceof RecoveryError
    ? error.message
    : "Something went wrong. Nothing was reset — you can try again.";
}

async function readStatus(client: MatrixClient): Promise<Status | null> {
  const api = client.getCrypto();
  if (!api) return null;
  try {
    const ssss = await api.isSecretStorageReady();
    const crossSigning = await api.isCrossSigningReady();
    const cross = await api.getCrossSigningStatus();
    const cached = cross.privateKeysCachedLocally;
    const privateOnDevice =
      cached.masterKey && cached.selfSigningKey && cached.userSigningKey;
    let backupTrusted: boolean | null = null;
    try {
      const check = await api.checkKeyBackupAndEnable();
      backupTrusted = check?.backupInfo ? check.trustInfo?.trusted === true : null;
    } catch {
      backupTrusted = null;
    }
    return {
      ssss,
      crossSigning,
      privateInSsss: cross.privateKeysInSecretStorage,
      privateOnDevice,
      backupTrusted,
    };
  } catch {
    return null;
  }
}

export function Recovery({ client, user }: { client: MatrixClient; user: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [password, setPassword] = useState("");
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState("");
  const confirmRef = useRef<((ok: boolean) => void) | null>(null);

  const crypto = client.getCrypto() as unknown as RecoveryCrypto | undefined;

  async function refresh() {
    setStatus(await readStatus(client));
  }

  useEffect(() => {
    // Load status on mount. State updates happen in the async continuation
    // (after the SDK calls resolve), never synchronously in the effect body.
    let alive = true;
    void (async () => {
      const next = await readStatus(client);
      if (alive) setStatus(next);
    })();
    return () => {
      alive = false;
    };
    // Status is read once per panel mount; operations refresh afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function beginSetup() {
    if (!crypto || busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      await setupRecovery(crypto, {
        // The key is displayed exactly once and returned to the SDK only
        // after the user re-enters it (local confirmation).
        confirmKey: (encoded) =>
          new Promise<boolean>((resolve) => {
            confirmRef.current = resolve;
            setShownKey(encoded);
            setConfirmText("");
            setCopied(false);
          }),
        authUploadDeviceSigningKeys: (makeRequest) =>
          makeRequest(passwordAuth(user, password)),
      });
      setPassword("");
      setDone(
        "Recovery is set up. Your recovery key is the only way to restore this " +
          "account on a new device — keep it stored offline.",
      );
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmKeySave() {
    if (!shownKey) return;
    const ok = recoveryKeyMatches(confirmText, shownKey);
    const resolve = confirmRef.current;
    confirmRef.current = null;
    setShownKey(null);
    resolve?.(ok);
  }

  function cancelKeySave() {
    const resolve = confirmRef.current;
    confirmRef.current = null;
    setShownKey(null);
    resolve?.(false);
  }

  async function beginRestore() {
    if (!crypto || busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const result = await restoreRecovery(crypto, recoveryKeySlot, pasted);
      const total = result.total ?? 0;
      const imported = result.imported ?? 0;
      setDone(
        total && imported < total
          ? `Partial restore: ${imported} of ${total} session keys imported. ` +
              "Partial restore is not complete recovery."
          : `Restore complete: ${imported} session keys imported. Older messages ` +
              "should now decrypt on this device.",
      );
      setPasted("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (!crypto) return null;

  // Step: show the generated key exactly once, with re-entry confirmation.
  if (shownKey !== null)
    return (
      <div style={{ marginTop: 12 }}>
        <h3>
          <KeyRound size={18} /> Your recovery key
        </h3>
        <p>
          This key is shown once. Write it down or print it and store it offline.
          It is never sent to COVE and cannot be shown again later.
        </p>
        <p
          style={{
            fontFamily: "monospace",
            fontSize: 18,
            letterSpacing: 1,
            background: "#f2f7ff",
            border: "1px solid #b9d4ff",
            borderRadius: 8,
            padding: "10px 12px",
            wordBreak: "break-all",
          }}
        >
          {shownKey}
        </p>
        <button
          className="option"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(shownKey)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}{" "}
          {copied ? "Copied" : "Copy key"}
        </button>
        <label htmlFor="confirm-key" style={{ display: "block", fontWeight: 650, marginTop: 16 }}>
          Now paste the key here to finish
        </label>
        <div>
          <input
            id="confirm-key"
            style={{ background: "#fff", border: "2px solid #2478ef" }}
            placeholder="Paste your recovery key"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {confirmText.trim() && !recoveryKeyMatches(confirmText, shownKey) && (
          <p className="bad" role="status">
            That doesn&apos;t match the key above yet. Tap Copy key, then paste it again.
          </p>
        )}
        <button
          className="primary"
          style={{ width: "100%" }}
          disabled={!recoveryKeyMatches(confirmText, shownKey)}
          onClick={confirmKeySave}
        >
          <Check size={16} /> I saved it — finish setup
        </button>
        <button className="option" onClick={cancelKeySave}>
          <X size={16} /> Cancel
        </button>
      </div>
    );

  return (
    <div style={{ marginTop: 12 }}>
      <h3>
        <KeyRound size={18} /> Recovery
      </h3>

      {error && (
        <p className="bad" role="alert">
          <AlertTriangle size={14} /> {error}
        </p>
      )}
      {done && (
        <p className="ok" role="status">
          <Check size={14} /> {done}
        </p>
      )}

      {status === null ? (
        <p>Checking recovery status…</p>
      ) : !status.ssss ? (
        <>
          <p>
            Create a recovery key now so this account can be restored on a new
            device. The key is shown once and stored offline by you — not by
            COVE. You will need this account&apos;s password.
          </p>
          <div className="field">
            <input
              type="password"
              placeholder="Account password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <button
            className="option"
            disabled={busy || password.length === 0}
            onClick={() => void beginSetup()}
          >
            <ShieldCheck size={16} /> {busy ? "Creating…" : "Create recovery key"}
          </button>
        </>
      ) : !status.privateOnDevice || !status.crossSigning ? (
        <>
          <p>
            This device cannot read earlier messages yet. Paste your recovery
            key to restore this account&apos;s keys and history. A wrong key
            changes nothing.
          </p>
          <div className="field">
            <input
              placeholder="Paste your recovery key"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <button
            className="option"
            disabled={busy || pasted.trim().length === 0}
            onClick={() => void beginRestore()}
          >
            <KeyRound size={16} /> {busy ? "Restoring…" : "Restore with recovery key"}
          </button>
        </>
      ) : (
        <>
          <p>
            <ShieldCheck size={14} /> Recovery is set up. Keep your recovery key
            stored offline — it is the only way to restore this account on a new
            device.
          </p>
          <p>
            Key backup:{" "}
            {status.backupTrusted === null
              ? "not enabled"
              : status.backupTrusted
                ? "enabled and trusted"
                : "enabled but not trusted — review needed"}{" "}
            (message history for encrypted rooms).
          </p>
        </>
      )}
    </div>
  );
}
