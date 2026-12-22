"use client";

import { useEffect, useState } from "react";
import type { MatrixClient } from "matrix-js-sdk";
import type { VerificationRequest } from "matrix-js-sdk/lib/crypto-api/verification.js";
import { personConfirmed } from "./person-status";
import { startErrorMessage } from "./verification-error";
import { SasVerificationPanel } from "./sas-verification-panel";

/**
 * The emoji check with the other person in a private chat. It confirms the
 * person, not one device: they can answer on any phone or computer where they
 * are signed in, and it then covers all the devices they have signed.
 */
export function EmojiCheck({
  client,
  person,
  name,
  roomId,
}: {
  client: MatrixClient;
  person: string;
  name: string;
  roomId: string;
}) {
  const [checked, setChecked] = useState<boolean>();
  const [status, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<VerificationRequest>();
  const crypto = client.getCrypto()!;

  useEffect(() => {
    let alive = true;
    void crypto.getUserVerificationStatus(person).then(
      (s) => {
        if (alive) setChecked(s.isCrossSigningVerified());
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [crypto, person]);

  async function start() {
    setBusy(true);
    show("");
    try {
      // Fetches their identity if this device hasn't needed it before.
      await crypto.userHasCrossSigningKeys(person, true);
      setRequest(
        crypto.findVerificationRequestDMInProgress(roomId, person) ??
          (await crypto.requestVerificationDM(person, roomId)),
      );
    } catch (error) {
      show(startErrorMessage(error, person));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setRequest(undefined);
    setBusy(true);
    show("Saving…");
    const ok = await personConfirmed(client, person);
    setBusy(false);
    setChecked(ok);
    if (!ok) show(`The check finished, but ${name} could not be confirmed. Please try again.`);
  }

  if (request)
    return (
      <SasVerificationPanel
        request={request}
        // The lookup above can find a request they started. Opening this panel
        // must not accept it for them.
        autoStart={request.initiatedByMe}
        onDone={() => void finish()}
        onClose={() => setRequest(undefined)}
      />
    );
  if (checked) return <p>You&apos;ve done the emoji check with {name}.</p>;
  return (
    <>
      <p>
        Optional: make sure it&apos;s really {name}. Sit together or call each other, with COVE open
        on both phones.
      </p>
      <button className="primary" disabled={busy} onClick={() => void start()}>
        Compare emojis with {name}
      </button>
      <p role="status">{status}</p>
    </>
  );
}
