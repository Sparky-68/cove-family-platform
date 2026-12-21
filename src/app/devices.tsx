import { useCallback, useEffect, useRef, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import {
  CryptoEvent,
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
  type ShowSasCallbacks,
  type VerificationRequest,
  type Verifier,
} from "matrix-js-sdk/lib/crypto-api";

type Identity = { user: string; id: string; key: string; verified: boolean };

export function Devices({ client, people }: { client: MatrixClient; people: string[] }) {
  const [devices, setDevices] = useState<Identity[]>([]);
  const [status, setStatus] = useState("");
  const [request, setRequest] = useState<VerificationRequest>();
  const [phase, setPhase] = useState<VerificationPhase>();
  const [sas, setSas] = useState<ShowSasCallbacks>();
  const verifierRef = useRef<Verifier | undefined>(undefined);
  const crypto = client.getCrypto();

  const load = useCallback(async () => {
    if (!crypto) return setStatus("Matrix verification is unavailable.");
    try {
      setStatus("Reading device keys…");
      const users = await crypto.getUserDeviceInfo(people, true);
      const list: Identity[] = [];
      for (const [user, entries] of users) {
        for (const [id, device] of entries) {
          const key = device.getFingerprint();
          if (!key || (user === client.getUserId() && id === client.getDeviceId())) continue;
          const verified = !!(await crypto.getDeviceVerificationStatus(user, id))?.isVerified();
          list.push({ user, id, key, verified });
        }
      }
      setDevices(list);
      setStatus(list.length ? "Verification status is local to this account and device." : "No other devices found.");
    } catch {
      setStatus("Could not load devices.");
    }
  }, [client, crypto, people]);

  const watchVerifier = useCallback((verificationRequest: VerificationRequest, verifier: Verifier) => {
    if (verifierRef.current === verifier) return;
    verifierRef.current = verifier;
    verifier.on(VerifierEvent.ShowSas, (callbacks) => setSas(callbacks));
    verifier.on(VerifierEvent.Cancel, () => {
      setSas(undefined);
      setStatus("Verification failed or was cancelled. Device trust was not granted.");
    });
    void verifier.verify().then(async () => {
      setSas(undefined);
      const otherDeviceId = verificationRequest.otherDeviceId;
      const verified = otherDeviceId
        ? (await crypto?.getDeviceVerificationStatus(verificationRequest.otherUserId, otherDeviceId))?.isVerified()
        : false;
      await load();
      setStatus(verified ? "SAS verification completed; the device is verified on this account." : "Verification completed, but SDK does not report this device as verified.");
    }).catch(() => {
      setSas(undefined);
      setStatus("Verification failed or was cancelled. Device trust was not granted.");
    });
  }, [crypto, load]);

  const watchRequest = useCallback((next: VerificationRequest) => {
    setRequest(next);
    setPhase(next.phase);
    setSas(undefined);
    verifierRef.current = undefined;
    const onChange = () => {
      setPhase(next.phase);
      const verifier = next.verifier;
      if (verifier && verifierRef.current !== verifier) watchVerifier(next, verifier);
      if (next.phase === VerificationPhase.Cancelled) {
        setSas(undefined);
        setStatus(next.cancellationCode === "m.timeout"
          ? "Verification timed out. Device trust was not granted."
          : "Verification was cancelled or rejected. Device trust was not granted.");
      }
      if (next.phase === VerificationPhase.Done) {
        setSas(undefined);
      }
    };
    next.on(VerificationRequestEvent.Change, onChange);
    onChange();
  }, [watchVerifier]);

  async function begin(userId: string, deviceId: string) {
    if (!crypto) return setStatus("Matrix verification is unavailable.");
    try {
      setStatus(`Sending a verification request to ${userId} · ${deviceId}…`);
      watchRequest(await crypto.requestDeviceVerification(userId, deviceId));
    } catch {
      setStatus("Could not start verification. Check that the target device is online and try again.");
    }
  }

  async function accept() {
    if (!request) return;
    try {
      await request.accept();
      setPhase(request.phase);
      setStatus("Request accepted. Start SAS with the other person when both screens are ready.");
    } catch {
      setStatus("Could not accept the verification request.");
    }
  }

  async function startSas() {
    if (!request || request.phase !== VerificationPhase.Ready) return;
    try {
      const verifier = await request.startVerification("m.sas.v1");
      watchVerifier(request, verifier);
    } catch {
      setStatus("Could not start SAS verification.");
    }
  }

  async function cancel() {
    try {
      if (verifierRef.current) verifierRef.current.cancel(new Error("User cancelled verification"));
      else await request?.cancel({ reason: "User cancelled verification" });
    } catch {
      setStatus("Could not send cancellation. Trust remains unchanged unless Matrix reports completion.");
    }
    setSas(undefined);
  }

  async function confirmSas() {
    if (!sas) return;
    try {
      await sas.confirm();
    } catch {
      setSas(undefined);
      setStatus("SAS confirmation failed. Device trust was not granted.");
    }
  }

  useEffect(() => {
    if (!crypto) return;
    const onIncoming = (incoming: VerificationRequest) => {
      if (people.includes(incoming.otherUserId)) watchRequest(incoming);
    };
    client.on(CryptoEvent.VerificationRequestReceived, onIncoming);
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      void load();
      for (const userId of people) {
        for (const pending of crypto.getVerificationRequestsToDeviceInProgress(userId)) watchRequest(pending);
      }
    });
    return () => {
      mounted = false;
      client.off(CryptoEvent.VerificationRequestReceived, onIncoming);
    };
  }, [client, crypto, load, people, watchRequest]);

  return (
    <div className="verify-panel">
      <p>Compare the values on both devices in person or through a separate trusted channel. Never send verification values in the conversation you are verifying.</p>
      <button className="option" onClick={() => void load()}>Refresh device list</button>
      <p role="status" aria-live="polite">{status}</p>

      <section aria-labelledby="verified-devices-heading">
        <h3 id="verified-devices-heading">Verified devices</h3>
        {devices.filter((device) => device.verified).length ? devices.filter((device) => device.verified).map((device) => (
          <div className="verify-device" key={device.user + device.id}>
            <p>{device.user}</p>
            <p>Device {device.id}</p>
            <strong>Verified on this account</strong>
          </div>
        )) : <p>No verified devices found.</p>}
      </section>

      <section aria-labelledby="unverified-devices-heading">
        <h3 id="unverified-devices-heading">Unverified devices</h3>
        {devices.filter((device) => !device.verified).length ? devices.filter((device) => !device.verified).map((device) => (
          <div className="verify-device" key={device.user + device.id}>
            <p>{device.user}</p>
            <p>Device {device.id}</p>
            <strong>Not verified on this account</strong>
            <button className="primary" onClick={() => void begin(device.user, device.id)}>Start verification</button>
          </div>
        )) : <p>No unverified devices found.</p>}
      </section>

      <section aria-labelledby="incoming-verification-heading">
        <h3 id="incoming-verification-heading">Incoming requests</h3>
        {request && !request.initiatedByMe && phase === VerificationPhase.Requested ? (
          <div className="verify-device">
            <p>{request.otherUserId} · device {request.otherDeviceId ?? "unknown"}</p>
            <button className="primary" onClick={() => void accept()}>Accept request</button>
            <button className="option" onClick={() => void cancel()}>Reject request</button>
          </div>
        ) : <p>No incoming requests.</p>}
      </section>

      <section aria-labelledby="active-verification-heading">
        <h3 id="active-verification-heading">Active verification</h3>
        {request && phase !== VerificationPhase.Done && phase !== VerificationPhase.Cancelled ? (
          <div className="verify-active" aria-live="polite">
            <strong>{request.otherUserId} · device {request.otherDeviceId ?? "unknown"}</strong>
            {phase === VerificationPhase.Requested && request.initiatedByMe && <p>Request sent. Waiting for the other person to accept.</p>}
            {phase === VerificationPhase.Ready && (
              <>
                <p>Both people have accepted. Either person can start the SAS comparison.</p>
                <button className="primary" onClick={() => void startSas()}>Start SAS comparison</button>
              </>
            )}
            {phase === VerificationPhase.Started && !sas && <p>Waiting for the SAS comparison to appear…</p>}
            {sas && (
              <>
                <p className="verify-instructions">Compare the emojis shown on both devices. They must match exactly and appear in the same order. Only confirm if they match. Compare in person or through a separate trusted communication channel.</p>
                <p className="sas-values" aria-label="SAS comparison values">
                  {sas.sas.emoji?.map(([emoji]) => emoji).join("　") ?? sas.sas.decimal?.join(" · ") ?? "No comparable SAS was provided. Cancel verification."}
                </p>
                {(sas.sas.emoji || sas.sas.decimal) && <button className="primary" onClick={() => void confirmSas()}>The values match</button>}
                <button className="option" onClick={() => sas.mismatch()}>The values do not match</button>
              </>
            )}
            <button className="option" onClick={() => void cancel()}>Cancel verification</button>
          </div>
        ) : <p>No active verification.</p>}
      </section>

      <p>Verification is local to this account and device. It does not establish cross-signing recovery or restore message history. QR verification is not available in this COVE interface.</p>
    </div>
  );
}
