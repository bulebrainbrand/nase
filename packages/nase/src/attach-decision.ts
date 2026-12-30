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

type AttachEffects = {
  readonly callUser?: boolean;
  readonly registerListener?: boolean;
  readonly prepare?: boolean;
  readonly callFirstUpdate?: boolean;
  readonly release?: boolean;
  readonly deliver?: boolean;
  readonly propagate?: boolean;
};

function decision(phase: AttachPhase, effects: AttachEffects): AttachDecision {
  //@ verify
  //@ ensures \result.phase === phase
  //@ ensures \result.callUser === (effects.callUser === true)
  //@ ensures \result.registerListener === (effects.registerListener === true)
  //@ ensures \result.prepare === (effects.prepare === true)
  //@ ensures \result.callFirstUpdate === (effects.callFirstUpdate === true)
  //@ ensures \result.release === (effects.release === true)
  //@ ensures \result.deliver === (effects.deliver === true)
  //@ ensures \result.propagate === (effects.propagate === true)
  return {
    phase,
    callUser: effects.callUser === true,
    registerListener: effects.registerListener === true,
    prepare: effects.prepare === true,
    callFirstUpdate: effects.callFirstUpdate === true,
    release: effects.release === true,
    deliver: effects.deliver === true,
    propagate: effects.propagate === true,
  };
}

export function decideAttach(phase: AttachPhase, event: AttachEvent): AttachDecision {
  //@ verify
  //@ ensures \result.callUser === (phase === "idle" && event === "start")
  //@ ensures \result.registerListener === (phase === "callingUser" && event === "userReturned")
  //@ ensures \result.prepare === (phase === "callingUser" && event === "userReturned")
  //@ ensures \result.callFirstUpdate === (phase === "preparing" && event === "prepared")
  //@ ensures \result.deliver === (phase === "attached" && event === "flushTurn")
  //@ ensures \result.propagate === ((phase === "callingUser" && event === "userThrew") || (phase === "preparing" && event === "prepareThrew") || (phase === "callingFirstUpdate" && event === "firstUpdateThrew"))
  //@ ensures \result.release === (\result.propagate || ((phase === "callingUser" || phase === "preparing" || phase === "callingFirstUpdate" || phase === "attached") && event === "closeRequested"))
  //@ ensures (phase === "idle" && event === "start") ==> \result.phase === "callingUser"
  //@ ensures (phase === "idle" && event === "startAborted") ==> \result.phase === "closed"
  //@ ensures (phase === "callingUser" && event === "userReturned") ==> \result.phase === "preparing"
  //@ ensures (phase === "preparing" && event === "prepared") ==> \result.phase === "callingFirstUpdate"
  //@ ensures (phase === "callingFirstUpdate" && event === "firstUpdateReturned") ==> \result.phase === "attached"
  //@ ensures \result.release ==> \result.phase === "releasing"
  //@ ensures (phase === "releasing" && event === "releaseFinished") ==> \result.phase === "closed"
  //@ ensures (phase === "attached" && event === "flushTurn") ==> \result.phase === "attached"
  //@ ensures \result.phase !== phase ==> ((phase === "idle" && (event === "start" || event === "startAborted")) || (phase === "callingUser" && (event === "userReturned" || event === "userThrew" || event === "closeRequested")) || (phase === "preparing" && (event === "prepared" || event === "prepareThrew" || event === "closeRequested")) || (phase === "callingFirstUpdate" && (event === "firstUpdateReturned" || event === "firstUpdateThrew" || event === "closeRequested")) || (phase === "attached" && event === "closeRequested") || (phase === "releasing" && event === "releaseFinished"))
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
