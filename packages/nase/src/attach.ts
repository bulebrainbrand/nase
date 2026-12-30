import { decideAttach, type AttachPhase } from "./attach-decision";

export { decideAttach } from "./attach-decision";
export type { AttachDecision, AttachEvent, AttachPhase } from "./attach-decision";

export type AttachListener<SnapshotType> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
  phase: AttachPhase;
};

export type AttachHooks<SnapshotType, PresentedType> = {
  initial: () => SnapshotType;
  present: (snapshot: SnapshotType) => PresentedType;
  register: (listener: AttachListener<SnapshotType>) => void;
  prepare: (listener: AttachListener<SnapshotType>) => SnapshotType;
  release: (listener: AttachListener<SnapshotType>) => void;
};

const closedController = new AbortController();
const noop = (): void => {};

type AttachSessionState<SnapshotType> = {
  phase: AttachPhase;
  listener: AttachListener<SnapshotType> | null;
  controller: AbortController;
  releaseListener: () => void;
};

function setPhase<SnapshotType>(state: AttachSessionState<SnapshotType>, next: AttachPhase): void {
  state.phase = next;
  if (state.listener !== null) {
    state.listener.phase = next;
  }
}

function closeSession<SnapshotType>(state: AttachSessionState<SnapshotType>): void {
  const closeDecision = decideAttach(state.phase, "closeRequested");
  if (!closeDecision.release) {
    return;
  }
  setPhase(state, closeDecision.phase);
  try {
    state.controller.abort();
  } finally {
    setPhase(state, decideAttach(state.phase, "releaseFinished").phase);
    state.controller.signal.removeEventListener("abort", state.releaseListener);
    state.listener = null;
    state.releaseListener = noop;
    state.controller = closedController;
  }
}

function makeDetach<SnapshotType>(state: AttachSessionState<SnapshotType>): () => void {
  return () => {
    closeSession(state);
  };
}

export function attachSession<SnapshotType, PresentedType>(
  user: (initial: PresentedType, signal: AbortSignal) => (snapshot: PresentedType) => void,
  externalSignal: AbortSignal | undefined,
  hooks: AttachHooks<SnapshotType, PresentedType>,
): () => void {
  if (externalSignal?.aborted) {
    return noop;
  }

  const controller = new AbortController();
  const state: AttachSessionState<SnapshotType> = {
    phase: "idle",
    listener: null,
    controller,
    releaseListener: noop,
  };
  const detach = makeDetach(state);

  const handleExternalAbort = (): void => {
    closeSession(state);
  };
  externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
  const releaseListener = (): void => {
    try {
      if (state.listener !== null) {
        hooks.release(state.listener);
      }
    } finally {
      externalSignal?.removeEventListener("abort", handleExternalAbort);
    }
  };
  state.releaseListener = releaseListener;
  controller.signal.addEventListener("abort", releaseListener, { once: true });

  setPhase(state, decideAttach(state.phase, "start").phase);
  let initialSnapshot: SnapshotType;
  let update: (snapshot: PresentedType) => void;
  try {
    initialSnapshot = hooks.initial();
    update = user(hooks.present(initialSnapshot), controller.signal);
  } catch (error) {
    closeSession(state);
    throw error;
  }

  const returnedDecision = decideAttach(state.phase, "userReturned");
  if (!returnedDecision.registerListener) {
    return detach;
  }
  setPhase(state, returnedDecision.phase);
  const listener: AttachListener<SnapshotType> = {
    update: (snapshot) => update(hooks.present(snapshot)),
    snapshot: initialSnapshot,
    phase: state.phase,
  };
  state.listener = listener;

  let firstSnapshot: SnapshotType;
  try {
    hooks.register(listener);
    firstSnapshot = hooks.prepare(listener);
  } catch (error) {
    closeSession(state);
    throw error;
  }

  const preparedDecision = decideAttach(state.phase, "prepared");
  if (!preparedDecision.callFirstUpdate) {
    return detach;
  }
  listener.snapshot = firstSnapshot;
  setPhase(state, preparedDecision.phase);
  try {
    update(hooks.present(firstSnapshot));
  } catch (error) {
    closeSession(state);
    throw error;
  }
  setPhase(state, decideAttach(state.phase, "firstUpdateReturned").phase);
  return detach;
}
