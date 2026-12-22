"use client";

import { useEffect, useRef, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import { CryptoEvent } from "matrix-js-sdk/lib/crypto-api/CryptoEvent.js";
import {
  VerificationPhase,
  type VerificationRequest,
} from "matrix-js-sdk/lib/crypto-api/verification.js";
import { answeredRequests, rememberAnswered } from "./answered-requests";
import { personConfirmed } from "./person-status";
import { SasVerificationPanel } from "./sas-verification-panel";
import type { VerificationRequestQueue } from "./verification-request-queue";

type IncomingRequest = { request: VerificationRequest; key: number };

export function VerificationRequests({
  client,
  queue,
}: {
  client: MatrixClient;
  queue?: VerificationRequestQueue<VerificationRequest>;
}) {
  const [requests, setRequests] = useState<IncomingRequest[]>([]);
  const [completion, setCompletion] = useState<{
    key: number;
    message: string;
  } | null>(null);
  const nextKey = useRef(0);
  const current = requests[0];
  const completed = current && completion?.key === current.key
    ? completion.message
    : "";

  useEffect(() => {
    const received = (request: VerificationRequest) => {
      if (
        request.phase === VerificationPhase.Done ||
        request.phase === VerificationPhase.Cancelled ||
        (request.transactionId && answeredRequests().includes(request.transactionId))
      )
        return;
      const incoming = { request, key: ++nextKey.current };
      setRequests((existing) =>
        existing.some((item) => item.request === request)
          ? existing
          : [...existing, incoming],
      );
    };
    // Requests emitted between startClient() and this mount were buffered by
    // login(); show them now. Deduplication by request identity covers the
    // overlap with the live subscription below.
    for (const request of queue?.drain() ?? []) received(request);
    client.on(CryptoEvent.VerificationRequestReceived, received);
    return () => {
      client.off(CryptoEvent.VerificationRequestReceived, received);
    };
  }, [client, queue]);

  function close(incoming: IncomingRequest) {
    const { request } = incoming;
    rememberAnswered(request.transactionId);
    if (
      request.phase !== VerificationPhase.Done &&
      request.phase !== VerificationPhase.Cancelled
    )
      void request.cancel().catch(() => undefined);
    setCompletion((existing) =>
      existing?.key === incoming.key ? null : existing,
    );
    setRequests((existing) => existing.filter((item) => item !== incoming));
  }

  async function complete(incoming: IncomingRequest) {
    const { request } = incoming;
    rememberAnswered(request.transactionId);
    let message =
      "SAS finished, but the trust status could not be confirmed. Recheck the device before relying on it.";
    try {
      const crypto = client.getCrypto();
      if (!crypto) throw new Error("Crypto is unavailable");
      if (request.isSelfVerification) {
        if (request.otherDeviceId) {
          const status = await crypto.getDeviceVerificationStatus(
            request.otherUserId,
            request.otherDeviceId,
          );
          if (status?.isVerified())
            message = `Device ${request.otherDeviceId} was verified with SAS.`;
          else
            message =
              "SAS finished, but Matrix did not mark the device verified. Check the cross-signing setup.";
        }
      } else {
        message = (await personConfirmed(client, request.otherUserId))
          ? `You've confirmed it's really ${request.otherUserId.replace(/^@/, "").split(":")[0]}.`
          : "The check finished, but they could not be confirmed. Please try again.";
      }
    } catch {
      // Keep the cautious message if status cannot be read.
    }
    setCompletion({ key: incoming.key, message });
  }

  if (!current) return null;

  return (
    <div className="overlay verification-overlay" onClick={() => close(current)}>
      <div
        role="dialog"
        aria-label="Emoji check"
        onClick={(event) => event.stopPropagation()}
      >
        {completed ? (
          <>
            <h2>All done</h2>
            <p>{completed}</p>
            <button type="button" className="primary" onClick={() => close(current)}>
              Close
            </button>
          </>
        ) : (
          <SasVerificationPanel
            key={current.key}
            request={current.request}
            autoStart={false}
            onDone={() => void complete(current)}
            onClose={() => close(current)}
          />
        )}
      </div>
    </div>
  );
}
