import test from "node:test";
import assert from "node:assert/strict";
import {
  VerificationPhase,
  VerificationRequestEvent,
  VerifierEvent,
} from "matrix-js-sdk/lib/crypto-api/verification.js";
import {
  performSasVerification,
  SAS_VERIFICATION_METHOD,
} from "../src/app/sas-verification.ts";

class Emitter {
  constructor() {
    this.listeners = new Map();
  }
  on(event, listener) {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(listener);
    this.listeners.set(event, listeners);
    return this;
  }
  off(event, listener) {
    this.listeners.get(event)?.delete(listener);
    return this;
  }
  emit(event, ...args) {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}

class MockVerifier extends Emitter {
  constructor() {
    super();
    this.callbacks = null;
    this.verifyCalls = 0;
    let resolve;
    let reject;
    this.completion = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.resolve = resolve;
    this.reject = reject;
  }
  getShowSasCallbacks() {
    return this.callbacks;
  }
  verify() {
    this.verifyCalls += 1;
    return this.completion;
  }
}

class MockRequest extends Emitter {
  constructor({ initiatedByMe = true, phase = VerificationPhase.Requested } = {}) {
    super();
    this.initiatedByMe = initiatedByMe;
    this.phase = phase;
    this.cancellationCode = null;
    this.chosenMethod = null;
    this.verifier = undefined;
    this.acceptCalls = 0;
    this.startCalls = [];
    this.cancelCalls = 0;
  }
  async accept() {
    this.acceptCalls += 1;
  }
  async startVerification(method) {
    this.startCalls.push(method);
    this.verifier = new MockVerifier();
    this.chosenMethod = method;
    this.phase = VerificationPhase.Started;
    this.emit(VerificationRequestEvent.Change);
    return this.verifier;
  }
  async cancel(params) {
    this.cancelCalls += 1;
    this.cancelParams = params;
    this.setPhase(VerificationPhase.Cancelled, "m.user");
  }
  setPhase(phase, cancellationCode = null) {
    this.phase = phase;
    this.cancellationCode = cancellationCode;
    this.emit(VerificationRequestEvent.Change);
  }
}

function makeSas() {
  return {
    sas: {
      emoji: [
        ["🚀", "rocket"],
        ["🌊", "wave"],
      ],
      decimal: [123, 456, 789],
    },
    confirmCalls: 0,
    mismatchCalls: 0,
    cancelCalls: 0,
    async confirm() {
      this.confirmCalls += 1;
    },
    mismatch() {
      this.mismatchCalls += 1;
    },
    cancel() {
      this.cancelCalls += 1;
    },
  };
}

function recordHandlers() {
  const record = { sas: [], done: 0, errors: [] };
  record.handlers = {
    onSas: (callbacks) => record.sas.push(callbacks),
    onDone: () => {
      record.done += 1;
    },
    onError: (error) => record.errors.push(error),
  };
  return record;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function startReadyRequest(request, record, options) {
  const flow = performSasVerification(request, record.handlers, options);
  await flush();
  request.setPhase(VerificationPhase.Ready);
  await flush();
  await flush();
  return { flow, verifier: request.verifier };
}

test("outgoing SAS waits for ready and requires explicit confirmation", async () => {
  const request = new MockRequest();
  const record = recordHandlers();
  const { flow, verifier } = await startReadyRequest(request, record);

  assert.deepEqual(request.startCalls, [SAS_VERIFICATION_METHOD]);
  assert.equal(verifier.verifyCalls, 1);
  const original = makeSas();
  verifier.callbacks = original;
  verifier.emit(VerifierEvent.ShowSas, original);
  assert.equal(record.sas.length, 1);
  assert.equal(original.confirmCalls, 0, "ShowSas must not confirm automatically");

  await record.sas[0].confirm();
  assert.equal(original.confirmCalls, 1);
  request.setPhase(VerificationPhase.Done);
  verifier.resolve();
  await flow;
  assert.equal(record.done, 1);
  assert.deepEqual(record.errors, []);
});

test("incoming request is accepted only by the caller and mismatch fails closed", async () => {
  const request = new MockRequest({ initiatedByMe: false });
  const record = recordHandlers();
  const flow = performSasVerification(request, record.handlers);
  await flush();
  assert.equal(request.acceptCalls, 1);
  assert.deepEqual(request.startCalls, []);

  request.setPhase(VerificationPhase.Ready);
  await flush();
  await flush();
  const verifier = request.verifier;
  const original = makeSas();
  verifier.callbacks = original;
  verifier.emit(VerifierEvent.ShowSas, original);
  record.sas[0].mismatch();
  assert.equal(original.mismatchCalls, 1);
  assert.equal(original.confirmCalls, 0);

  request.setPhase(VerificationPhase.Cancelled, "m.mismatched_sas");
  verifier.reject(new Error("mismatched SAS"));
  await flow;
  assert.equal(record.done, 0);
  assert.equal(record.errors.length, 1);
});

test("cancellation before ready does not start SAS", async () => {
  const request = new MockRequest();
  const record = recordHandlers();
  const flow = performSasVerification(request, record.handlers);
  await flush();
  request.setPhase(VerificationPhase.Cancelled, "m.user");
  await flow;
  assert.deepEqual(request.startCalls, []);
  assert.equal(record.done, 0);
  assert.equal(record.errors.length, 1);
});

test("SAS callbacks already available before verify are not missed", async () => {
  const request = new MockRequest({
    initiatedByMe: false,
    phase: VerificationPhase.Started,
  });
  const verifier = new MockVerifier();
  const original = makeSas();
  verifier.callbacks = original;
  request.verifier = verifier;
  request.chosenMethod = SAS_VERIFICATION_METHOD;
  const record = recordHandlers();
  const flow = performSasVerification(request, record.handlers);
  await flush();

  assert.equal(record.sas.length, 1);
  assert.equal(verifier.verifyCalls, 1);
  await record.sas[0].confirm();
  request.setPhase(VerificationPhase.Done);
  verifier.resolve();
  await flow;
  assert.equal(record.done, 1);
});

test("Done without a shown and confirmed SAS is not success", async () => {
  const request = new MockRequest({ phase: VerificationPhase.Ready });
  const record = recordHandlers();
  const { flow, verifier } = await startReadyRequest(request, record);
  request.setPhase(VerificationPhase.Done);
  verifier.resolve();
  await flow;
  assert.equal(record.done, 0);
  assert.equal(record.errors.length, 1);
});

test("a hung request times out, reports once, and cancels the SDK flow", async () => {
  // The remote side never answers the request: accept() succeeds but the
  // phase never leaves Requested, so waitForReady would hang forever.
  const request = new MockRequest({ initiatedByMe: false });
  const record = recordHandlers();
  const flow = performSasVerification(request, record.handlers, {
    timeoutMs: 30,
  });
  await flow;
  assert.equal(record.done, 0);
  assert.equal(record.errors.length, 1);
  assert.match(String(record.errors[0]), /timed out/i);
  assert.equal(request.cancelCalls, 1);
  assert.equal(request.cancelParams?.code, "m.timeout");
  // Exactly one terminal callback even after the cancellation events settle.
  await flush();
  await flush();
  assert.equal(record.errors.length, 1);
  assert.equal(record.done, 0);
});

test("a stalled verifier after ShowSas also times out", async () => {
  const request = new MockRequest({ phase: VerificationPhase.Ready });
  const record = recordHandlers();
  const { flow, verifier } = await startReadyRequest(request, record, {
    timeoutMs: 30,
  });
  // ShowSas is displayed, but the user never confirms and the flow stalls.
  const original = makeSas();
  verifier.callbacks = original;
  verifier.emit(VerifierEvent.ShowSas, original);
  assert.equal(record.sas.length, 1);

  await flow;
  await flush();
  assert.equal(record.done, 0);
  assert.ok(
    record.errors.some((e) => /timed out/i.test(String(e))),
    `expected a timeout error, got ${JSON.stringify(record.errors.map(String))}`,
  );
});

test("a fast completion is unaffected by the deadline", async () => {
  const request = new MockRequest();
  const record = recordHandlers();
  const { flow, verifier } = await startReadyRequest(request, record, {
    timeoutMs: 5000,
  });
  const original = makeSas();
  verifier.callbacks = original;
  verifier.emit(VerifierEvent.ShowSas, original);
  await record.sas[0].confirm();
  request.setPhase(VerificationPhase.Done);
  verifier.resolve();
  await flow;
  assert.equal(record.done, 1);
  assert.deepEqual(record.errors, []);
  assert.equal(request.cancelCalls, 0);
});
