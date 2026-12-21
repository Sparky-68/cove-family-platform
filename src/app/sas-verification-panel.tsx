"use client";

import { useEffect, useRef, useState } from "react";
import {
  VerificationPhase,
  type ShowSasCallbacks,
  type VerificationRequest,
} from "matrix-js-sdk/lib/crypto-api/verification.js";
import { performSasVerification } from "./sas-verification";

type SasVerificationPanelProps = {
  request: VerificationRequest;
  /** Outgoing requests start immediately; incoming requests wait for Accept. */
  autoStart?: boolean;
  onDone: () => void;
  onClose: () => void;
};

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length < 180) return error.message;
  return "SAS verification failed. The device was not verified.";
}

export function SasVerificationPanel({
  request,
  autoStart = true,
  onDone,
  onClose,
}: SasVerificationPanelProps) {
  const [sas, setSas] = useState<ShowSasCallbacks | null>(null);
  const [started, setStarted] = useState(autoStart);
  const [busy, setBusy] = useState(autoStart);
  const [error, setError] = useState("");
  const done = useRef(onDone);
  const close = useRef(onClose);
  const mounted = useRef(new Set<VerificationRequest>());
  const controller = useRef<{
    request: VerificationRequest;
    flow: Promise<void>;
  } | null>(null);
  const cancelTimers = useRef(
    new Map<VerificationRequest, ReturnType<typeof setTimeout>>(),
  );

  useEffect(() => {
    done.current = onDone;
    close.current = onClose;
  }, [onDone, onClose]);

  useEffect(() => {
    const mountedRequests = mounted.current;
    const timers = cancelTimers.current;
    mountedRequests.add(request);
    const pending = timers.get(request);
    if (pending) {
      clearTimeout(pending);
      timers.delete(request);
    }
    return () => {
      // Strict Mode replays effects in development. Delay cancellation so an
      // immediate setup replay keeps the same flow instead of aborting it.
      // The request-scoped timer also makes a queued-request change safe.
      const timer = setTimeout(() => {
        timers.delete(request);
        mountedRequests.delete(request);
        if (
          request.phase !== VerificationPhase.Done &&
          request.phase !== VerificationPhase.Cancelled
        )
          void request.cancel().catch(() => undefined);
      }, 0);
      timers.set(request, timer);
    };
  }, [request]);

  useEffect(() => {
    if (!started || controller.current?.request === request) return;
    const flow = performSasVerification(request, {
      onSas: (callbacks) => {
        if (!mounted.current.has(request)) return;
        if (!callbacks.sas.emoji && !callbacks.sas.decimal) {
          setError("The SDK did not provide SAS data. Verification was cancelled.");
          callbacks.cancel();
          return;
        }
        setSas(callbacks);
        setBusy(false);
      },
      onDone: () => {
        if (mounted.current.has(request)) done.current();
      },
      onError: (reason) => {
        if (!mounted.current.has(request)) return;
        setError(errorMessage(reason));
        setBusy(false);
      },
    });
    controller.current = { request, flow };
    const clearController = () => {
      if (controller.current?.flow === flow) controller.current = null;
    };
    void flow.then(clearController, clearController);
  }, [request, started]);

  function accept() {
    setError("");
    setBusy(true);
    setStarted(true);
  }

  async function confirm() {
    if (!sas || busy) return;
    setBusy(true);
    setError("");
    try {
      await sas.confirm();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  }

  function mismatch() {
    if (!sas || busy) return;
    setBusy(true);
    sas.mismatch();
  }

  function cancel() {
    if (sas) sas.cancel();
    else void request.cancel().catch(() => undefined);
    close.current();
  }

  function decline() {
    void request.cancel().catch(() => undefined);
    close.current();
  }

  if (!started)
    return (
      <>
        <h2>SAS verification request</h2>
        <p>
          {request.otherUserId}
          {request.otherDeviceId ? ` · ${request.otherDeviceId}` : ""}
        </p>
        <p>
          Accept only if you recognise this request. You will compare the SAS on
          both devices before anything is marked verified.
        </p>
        <button type="button" className="primary" onClick={accept} disabled={busy}>
          Accept &amp; use SAS
        </button>
        <button type="button" className="option" onClick={decline}>
          Decline
        </button>
      </>
    );

  if (error)
    return (
      <>
        <h2>SAS verification not completed</h2>
        <p role="alert">{error}</p>
        <button type="button" className="primary" onClick={cancel}>
          Close
        </button>
      </>
    );

  if (!sas)
    return (
      <>
        <h2>Starting SAS verification</h2>
        <p aria-live="polite">
          {busy ? "Accepting the request…" : "Waiting for the other device…"}
        </p>
        <button type="button" className="option" onClick={cancel}>
          Cancel verification
        </button>
      </>
    );

  return (
    <>
      <h2>Compare the SAS</h2>
      <p>
        Compare these values on both devices. Select &quot;They match&quot; only
        after you have compared them in person or through another trusted channel.
      </p>
      {sas.sas.emoji && (
        <div className="sas-emoji" aria-label="SAS emoji">
          {sas.sas.emoji.map(([emoji, name], index) => (
            <span key={`${index}-${name}`} title={name} aria-label={name}>
              {emoji}
            </span>
          ))}
        </div>
      )}
      {sas.sas.decimal && (
        <p className="sas-decimal" aria-label="SAS decimal">
          {sas.sas.decimal.join(" · ")}
        </p>
      )}
      <p aria-live="polite">
        {busy ? "Confirming… waiting for both devices to finish." : ""}
      </p>
      <button type="button" className="primary" onClick={confirm} disabled={busy}>
        They match
      </button>
      <button type="button" className="option" onClick={mismatch} disabled={busy}>
        They do not match
      </button>
      <button type="button" className="option" onClick={cancel}>
        Cancel verification
      </button>
    </>
  );
}
