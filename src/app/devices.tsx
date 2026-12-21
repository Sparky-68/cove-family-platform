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
import {
  canVerifyOwnDevice,
  DeviceListRequestGate,
  getOwnDeviceIdentities,
  includesOwnDeviceListUpdate,
  isOwnAccountVerificationRequest,
} from "./device-list-scope";

type Identity = { user: string; id: string; key: string; verified: boolean };
type CrossAccountRequestNotice = { request: VerificationRequest; dismissed: boolean };

export function Devices({ client }: { client: MatrixClient }) {
  const [devices, setDevices] = useState<Identity[]>([]);
  const [status, setStatus] = useState("");
  const [request, setRequest] = useState<VerificationRequest>();
  const [crossAccountRequests, setCrossAccountRequests] = useState<CrossAccountRequestNotice[]>([]);
  const [phase, setPhase] = useState<VerificationPhase>();
  const [sas, setSas] = useState<ShowSasCallbacks>();
  const verifierRef = useRef<Verifier | undefined>(undefined);
  const requestListeners = useRef(new Map<VerificationRequest, () => void>());
  const crossAccountListeners = useRef(new Map<VerificationRequest, () => void>());
  const loadGeneration = useRef(new DeviceListRequestGate());
  const crypto = client.getCrypto();
  const currentUserId = client.getUserId();

  const load = useCallback(async () => {
    const generation = loadGeneration.current.begin();
    setDevices([]);
    if (!crypto || !currentUserId) {
      setStatus("Matrix verification is unavailable.");
      return;
    }
    try {
      setStatus("Reading device keys…");
      const users = await crypto.getUserDeviceInfo([currentUserId], true);
      if (!loadGeneration.current.isCurrent(generation)) return;
      const list: Identity[] = [];
      const ownDevices = getOwnDeviceIdentities(users, currentUserId, client.getDeviceId());
      for (const device of ownDevices) {
        const verified = !!(await crypto.getDeviceVerificationStatus(device.user, device.id))?.isVerified();
        if (!loadGeneration.current.isCurrent(generation)) return;
        list.push({ ...device, verified });
      }
      if (!loadGeneration.current.isCurrent(generation)) return;
      setDevices(list);
      setStatus(list.length ? "Verification status is local to this account and device." : "No other devices found.");
    } catch {
      if (loadGeneration.current.isCurrent(generation)) {
        setDevices([]);
        setStatus("Could not load devices.");
      }
    }
  }, [client, crypto, currentUserId]);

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
    if (!currentUserId || !isOwnAccountVerificationRequest(currentUserId, next.otherUserId)) return;
    const previousListener = requestListeners.current.get(next);
    if (previousListener) next.off(VerificationRequestEvent.Change, previousListener);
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
    requestListeners.current.set(next, onChange);
    onChange();
  }, [currentUserId, watchVerifier]);

  const watchCrossAccountRequest = useCallback((next: VerificationRequest) => {
    if (!currentUserId || isOwnAccountVerificationRequest(currentUserId, next.otherUserId)) return;
    if (crossAccountListeners.current.has(next)) return;
    const onChange = () => {
      if (next.phase === VerificationPhase.Done || next.phase === VerificationPhase.Cancelled) {
        setCrossAccountRequests((current) => current.filter((item) => item.request !== next));
        next.off(VerificationRequestEvent.Change, onChange);
        crossAccountListeners.current.delete(next);
        return;
      }
      setCrossAccountRequests((current) => current.some((item) => item.request === next)
        ? current
        : [...current, { request: next, dismissed: false }]);
    };
    crossAccountListeners.current.set(next, onChange);
    next.on(VerificationRequestEvent.Change, onChange);
    onChange();
  }, [currentUserId]);

  function dismissCrossAccountNotice(target: VerificationRequest) {
    setCrossAccountRequests((current) => current.map((item) =>
      item.request === target ? { ...item, dismissed: true } : item,
    ));
  }

  async function begin(userId: string, deviceId: string) {
    if (!crypto) return setStatus("Matrix verification is unavailable.");
    if (!currentUserId || !canVerifyOwnDevice(currentUserId, userId, deviceId, devices)) {
      setStatus("Only devices belonging to the signed-in account can be verified here.");
      return;
    }
    try {
      setStatus(`Sending a verification request to ${userId} · ${deviceId}…`);
      watchRequest(await crypto.requestDeviceVerification(userId, deviceId));
    } catch {
      setStatus("Could not start verification. Check that the target device is online and try again.");
    }
  }

  async function accept() {
    if (!request || !currentUserId || !isOwnAccountVerificationRequest(currentUserId, request.otherUserId)) return;
    try {
      await request.accept();
      setPhase(request.phase);
      setStatus("Request accepted. Start SAS with the other person when both screens are ready.");
    } catch {
      setStatus("Could not accept the verification request.");
    }
  }

  async function startSas() {
    if (
      !request ||
      !currentUserId ||
      !isOwnAccountVerificationRequest(currentUserId, request.otherUserId) ||
      request.phase !== VerificationPhase.Ready
    ) return;
    try {
      const verifier = await request.startVerification("m.sas.v1");
      watchVerifier(request, verifier);
    } catch {
      setStatus("Could not start SAS verification.");
    }
  }

  async function cancel() {
    if (!request || !currentUserId || !isOwnAccountVerificationRequest(currentUserId, request.otherUserId)) return;
    try {
      if (verifierRef.current) verifierRef.current.cancel(new Error("User cancelled verification"));
      else await request?.cancel({ reason: "User cancelled verification" });
    } catch {
      setStatus("Could not send cancellation. Trust remains unchanged unless Matrix reports completion.");
    }
    setSas(undefined);
  }

  async function confirmSas() {
    if (!sas || !request || !currentUserId || !isOwnAccountVerificationRequest(currentUserId, request.otherUserId)) return;
    try {
      await sas.confirm();
    } catch {
      setSas(undefined);
      setStatus("SAS confirmation failed. Device trust was not granted.");
    }
  }

  useEffect(() => {
    const generationGate = loadGeneration.current;
    const listeners = requestListeners.current;
    const crossListeners = crossAccountListeners.current;
    if (!crypto || !currentUserId) return;
    const onIncoming = (incoming: VerificationRequest) => {
      if (isOwnAccountVerificationRequest(currentUserId, incoming.otherUserId)) {
        watchRequest(incoming);
      } else {
        watchCrossAccountRequest(incoming);
      }
    };
    const onDevicesUpdated = (userIds: string[]) => {
      if (includesOwnDeviceListUpdate(userIds, currentUserId)) void load();
    };
    client.on(CryptoEvent.VerificationRequestReceived, onIncoming);
    client.on(CryptoEvent.DevicesUpdated, onDevicesUpdated);
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      void load();
      for (const pending of crypto.getVerificationRequestsToDeviceInProgress(currentUserId)) {
        if (isOwnAccountVerificationRequest(currentUserId, pending.otherUserId)) {
          watchRequest(pending);
        } else {
          watchCrossAccountRequest(pending);
        }
      }
    });
    return () => {
      mounted = false;
      generationGate.invalidate();
      client.off(CryptoEvent.VerificationRequestReceived, onIncoming);
      client.off(CryptoEvent.DevicesUpdated, onDevicesUpdated);
      for (const [pending, listener] of listeners) {
        pending.off(VerificationRequestEvent.Change, listener);
      }
      listeners.clear();
      for (const [pending, listener] of crossListeners) {
        pending.off(VerificationRequestEvent.Change, listener);
      }
      crossListeners.clear();
    };
  }, [client, crypto, currentUserId, load, watchCrossAccountRequest, watchRequest]);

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
        {crossAccountRequests.map(({ request: crossRequest, dismissed }) => (
          <div className="verify-device" role="status" key={`${crossRequest.otherUserId}:${crossRequest.otherDeviceId ?? "unknown"}`}>
            <p>
              {crossRequest.initiatedByMe
                ? `Cross-account verification request to ${crossRequest.otherUserId}.`
                : `Incoming cross-account verification request from ${crossRequest.otherUserId}.`}
            </p>
            <p>Cross-account verification is not currently supported through this panel. No verification was accepted.</p>
            {dismissed ? (
              <p>The notice is dismissed; the request remains pending. The shield remains action required.</p>
            ) : (
              <button className="option" onClick={() => dismissCrossAccountNotice(crossRequest)}>
                Dismiss notice
              </button>
            )}
          </div>
        ))}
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
