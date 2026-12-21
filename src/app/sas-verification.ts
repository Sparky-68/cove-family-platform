import {
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
  type ShowSasCallbacks,
  type VerificationRequest,
  type Verifier,
} from "matrix-js-sdk/lib/crypto-api/verification.js";

export const SAS_VERIFICATION_METHOD = "m.sas.v1";

/**
 * Spec-aligned expiry: Matrix clients should treat a verification that has
 * not completed within 10 minutes as timed out. The Rust SDK times out its
 * own flows eventually; this deadline guarantees the COVE UI always receives
 * a terminal callback instead of waiting forever.
 */
export const SAS_VERIFICATION_TIMEOUT_MS = 10 * 60 * 1000;

export type SasVerificationOptions = {
  /** Fail and cancel the SDK flow after this long. Defaults to 10 minutes. */
  timeoutMs?: number;
};

export type SasVerificationHandlers = {
  /** Called when the SDK has SAS data for the user to compare. */
  onSas: (callbacks: ShowSasCallbacks) => void;
  /** Called only after the verification request reaches the Done phase. */
  onDone: () => void;
  /** Called for cancellation, mismatch, timeout, or another SDK failure. */
  onError: (error: unknown) => void;
};

function cancelled(request: VerificationRequest): Error {
  const code = request.cancellationCode;
  return new Error(`Verification cancelled${code ? ` (${code})` : ""}.`);
}

function waitForReady(request: VerificationRequest): Promise<void> {
  if (request.phase === VerificationPhase.Ready || request.phase === VerificationPhase.Started)
    return Promise.resolve();
  if (request.phase === VerificationPhase.Done || request.phase === VerificationPhase.Cancelled)
    return Promise.reject(cancelled(request));
  if (request.phase !== VerificationPhase.Requested)
    return Promise.reject(new Error("The verification request is not ready."));

  return new Promise((resolve, reject) => {
    const cleanup = () => request.off(VerificationRequestEvent.Change, onChange);
    const onChange = () => {
      if (request.phase === VerificationPhase.Ready || request.phase === VerificationPhase.Started) {
        cleanup();
        resolve();
      } else if (
        request.phase === VerificationPhase.Done ||
        request.phase === VerificationPhase.Cancelled
      ) {
        cleanup();
        reject(cancelled(request));
      }
    };
    request.on(VerificationRequestEvent.Change, onChange);
    onChange();
  });
}

function waitForDone(request: VerificationRequest): Promise<void> {
  if (request.phase === VerificationPhase.Done) return Promise.resolve();
  if (request.phase === VerificationPhase.Cancelled) return Promise.reject(cancelled(request));

  return new Promise((resolve, reject) => {
    const cleanup = () => request.off(VerificationRequestEvent.Change, onChange);
    const onChange = () => {
      if (request.phase === VerificationPhase.Done) {
        cleanup();
        resolve();
      } else if (request.phase === VerificationPhase.Cancelled) {
        cleanup();
        reject(cancelled(request));
      }
    };
    request.on(VerificationRequestEvent.Change, onChange);
    onChange();
  });
}

/**
 * Run an interactive SAS verification for an existing request.
 *
 * Calling this function for an incoming request explicitly accepts it. The
 * caller must therefore only invoke it after the user chooses to verify. The
 * function never confirms the SAS itself: the application must call
 * `ShowSasCallbacks.confirm()` after the user compares both sides.
 */
export async function performSasVerification(
  request: VerificationRequest,
  handlers: SasVerificationHandlers,
  options: SasVerificationOptions = {},
): Promise<void> {
  let verifier: Verifier | undefined;
  let verification: Promise<void> | undefined;
  let finished = false;
  let failed = false;
  let sasShown = false;
  let confirmationRequested = false;
  let sasCallbacks: ShowSasCallbacks | undefined;

  const fail = (error: unknown) => {
    if (finished) return;
    finished = true;
    handlers.onError(error);
  };
  const complete = () => {
    if (finished || request.phase !== VerificationPhase.Done) return;
    if (!sasShown || !confirmationRequested || failed) {
      fail(new Error("Verification ended without a confirmed SAS."));
      return;
    }
    finished = true;
    handlers.onDone();
  };
  const showSas = (callbacks: ShowSasCallbacks) => {
    if (finished || sasCallbacks === callbacks) return;
    sasCallbacks = callbacks;
    sasShown = true;
    // Track the user's actions without taking over the SDK callback. In
    // particular, merely receiving ShowSas is not permission to verify.
    handlers.onSas({
      sas: callbacks.sas,
      confirm: async () => {
        if (failed) throw new Error("Verification has already been cancelled.");
        // Set this before awaiting: the SDK can emit Done while queuing MAC.
        confirmationRequested = true;
        try {
          await callbacks.confirm();
        } catch (error) {
          failed = true;
          throw error;
        }
      },
      mismatch: () => {
        failed = true;
        callbacks.mismatch();
      },
      cancel: () => {
        failed = true;
        callbacks.cancel();
      },
    });
  };
  const attachVerifier = (candidate: Verifier) => {
    if (verifier === candidate) return;
    verifier = candidate;
    // Subscribe before verify(): accepting the SAS can synchronously produce
    // the ShowSas event in the Rust crypto implementation.
    candidate.on(VerifierEvent.ShowSas, showSas);
    candidate.on(VerifierEvent.Cancel, fail);
    // startVerification() can also produce the event before it returns.
    const callbacks = candidate.getShowSasCallbacks();
    if (callbacks) showSas(callbacks);
  };
  const startVerifier = (candidate: Verifier): Promise<void> => {
    attachVerifier(candidate);
    if (!verification) {
      verification = candidate.verify();
      // The awaiting path below also handles this rejection. This handler
      // prevents an unhandled rejection if cancellation wins the race.
      void verification.catch(fail);
    }
    return verification;
  };
  const onRequestChange = () => {
    if (request.phase === VerificationPhase.Done) complete();
    else if (request.phase === VerificationPhase.Cancelled) fail(cancelled(request));
  };

  const run = async () => {
    if (request.phase === VerificationPhase.Done) {
      complete();
      return;
    }
    if (request.phase === VerificationPhase.Cancelled) throw cancelled(request);

    // An incoming request must be accepted before its phase can become Ready.
    if (request.phase === VerificationPhase.Requested && !request.initiatedByMe)
      await request.accept();
    if (request.phase === VerificationPhase.Requested) await waitForReady(request);

    // The phase is mutable and changes in SDK event callbacks while we await.
    // Widen the getter result so TypeScript does not assume it is still the
    // phase from before those awaits.
    const phase = request.phase as VerificationPhase;
    if (phase === VerificationPhase.Done) {
      complete();
      return;
    }
    if (phase === VerificationPhase.Cancelled) throw cancelled(request);

    if (phase === VerificationPhase.Ready) {
      const candidate = await request.startVerification(SAS_VERIFICATION_METHOD);
      await startVerifier(candidate);
    } else if (phase === VerificationPhase.Started) {
      const candidate = request.verifier;
      const sasAlreadyStarted =
        candidate &&
        (request.chosenMethod === SAS_VERIFICATION_METHOD ||
          candidate.getShowSasCallbacks() !== null);
      if (candidate && sasAlreadyStarted) await startVerifier(candidate);
      else {
        // An incoming request may already have chosen QR. This function is an
        // explicit request to use SAS instead, so transition to m.sas.v1.
        const sas = await request.startVerification(SAS_VERIFICATION_METHOD);
        await startVerifier(sas);
      }
    } else {
      throw new Error("The verification request is not in a SAS-ready phase.");
    }

    // Do not rely solely on the promise resolving: wait for the request's
    // terminal event as well, then report Done exactly once.
    await waitForDone(request);
    complete();
  };

  // A hung flow (unanswered accept, stalled key exchange, user walked away)
  // must still produce exactly one terminal handler call.
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      reject(new Error("Verification timed out."));
    }, options.timeoutMs ?? SAS_VERIFICATION_TIMEOUT_MS);
  });

  request.on(VerificationRequestEvent.Change, onRequestChange);
  try {
    const runPromise = run();
    // When the timeout wins the race, run() can reject later from the
    // cancellation below; keep that rejection handled.
    void runPromise.catch(() => undefined);
    await Promise.race([runPromise, timeout]);
  } catch (error) {
    fail(error);
    if (timedOut) {
      // Best effort: tell the other side and release the SDK's pending waits.
      try {
        request.cancel({
          reason: "Verification timed out.",
          code: "m.timeout",
        });
      } catch {
        // The flow may already have completed or been cancelled.
      }
    }
  } finally {
    clearTimeout(timeoutHandle);
    request.off(VerificationRequestEvent.Change, onRequestChange);
    if (verifier) {
      verifier.off(VerifierEvent.ShowSas, showSas);
      verifier.off(VerifierEvent.Cancel, fail);
    }
  }
}
