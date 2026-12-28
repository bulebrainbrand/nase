export type AttachPhase =
  | "idle"
  | "callingUser"
  | "preparing"
  | "callingFirstUpdate"
  | "attached"
  | "releasing"
  | "closed";

export type AttachEvent =
  | "start"
  | "startAborted"
  | "userReturned"
  | "userThrew"
  | "prepared"
  | "prepareThrew"
  | "firstUpdateReturned"
  | "firstUpdateThrew"
  | "closeRequested"
  | "releaseFinished"
  | "flushTurn";

export type AttachDecision = {
  readonly phase: AttachPhase;
  readonly callUser: boolean;
  readonly registerListener: boolean;
  readonly prepare: boolean;
  readonly callFirstUpdate: boolean;
  readonly release: boolean;
  readonly deliver: boolean;
  readonly propagate: boolean;
};

function decision(phase: AttachPhase, effects: Partial<AttachDecision>): AttachDecision {
  return {
    phase,
    callUser: false,
    registerListener: false,
    prepare: false,
    callFirstUpdate: false,
    release: false,
    deliver: false,
    propagate: false,
    ...effects,
  };
}

export function decideAttach(phase: AttachPhase, event: AttachEvent): AttachDecision {
  switch (phase) {
    case "idle":
      return event === "start"
        ? decision("callingUser", { callUser: true })
        : event === "startAborted"
          ? decision("closed", {})
          : decision(phase, {});
    case "callingUser":
      return event === "userReturned"
        ? decision("preparing", { registerListener: true, prepare: true })
        : event === "userThrew"
          ? decision("releasing", { release: true, propagate: true })
          : event === "closeRequested"
            ? decision("releasing", { release: true })
            : decision(phase, {});
    case "preparing":
      return event === "prepared"
        ? decision("callingFirstUpdate", { callFirstUpdate: true })
        : event === "prepareThrew"
          ? decision("releasing", { release: true, propagate: true })
          : event === "closeRequested"
            ? decision("releasing", { release: true })
            : decision(phase, {});
    case "callingFirstUpdate":
      return event === "firstUpdateReturned"
        ? decision("attached", {})
        : event === "firstUpdateThrew"
          ? decision("releasing", { release: true, propagate: true })
          : event === "closeRequested"
            ? decision("releasing", { release: true })
            : decision(phase, {});
    case "attached":
      return event === "closeRequested"
        ? decision("releasing", { release: true })
        : event === "flushTurn"
          ? decision("attached", { deliver: true })
          : decision(phase, {});
    case "releasing":
      return event === "releaseFinished" ? decision("closed", {}) : decision(phase, {});
    case "closed":
      return decision(phase, {});
  }
}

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

export function attachSession<SnapshotType, PresentedType>(
  user: (initial: PresentedType, signal: AbortSignal) => (snapshot: PresentedType) => void,
  externalSignal: AbortSignal | undefined,
  hooks: AttachHooks<SnapshotType, PresentedType>,
): () => void {
  let phase: AttachPhase = "idle";
  let listener: AttachListener<SnapshotType> | null = null;

  const setPhase = (next: AttachPhase): void => {
    phase = next;
    if (listener !== null) {
      listener.phase = next;
    }
  };

  if (externalSignal?.aborted) {
    return () => {};
  }

  const controller = new AbortController();

  const close = (): void => {
    const closeDecision = decideAttach(phase, "closeRequested");
    if (!closeDecision.release) {
      return;
    }
    setPhase(closeDecision.phase);
    try {
      controller.abort();
    } finally {
      setPhase(decideAttach(phase, "releaseFinished").phase);
    }
  };

  const handleExternalAbort = (): void => {
    close();
  };
  externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
  controller.signal.addEventListener(
    "abort",
    () => {
      try {
        if (listener !== null) {
          hooks.release(listener);
        }
      } finally {
        externalSignal?.removeEventListener("abort", handleExternalAbort);
      }
    },
    { once: true },
  );

  setPhase(decideAttach(phase, "start").phase);
  let initialSnapshot: SnapshotType;
  let update: (snapshot: PresentedType) => void;
  try {
    initialSnapshot = hooks.initial();
    update = user(hooks.present(initialSnapshot), controller.signal);
  } catch (error) {
    close();
    throw error;
  }

  const returnedDecision = decideAttach(phase, "userReturned");
  if (!returnedDecision.registerListener) {
    return close;
  }
  setPhase(returnedDecision.phase);
  listener = {
    update: (snapshot) => update(hooks.present(snapshot)),
    snapshot: initialSnapshot,
    phase,
  };

  let firstSnapshot: SnapshotType;
  try {
    hooks.register(listener);
    firstSnapshot = hooks.prepare(listener);
  } catch (error) {
    close();
    throw error;
  }

  const preparedDecision = decideAttach(phase, "prepared");
  if (!preparedDecision.callFirstUpdate) {
    return close;
  }
  listener.snapshot = firstSnapshot;
  setPhase(preparedDecision.phase);
  try {
    update(hooks.present(firstSnapshot));
  } catch (error) {
    close();
    throw error;
  }
  setPhase(decideAttach(phase, "firstUpdateReturned").phase);
  return close;
}
