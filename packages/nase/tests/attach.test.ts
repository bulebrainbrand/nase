import { describe, expect, it, vi } from "vite-plus/test";
import {
  attachSession,
  decideAttach,
  type AttachDecision,
  type AttachEvent,
  type AttachHooks,
  type AttachListener,
  type AttachPhase,
} from "../src/attach";
import { defineMachine, type Snapshot } from "../src/index";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type NumberValues = { idle: number; ready: number };

const numberDefinition = defineMachine<NumberValues>()({
  initial: { state: "idle", value: 0 },
  states: {
    idle: {
      transitions: {
        set: (_curr, value: number): Snapshot<NumberValues> => ({
          state: "ready",
          value,
        }),
      },
    },
    ready: {
      transitions: {
        set: (_curr, value: number): Snapshot<NumberValues> => ({
          state: "ready",
          value,
        }),
      },
    },
  },
});

describe("decideAttach", () => {
  it("decides every phase and event pair", () => {
    const phases: AttachPhase[] = [
      "idle",
      "callingUser",
      "preparing",
      "callingFirstUpdate",
      "attached",
      "releasing",
      "closed",
    ];
    const events: AttachEvent[] = [
      "start",
      "startAborted",
      "userReturned",
      "userThrew",
      "prepared",
      "prepareThrew",
      "firstUpdateReturned",
      "firstUpdateThrew",
      "closeRequested",
      "releaseFinished",
      "flushTurn",
    ];
    const transitions = new Map<string, Partial<AttachDecision>>([
      ["idle:start", { phase: "callingUser", callUser: true }],
      ["idle:startAborted", { phase: "closed" }],
      ["callingUser:userReturned", { phase: "preparing", registerListener: true, prepare: true }],
      ["callingUser:userThrew", { phase: "releasing", release: true, propagate: true }],
      ["callingUser:closeRequested", { phase: "releasing", release: true }],
      ["preparing:prepared", { phase: "callingFirstUpdate", callFirstUpdate: true }],
      ["preparing:prepareThrew", { phase: "releasing", release: true, propagate: true }],
      ["preparing:closeRequested", { phase: "releasing", release: true }],
      ["callingFirstUpdate:firstUpdateReturned", { phase: "attached" }],
      [
        "callingFirstUpdate:firstUpdateThrew",
        { phase: "releasing", release: true, propagate: true },
      ],
      ["callingFirstUpdate:closeRequested", { phase: "releasing", release: true }],
      ["attached:closeRequested", { phase: "releasing", release: true }],
      ["attached:flushTurn", { phase: "attached", deliver: true }],
      ["releasing:releaseFinished", { phase: "closed" }],
    ]);

    for (const phase of phases) {
      for (const event of events) {
        expect(decideAttach(phase, event)).toEqual({
          phase,
          callUser: false,
          registerListener: false,
          prepare: false,
          callFirstUpdate: false,
          release: false,
          deliver: false,
          propagate: false,
          ...transitions.get(`${phase}:${event}`),
        });
      }
    }
  });
});

type ShellSnapshot = { value: number };

function shellHooks(
  overrides: Partial<AttachHooks<ShellSnapshot, ShellSnapshot>> = {},
): AttachHooks<ShellSnapshot, ShellSnapshot> {
  return {
    initial: () => ({ value: 0 }),
    present: (snapshot) => snapshot,
    register: () => {},
    prepare: () => ({ value: 1 }),
    release: () => {},
    ...overrides,
  };
}

describe("attachSession shell", () => {
  it("closes and propagates when register throws", () => {
    const external = new AbortController();
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    const release = vi.fn();
    const cleanup = vi.fn();
    const failure = new Error("register failed");

    expect(() =>
      attachSession(
        (_initial, signal) => {
          signal.addEventListener("abort", cleanup);
          return () => {};
        },
        external.signal,
        shellHooks({
          register: () => {
            throw failure;
          },
          release,
        }),
      ),
    ).toThrow(failure);

    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.calls[0][0]).not.toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("closes and propagates when prepare throws", () => {
    const release = vi.fn();
    const cleanup = vi.fn();
    const failure = new Error("prepare failed");

    expect(() =>
      attachSession(
        (_initial, signal) => {
          signal.addEventListener("abort", cleanup);
          return () => {};
        },
        undefined,
        shellHooks({
          prepare: () => {
            throw failure;
          },
          release,
        }),
      ),
    ).toThrow(failure);

    expect(release).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not call the first update when aborted during prepare", () => {
    const external = new AbortController();
    const release = vi.fn();
    const cleanup = vi.fn();
    const update = vi.fn();

    const detach = attachSession(
      (_initial, signal) => {
        signal.addEventListener("abort", cleanup);
        return update;
      },
      external.signal,
      shellHooks({
        prepare: () => {
          external.abort();
          return { value: 1 };
        },
        release,
      }),
    );

    expect(update).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(detach()).toBeUndefined();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("propagates a prepare throw after abort without releasing twice", () => {
    const external = new AbortController();
    const release = vi.fn();
    const cleanup = vi.fn();
    const failure = new Error("prepare failed after abort");

    expect(() =>
      attachSession(
        (_initial, signal) => {
          signal.addEventListener("abort", cleanup);
          return () => {};
        },
        external.signal,
        shellHooks({
          prepare: () => {
            external.abort();
            throw failure;
          },
          release,
        }),
      ),
    ).toThrow(failure);

    expect(release).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("closes before calling the user when initial or present throws", () => {
    const external = new AbortController();
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    const release = vi.fn();
    const user = vi.fn(() => () => {});
    const initialFailure = new Error("initial failed");

    expect(() =>
      attachSession(
        user,
        external.signal,
        shellHooks({
          initial: () => {
            throw initialFailure;
          },
          release,
        }),
      ),
    ).toThrow(initialFailure);

    const presentFailure = new Error("present failed");
    expect(() =>
      attachSession(
        user,
        undefined,
        shellHooks({
          present: () => {
            throw presentFailure;
          },
          release,
        }),
      ),
    ).toThrow(presentFailure);

    expect(user).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("propagates a user throw after abort without releasing twice", () => {
    const external = new AbortController();
    const release = vi.fn();
    const cleanup = vi.fn();
    const failure = new Error("user failed after abort");

    expect(() =>
      attachSession(
        (_initial, signal) => {
          signal.addEventListener("abort", cleanup);
          external.abort();
          throw failure;
        },
        external.signal,
        shellHooks({ release }),
      ),
    ).toThrow(failure);

    expect(release).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("propagates a first update throw after abort without releasing twice", () => {
    const external = new AbortController();
    const release = vi.fn();
    const cleanup = vi.fn();
    const failure = new Error("first update failed after abort");

    expect(() =>
      attachSession(
        (_initial, signal) => {
          signal.addEventListener("abort", cleanup);
          return () => {
            external.abort();
            throw failure;
          };
        },
        external.signal,
        shellHooks({ release }),
      ),
    ).toThrow(failure);

    expect(release).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not register or prepare when aborted inside the user", () => {
    const external = new AbortController();
    const register = vi.fn();
    const prepare = vi.fn(() => ({ value: 1 }));
    const release = vi.fn();
    const cleanup = vi.fn();
    const update = vi.fn();

    const detach = attachSession(
      (_initial, signal) => {
        signal.addEventListener("abort", cleanup);
        external.abort();
        return update;
      },
      external.signal,
      shellHooks({ register, prepare, release }),
    );

    expect(register).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    expect(detach()).toBeUndefined();
  });

  it("ignores a reentrant detach from user cleanup", () => {
    const abort = vi.spyOn(AbortController.prototype, "abort");
    const release = vi.fn();
    const cleanup = vi.fn();
    let detach: () => void = () => {};

    detach = attachSession(
      (_initial, signal) => {
        signal.addEventListener("abort", () => {
          cleanup();
          detach();
        });
        return () => {};
      },
      undefined,
      shellHooks({ release }),
    );

    detach();
    detach();

    expect(abort).toHaveBeenCalledTimes(1);
    abort.mockRestore();
    expect(release).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("reaches the closed phase after detach, prepare throw, and first update throw", () => {
    const captured: AttachListener<ShellSnapshot>[] = [];
    const register = (listener: AttachListener<ShellSnapshot>): void => {
      captured.push(listener);
    };

    const removeInternalListener = vi.spyOn(AbortSignal.prototype, "removeEventListener");
    const detach = attachSession(() => () => {}, undefined, shellHooks({ register }));
    expect(captured[0].phase).toBe("attached");
    detach();
    expect(captured[0].phase).toBe("closed");
    expect(removeInternalListener).toHaveBeenCalledTimes(1);
    expect(removeInternalListener).toHaveBeenCalledWith("abort", expect.any(Function));
    removeInternalListener.mockRestore();

    const prepareFailure = new Error("prepare failed");
    expect(() =>
      attachSession(
        () => () => {},
        undefined,
        shellHooks({
          register,
          prepare: () => {
            throw prepareFailure;
          },
        }),
      ),
    ).toThrow(prepareFailure);
    expect(captured[1].phase).toBe("closed");

    const firstUpdateFailure = new Error("first update failed");
    expect(() =>
      attachSession(
        () => () => {
          throw firstUpdateFailure;
        },
        undefined,
        shellHooks({ register }),
      ),
    ).toThrow(firstUpdateFailure);
    expect(captured[2].phase).toBe("closed");
  });
});

describe("attach session behavior", () => {
  it("runs cleanup, removes the external listener, and propagates when the user throws", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const order: string[] = [];
    vi.spyOn(external.signal, "removeEventListener").mockImplementation(() => {
      order.push("external-removed");
    });
    const signals: AbortSignal[] = [];
    const failure = new Error("user failed");

    expect(() =>
      machine.attach((_initial, signal) => {
        signals.push(signal);
        signal.addEventListener("abort", () => {
          order.push("cleanup");
        });
        throw failure;
      }, external.signal),
    ).toThrow(failure);

    expect(signals[0].aborted).toBe(true);
    expect(order).toEqual(["external-removed", "cleanup"]);

    external.abort();
    machine.actions.idle.set(1);
    await flush();
    expect(order).toEqual(["external-removed", "cleanup"]);
  });

  it("runs cleanup and propagates when the user throws without an external signal", () => {
    const machine = numberDefinition.spawn();
    const cleanup = vi.fn();
    const signals: AbortSignal[] = [];
    const failure = new Error("user failed");

    expect(() =>
      machine.attach((_initial, signal) => {
        signals.push(signal);
        signal.addEventListener("abort", cleanup);
        throw failure;
      }),
    ).toThrow(failure);

    expect(signals[0].aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("removes the listener, runs cleanup, and propagates when the first update throws", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    const cleanup = vi.fn();
    const signals: AbortSignal[] = [];
    const update = vi.fn(() => {
      throw new Error("first update failed");
    });

    expect(() =>
      machine.attach((_initial, signal) => {
        signals.push(signal);
        signal.addEventListener("abort", cleanup);
        return update;
      }, external.signal),
    ).toThrow("first update failed");

    expect(update).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));

    machine.actions.idle.set(1);
    await flush();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("does not deliver to a listener detached by another listener during notify", async () => {
    const machine = numberDefinition.spawn();
    const first = vi.fn();
    const second = vi.fn();
    let detachSecond: () => void = () => {};

    machine.attach(() => (snapshot) => {
      first(snapshot.value);
      if (snapshot.value === 1) {
        detachSecond();
      }
    });
    detachSecond = machine.attach(() => (snapshot) => {
      second(snapshot.value);
    });
    first.mockClear();
    second.mockClear();

    machine.actions.idle.set(1);
    await flush();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    machine.actions.ready.set(2);
    await flush();

    expect(first).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();
  });

  it("does not deliver after a listener detaches itself during notify", async () => {
    const machine = numberDefinition.spawn();
    const update = vi.fn();
    let detach: () => void = () => {};

    detach = machine.attach(() => (snapshot) => {
      update(snapshot.value);
      if (snapshot.value === 1) {
        detach();
      }
    });
    update.mockClear();

    machine.actions.idle.set(1);
    await flush();
    machine.actions.ready.set(2);
    await flush();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(1);
  });

  it("reflects a dispatch inside the user in the first update only", async () => {
    const machine = numberDefinition.spawn();
    const values: number[] = [];

    machine.attach((initial) => {
      initial.actions.set(1);
      return (snapshot) => {
        values.push(snapshot.value);
      };
    });

    expect(values).toEqual([1]);

    await flush();
    expect(values).toEqual([1]);
  });

  it("runs cleanup and does not register when aborted inside the user", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const cleanup = vi.fn();
    const update = vi.fn();
    const signals: AbortSignal[] = [];

    const detach = machine.attach((_initial, signal) => {
      signals.push(signal);
      signal.addEventListener("abort", cleanup);
      external.abort();
      return update;
    }, external.signal);

    expect(signals[0].aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();

    machine.actions.idle.set(1);
    await flush();
    expect(update).not.toHaveBeenCalled();
    expect(detach()).toBeUndefined();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("runs cleanup and removes the listener when aborted inside the first update", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const cleanup = vi.fn();
    const update = vi.fn(() => {
      external.abort();
    });

    const detach = machine.attach((_initial, signal) => {
      signal.addEventListener("abort", cleanup);
      return update;
    }, external.signal);

    expect(update).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);

    machine.actions.idle.set(1);
    await flush();
    expect(update).toHaveBeenCalledTimes(1);
    expect(detach()).toBeUndefined();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("releases the core listener before running user cleanup on detach", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const order: string[] = [];
    vi.spyOn(external.signal, "removeEventListener").mockImplementation(() => {
      order.push("external-removed");
    });
    const update = vi.fn();

    const detach = machine.attach((_initial, signal) => {
      signal.addEventListener("abort", () => {
        order.push("cleanup");
        machine.actions.idle.set(1);
      });
      return update;
    }, external.signal);
    update.mockClear();

    detach();
    detach();

    expect(order).toEqual(["external-removed", "cleanup"]);

    await flush();
    expect(update).not.toHaveBeenCalled();
  });
});
