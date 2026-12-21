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
    <>
      <button className="option" onClick={() => void load()}>Check member devices</button>
      <p>{status}</p>
      {request && phase !== VerificationPhase.Done && phase !== VerificationPhase.Cancelled && (
        <section aria-label="Device verification">
          <p>{request.otherUserId} · {request.otherDeviceId ?? "device identity unavailable"}</p>
          {phase === VerificationPhase.Requested && !request.initiatedByMe && (
            <>
              <button className="primary" onClick={() => void accept()}>Accept verification request</button>
              <button className="option" onClick={() => void cancel()}>Reject verification request</button>
            </>
          )}
          {phase === VerificationPhase.Ready && (
            <button className="primary" onClick={() => void startSas()}>Compare SAS emojis</button>
          )}
          {sas && (
            <div>
              <p>Compare every displayed value, in order, on both devices. Confirm only if they all match.</p>
              <p aria-label="SAS emojis">
                {sas.sas.emoji?.map(([emoji, name]) => `${emoji} ${name}`).join(" · ") ??
                  sas.sas.decimal?.join(" · ") ?? "No comparable SAS was provided. Cancel verification."}
              </p>
              {(sas.sas.emoji || sas.sas.decimal) && (
                <button className="primary" onClick={() => void confirmSas()}>They match</button>
              )}
              <button className="option" onClick={() => sas.mismatch()}>They do not match</button>
            </div>
          )}
          <button className="option" onClick={() => void cancel()}>Cancel verification</button>
        </section>
      )}
      {devices.map((device) => (
        <div key={device.user + device.id}>
          <p>{device.user} · {device.id}</p>
          <p>Ed25519 fingerprint: {device.key}</p>
          <p>{device.verified ? "Verified on this account" : "Not verified on this account"}</p>
          <button className="primary" onClick={() => void begin(device.user, device.id)}>
            Start verification
          </button>
        </div>
      ))}
      <p>Verification confirms device identity; it does not establish cross-signing recovery or restore message history.</p>
      <p>QR display and scanning are not available in this COVE UI. Use SAS verification.</p>
    </>
  );
}
