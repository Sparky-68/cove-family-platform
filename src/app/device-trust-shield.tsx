"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { MatrixClient } from "matrix-js-sdk";
import {
  CryptoEvent,
  VerificationPhase,
  VerificationRequestEvent,
  type VerificationRequest,
} from "matrix-js-sdk/lib/crypto-api";
import { getDeviceTrustState, type DeviceTrustState, type VerificationActivity } from "./device-trust";

const stateCopy: Record<DeviceTrustState, { label: string; tooltip: string }> = {
  red: {
    label: "Verification required",
    tooltip: "Verification required — one or more devices are not verified.",
  },
  amber: {
    label: "Action required",
    tooltip: "Verification in progress — action required.",
  },
  green: {
    label: "Verified",
    tooltip: "All known devices are verified.",
  },
  grey: {
    label: "Status unknown",
    tooltip: "Device verification status is incomplete or unavailable.",
  },
};

export function DeviceTrustShield({
  client,
  people,
  onClick,
}: {
  client: MatrixClient;
  people: string[];
  onClick: () => void;
}) {
  const [trustState, setTrustState] = useState<DeviceTrustState>("grey");
  const [incomingCount, setIncomingCount] = useState(0);
  const requestListeners = useRef(new Map<VerificationRequest, () => void>());
  const refreshGeneration = useRef(0);
  const refreshRef = useRef<() => void>(() => undefined);
  const crypto = client.getCrypto();

  const refresh = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    setTrustState("grey");
    if (!crypto || people.length === 0) {
      setTrustState("grey");
      setIncomingCount(0);
      return;
    }

    try {
      const users = await crypto.getUserDeviceInfo(people, true);
      const verifiedStates: Array<boolean | null> = [];
      for (const userId of people) {
        for (const [deviceId, device] of users.get(userId) ?? []) {
          if (!device.getFingerprint()) continue;
          const status = await crypto.getDeviceVerificationStatus(userId, deviceId);
          verifiedStates.push(status?.isVerified() ?? null);
        }
      }

      const requests = people.flatMap((userId) => crypto.getVerificationRequestsToDeviceInProgress(userId));
      for (const request of requests) {
        if (!requestListeners.current.has(request)) {
          const onChange = () => refreshRef.current();
          request.on(VerificationRequestEvent.Change, onChange);
          requestListeners.current.set(request, onChange);
        }
      }
      const uniqueRequests = [...new Set(requests)];
      if (generation !== refreshGeneration.current) return;
      setIncomingCount(uniqueRequests.filter((request) =>
        !request.initiatedByMe && request.phase === VerificationPhase.Requested,
      ).length);
      const activity: VerificationActivity[] = uniqueRequests.map((request) => ({
        incomingPending: !request.initiatedByMe && request.phase === VerificationPhase.Requested,
        active: request.phase === VerificationPhase.Ready || request.phase === VerificationPhase.Started,
      }));
      setTrustState(getDeviceTrustState(verifiedStates, activity, true));
    } catch {
      if (generation !== refreshGeneration.current) return;
      setTrustState("grey");
      setIncomingCount(0);
    }
  }, [crypto, people]);
  useEffect(() => {
    if (!crypto) return;
    refreshRef.current = () => void refresh();
    const generation = refreshGeneration;
    const listeners = requestListeners.current;
    const relevantPeople = new Set(people);
    const onVerificationRequest = (request: VerificationRequest) => {
      if (relevantPeople.has(request.otherUserId)) void refresh();
    };
    const onDevicesUpdated = (userIds: string[]) => {
      if (userIds.some((userId) => relevantPeople.has(userId))) void refresh();
    };
    const onTrustChanged = (userId: string) => {
      if (relevantPeople.has(userId)) void refresh();
    };
    client.on(CryptoEvent.VerificationRequestReceived, onVerificationRequest);
    client.on(CryptoEvent.DevicesUpdated, onDevicesUpdated);
    client.on(CryptoEvent.UserTrustStatusChanged, onTrustChanged);
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void refresh();
    });
    return () => {
      mounted = false;
      generation.current++;
      client.off(CryptoEvent.VerificationRequestReceived, onVerificationRequest);
      client.off(CryptoEvent.DevicesUpdated, onDevicesUpdated);
      client.off(CryptoEvent.UserTrustStatusChanged, onTrustChanged);
      for (const [request, listener] of listeners) {
        request.off(VerificationRequestEvent.Change, listener);
      }
      listeners.clear();
    };
  }, [client, crypto, people, refresh]);

  const copy = stateCopy[trustState];
  const label = `${copy.label}${incomingCount ? `; ${incomingCount} incoming verification request${incomingCount === 1 ? "" : "s"}` : ""}`;
  return (
    <button
      className={`verify-devices-control trust-${trustState}`}
      onClick={onClick}
      aria-label={`Verify devices. ${label}. ${copy.tooltip}`}
      title={copy.tooltip}
    >
      <ShieldCheck aria-hidden="true" />
      <span className="verify-control-label">Verify devices</span>
      <span className="verification-state-label">
        {trustState === "red" ? "Required" : trustState === "amber" ? "Action" : trustState === "green" ? "Verified" : "Unknown"}
      </span>
      {incomingCount > 0 && (
        <span className="verification-badge" aria-label={`${incomingCount} incoming verification requests`}>
          {incomingCount}
        </span>
      )}
    </button>
  );
}
