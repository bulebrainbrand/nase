import { describe, expect, it, vi } from "vite-plus/test";
import {
  createMachine,
  defineMachine,
  type Snapshot,
  type SnapshotFor,
  type SnapshotWithActions,
  type User,
} from "../src/index";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type CounterValue = { count: number };
type CounterValues = { idle: CounterValue; running: CounterValue };

const counterDefinition = defineMachine<CounterValues>()({
  initial: { state: "idle", value: { count: 0 } },
  states: {
    idle: {
      transitions: {
        start: (curr): Snapshot<CounterValues> => ({
          state: "running",
          value: curr.value,
        }),
        increment: (curr, amount: number): Snapshot<CounterValues> => ({
          state: curr.state,
          value: { count: curr.value.count + amount },
        }),
        guard: (curr): Snapshot<CounterValues> => curr,
        same: (curr): Snapshot<CounterValues> => ({
          state: curr.state,
          value: { count: curr.value.count },
        }),
      },
    },
    running: {
      transitions: {
        increment: (curr, amount: number): Snapshot<CounterValues> => ({
          state: curr.state,
          value: { count: curr.value.count + amount },
        }),
      },
    },
  },
});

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
        noop: (curr): Snapshot<NumberValues> => ({
          state: curr.state,
          value: curr.value,
        }),
      },
    },
    ready: {
      transitions: {
        noop: (curr): Snapshot<NumberValues> => ({
          state: curr.state,
          value: curr.value,
        }),
      },
    },
  },
});

describe("machine", () => {
  it("spawns independent machines from a definition", () => {
    const first = counterDefinition.spawn();
    const second = counterDefinition.spawn();

    expect(counterDefinition.initial).toEqual({ state: "idle", value: { count: 0 } });
    expect(first.getSnapshot()).toEqual({ state: "idle", value: { count: 0 } });
    expect(first.getSnapshot()).toBe(first.getSnapshot());

    first.actions.idle.start();

    expect(first.getSnapshot().state).toBe("running");
    expect(second.getSnapshot().state).toBe("idle");
  });

  it("spawns from an initial snapshot overriding the definition initial", () => {
    const machine = counterDefinition.spawn({ state: "running", value: { count: 10 } });
    const restored = counterDefinition.spawn({ state: "idle", value: { count: 3 } });
    const fallback = counterDefinition.spawn();

    expect(machine.getSnapshot()).toEqual({ state: "running", value: { count: 10 } });
    expect(restored.getSnapshot()).toEqual({ state: "idle", value: { count: 3 } });
    expect(fallback.getSnapshot()).toEqual({ state: "idle", value: { count: 0 } });

    machine.actions.running.increment(2);
    restored.actions.idle.start();

    expect(machine.getSnapshot()).toEqual({ state: "running", value: { count: 12 } });
    expect(restored.getSnapshot()).toEqual({ state: "running", value: { count: 3 } });
  });

  it("accepts an initial snapshot in both createMachine forms", () => {
    const direct = createMachine(numberDefinition, { state: "ready", value: 3 });
    const curried = createMachine<NumberValues>()(numberDefinition, {
      state: "ready",
      value: 4,
    });

    expect(direct.getSnapshot()).toEqual({ state: "ready", value: 3 });
    expect(curried.getSnapshot()).toEqual({ state: "ready", value: 4 });
  });

  it("runs transitions synchronously with inferred arguments", () => {
    const machine = counterDefinition.spawn();

    machine.actions.idle.increment(2);
    machine.actions.idle.increment(3);

    expect(machine.getSnapshot().value).toEqual({ count: 5 });
    expect(machine.getSnapshot().state).toBe("idle");
  });

  it("calls the user once with the initial snapshot and scoped actions", () => {
    const machine = counterDefinition.spawn();
    const updates: Array<Snapshot<CounterValues> & { actions: unknown }> = [];
    const signals: AbortSignal[] = [];

    const detach = machine.attach((initial, signal) => {
      expect(initial.state).toBe("idle");
      expect(initial.value).toEqual({ count: 0 });
      expect(initial.actions).toBe(machine.actions.idle);
      signals.push(signal);
      return (nextSnapshot) => {
        updates.push(nextSnapshot);
      };
    });

    expect(signals.length).toBe(1);
    expect(signals[0].aborted).toBe(false);
    expect(updates.length).toBe(1);
    expect(updates[0].state).toBe("idle");
    expect(updates[0].value).toEqual({ count: 0 });
    expect(updates[0].actions).toBe(machine.actions.idle);

    detach();
  });

  it("batches synchronous updates into one microtask notification", async () => {
    const machine = counterDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.idle.increment(1);
    machine.actions.idle.increment(2);

    expect(listener).not.toHaveBeenCalled();

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      state: "idle",
      value: { count: 3 },
      actions: machine.actions.idle,
    });
  });

  it("schedules one flush for a synchronous batch", async () => {
    const machine = counterDefinition.spawn();
    machine.attach(() => () => {});
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    machine.actions.idle.increment(1);
    machine.actions.idle.increment(2);

    expect(schedule).toHaveBeenCalledTimes(1);
    schedule.mockRestore();
    await flush();
  });

  it("skips notifications when a guard returns the same snapshot", async () => {
    const machine = counterDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.idle.guard();
    machine.actions.idle.same();

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      state: "idle",
      value: { count: 0 },
      actions: machine.actions.idle,
    });
  });

  it("does not schedule a flush for an unchanged snapshot", () => {
    const machine = counterDefinition.spawn();
    machine.attach(() => () => {});
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    machine.actions.idle.guard();

    expect(schedule).not.toHaveBeenCalled();
    schedule.mockRestore();
  });

  it("does not notify when the batched result equals the last notified value", async () => {
    const machine = numberDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.idle.noop();
    await flush();

    expect(listener).not.toHaveBeenCalled();

    machine.actions.idle.set(1);
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);

    machine.actions.ready.noop();
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("notifies when an undefined-valued extra key is renamed", async () => {
    type Values = { idle: number };
    type Extra = { a?: undefined; b?: undefined; c?: number; d?: number };
    const definition = defineMachine<Values, Extra>()({
      initial: { state: "idle", value: 0, a: undefined },
      states: {
        idle: {
          transitions: {
            renameUndefined: (): Snapshot<Values, Extra> => ({
              state: "idle",
              value: 0,
              b: undefined,
            }),
            keepUndefined: (): Snapshot<Values, Extra> => ({
              state: "idle",
              value: 0,
              b: undefined,
            }),
            setDefined: (): Snapshot<Values, Extra> => ({ state: "idle", value: 0, c: 1 }),
            renameDefined: (): Snapshot<Values, Extra> => ({ state: "idle", value: 0, d: 1 }),
          },
        },
      },
    });
    const machine = definition.spawn();
    const seen: Array<Snapshot<Values, Extra>> = [];
    machine.attach(() => (snapshot) => {
      seen.push(snapshot);
    });

    machine.actions.idle.renameUndefined();
    await flush();
    expect(seen).toHaveLength(2);
    expect("a" in seen[1]).toBe(false);
    expect("b" in seen[1]).toBe(true);

    machine.actions.idle.keepUndefined();
    await flush();
    expect(seen).toHaveLength(2);

    machine.actions.idle.setDefined();
    await flush();
    expect(seen).toHaveLength(3);

    machine.actions.idle.renameDefined();
    await flush();
    expect(seen).toHaveLength(4);
    expect("c" in seen[3]).toBe(false);
    expect(seen[3].d).toBe(1);
  });

  it("notifies every listener once per batch", async () => {
    const machine = counterDefinition.spawn();
    const first = vi.fn();
    const second = vi.fn();

    machine.attach(() => first);
    machine.attach(() => second);
    first.mockClear();
    second.mockClear();

    machine.actions.idle.increment(1);

    await flush();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("gives a listener attached during a pending batch only its initial call", async () => {
    const machine = numberDefinition.spawn();

    machine.actions.idle.set(1);

    const listener = vi.fn();
    machine.attach(() => listener);

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      state: "ready",
      value: 1,
      actions: machine.actions.ready,
    });
  });

  it("delivers an update triggered by the initial callback", async () => {
    const machine = numberDefinition.spawn();
    const values: number[] = [];
    let triggered = false;

    machine.attach((initial) => {
      return (snapshot) => {
        values.push(snapshot.value);
        if (!triggered && initial.state === "idle") {
          triggered = true;
          initial.actions.set(1);
        }
      };
    });

    await flush();

    expect(values).toEqual([0, 1]);
  });

  it("detaches a listener and aborts its internal signal", async () => {
    const machine = numberDefinition.spawn();
    const update = vi.fn();
    const signals: AbortSignal[] = [];

    const detach = machine.attach((_initial, signal) => {
      signals.push(signal);
      return update;
    });
    update.mockClear();

    detach();
    detach();

    expect(signals[0].aborted).toBe(true);

    machine.actions.idle.noop();
    await flush();

    expect(update).not.toHaveBeenCalled();
  });

  it("follows an external abort signal and removes the listener", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const update = vi.fn();
    const signals: AbortSignal[] = [];
    const addExternalListener = vi.spyOn(external.signal, "addEventListener");
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    const addInternalListener = vi.spyOn(AbortSignal.prototype, "addEventListener");

    machine.attach((_initial, signal) => {
      signals.push(signal);
      return update;
    }, external.signal);
    update.mockClear();

    expect(addExternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });
    expect(addInternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });
    addInternalListener.mockRestore();

    external.abort();

    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));

    expect(signals[0].aborted).toBe(true);

    machine.actions.idle.set(3);
    await flush();

    expect(update).not.toHaveBeenCalled();
  });

  it("returns a no-op detach when the external signal is already aborted", () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    external.abort();
    const user = vi.fn();

    const detach = machine.attach(user, external.signal);

    expect(user).not.toHaveBeenCalled();
    expect(detach()).toBeUndefined();
  });

  it("does not register a listener when aborted inside the initial callback", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    const update = vi.fn();

    const detach = machine.attach(() => {
      external.abort();
      return update;
    }, external.signal);

    machine.actions.idle.set(3);
    await flush();

    expect(update).not.toHaveBeenCalled();
    expect(detach()).toBeUndefined();
  });

  it("removes the listener when aborted inside the first update", async () => {
    const machine = numberDefinition.spawn();
    const external = new AbortController();
    let calls = 0;

    const detach = machine.attach(
      () => () => {
        calls++;
        external.abort();
      },
      external.signal,
    );

    expect(calls).toBe(1);

    machine.actions.idle.set(3);
    await flush();

    expect(calls).toBe(1);
    expect(detach()).toBeUndefined();
  });

  it("supports direct definition, factory and createMachine forms", () => {
    const directFactory = defineMachine<{ idle: number }>()({
      initial: { state: "idle" as const, value: 0 },
      states: {
        idle: {
          transitions: {
            add: (curr, amount: number) => ({
              state: curr.state,
              value: curr.value + amount,
            }),
          },
        },
      },
    });
    const directMachine = directFactory.spawn();

    directMachine.actions.idle.add(4);

    expect(directMachine.getSnapshot()).toEqual({ state: "idle", value: 4 });
    expect(directFactory.initial).toEqual({ state: "idle", value: 0 });

    const created = createMachine<
      { ready: string },
      {
        ready: {
          transitions: {
            reset: (curr: SnapshotFor<{ ready: string }, "ready">) => Snapshot<{ ready: string }>;
          };
        };
      }
    >({
      initial: { state: "ready" as const, value: "ok" },
      states: {
        ready: {
          transitions: {
            reset: (curr) => ({ state: curr.state, value: "reset" }),
          },
        },
      },
    });

    created.actions.ready.reset();

    expect(created.getSnapshot()).toEqual({ state: "ready", value: "reset" });

    const curried = createMachine<{ light: void; dark: void }>()({
      initial: { state: "light" },
      states: {
        light: {
          transitions: {
            toggle: () => ({ state: "dark" }),
          },
        },
        dark: {
          transitions: {
            toggle: () => ({ state: "light" }),
          },
        },
      },
    });

    curried.actions.light.toggle();

    expect(curried.getSnapshot()).toEqual({ state: "dark" });
  });

  it("allows a typed user to be attached", () => {
    const machine = numberDefinition.spawn();
    const user: User<Snapshot<NumberValues>, typeof machine.actions> = (initial) => {
      return () => {
        if (initial.state === "idle") {
          initial.actions.set(1);
        }
      };
    };

    const detach = machine.attach(user);

    expect(machine.getSnapshot()).toEqual({ state: "ready", value: 1 });

    detach();
  });

  it("notifies when only the state changes", async () => {
    const machine = counterDefinition.spawn();
    const listener = vi.fn();
    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.idle.start();
    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      state: "running",
      value: { count: 0 },
      actions: machine.actions.running,
    });

    machine.actions.running.increment(1);
    await flush();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith({
      state: "running",
      value: { count: 1 },
      actions: machine.actions.running,
    });
  });

  it("passes only the actions of the current state", async () => {
    const machine = counterDefinition.spawn();
    const seen: string[][] = [];
    machine.attach((initial) => {
      seen.push(Object.keys(initial.actions).sort());
      return (snapshot) => {
        seen.push(Object.keys(snapshot.actions).sort());
      };
    });

    machine.actions.idle.start();
    await flush();

    expect(seen).toEqual([
      ["guard", "increment", "same", "start"],
      ["guard", "increment", "same", "start"],
      ["increment"],
    ]);
  });

  it("ignores an action invoked from a state where it is not defined", async () => {
    const machine = counterDefinition.spawn();
    machine.actions.idle.start();
    const listener = vi.fn();
    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.idle.increment(1);
    await flush();

    expect(machine.getSnapshot().state).toBe("running");
    expect(machine.getSnapshot().value).toEqual({ count: 0 });
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps actions with the same name separate per state", () => {
    type Values = { light: void; dark: void };
    const definition = defineMachine<Values>()({
      initial: { state: "light" },
      states: {
        light: {
          transitions: {
            toggle: () => ({ state: "dark" }),
          },
        },
        dark: {
          transitions: {
            toggle: () => ({ state: "light" }),
          },
        },
      },
    });
    const machine = definition.spawn();

    machine.actions.light.toggle();
    expect(machine.getSnapshot()).toEqual({ state: "dark" });

    machine.actions.dark.toggle();
    expect(machine.getSnapshot()).toEqual({ state: "light" });
  });

  it("provides empty actions for states without transitions", async () => {
    type Values = { idle: number; ready: number };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: 0 },
      states: {
        idle: {
          transitions: {
            ready: () => ({ state: "ready", value: 1 }),
          },
        },
        ready: { transitions: {} },
      },
    });
    const machine = definition.spawn();
    let readyActions: unknown;
    machine.attach(() => (snapshot) => {
      if (snapshot.state === "ready") {
        readyActions = snapshot.actions;
      }
    });

    machine.actions.idle.ready();

    expect(machine.actions[machine.getSnapshot().state]).toEqual({});
    await flush();

    expect(readyActions).toBe(machine.actions.ready);
    expect(readyActions).toEqual({});

    const emptyDefinition = defineMachine<{ ready: number }>()({
      initial: { state: "ready", value: 1 },
      states: { ready: { transitions: {} } },
    });
    const empty = emptyDefinition.spawn();

    expect(empty.actions.ready).toEqual({});
  });

  it("presents snapshots whose fields come from prototype getters", async () => {
    type Values = { idle: number; ready: number };
    const readySnapshot = Object.create({
      state: "ready",
      value: 1,
    }) as Snapshot<Values>;
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: 0 },
      states: {
        idle: {
          transitions: {
            ready: () => readySnapshot,
          },
        },
        ready: { transitions: {} },
      },
    });
    const machine = definition.spawn();
    const seen: Array<SnapshotWithActions<Snapshot<Values>, typeof machine.actions>> = [];
    machine.attach(() => (snapshot) => {
      seen.push(snapshot);
    });

    machine.actions.idle.ready();
    await flush();

    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject({ state: "ready", value: 1 });
    expect(seen[1].actions).toBe(machine.actions.ready);
  });

  it("stores state names that collide with object prototype keys", () => {
    type Values = { toString: number; __proto__: number };
    const definition = defineMachine<Values>()({
      initial: { state: "toString", value: 0 },
      states: {
        toString: {
          transitions: {
            next: (): Snapshot<Values> => ({ state: "__proto__", value: 1 }),
          },
        },
        ["__proto__"]: {
          transitions: {
            back: (): Snapshot<Values> => ({ state: "toString", value: 2 }),
          },
        },
      },
    });
    const machine = definition.spawn();

    expect(Object.getPrototypeOf(machine.actions)).toBeNull();
    expect(machine.actions.toString).toEqual({ next: expect.any(Function) });
    expect(machine.actions["__proto__"]).toEqual({ back: expect.any(Function) });

    machine.actions.toString.next();
    expect(machine.getSnapshot()).toEqual({ state: "__proto__", value: 1 });

    machine.actions["__proto__"].back();
    expect(machine.getSnapshot()).toEqual({ state: "toString", value: 2 });

    const emptyToString = defineMachine<{ toString: void }>()({
      initial: { state: "toString" },
      states: { toString: { transitions: {} } },
    }).spawn();
    const emptyProto = defineMachine<{ __proto__: void }>()({
      initial: { state: "__proto__" },
      states: { ["__proto__"]: { transitions: {} } },
    }).spawn();

    expect(emptyToString.actions.toString).toEqual({});
    expect(emptyProto.actions["__proto__"]).toEqual({});
  });

  it("presents void-state snapshots without adding a value field", async () => {
    type Values = { light: void; dark: void };
    const definition = defineMachine<Values>()({
      initial: { state: "light" },
      states: {
        light: {
          transitions: {
            toggle: () => ({ state: "dark" }),
          },
        },
        dark: {
          transitions: {
            toggle: () => ({ state: "light" }),
          },
        },
      },
    });
    const machine = definition.spawn();
    const seen: Array<SnapshotWithActions<Snapshot<Values>, typeof machine.actions>> = [];
    machine.attach(() => (snapshot) => {
      seen.push(snapshot);
    });

    machine.actions.light.toggle();
    await flush();

    expect(seen).toHaveLength(2);
    expect(seen[1].state).toBe("dark");
    expect(seen[1].actions).toBe(machine.actions.dark);
    expect("value" in seen[1]).toBe(false);
  });
  it("carries snapshot extra fields through transitions, attach, and spawn", async () => {
    type Values = { editing: { text: string }; saved: { text: string } };
    type Extra = { readonly revision: number; readonly past: readonly string[] };
    const definition = defineMachine<Values, Extra>()({
      initial: { state: "editing", value: { text: "" }, revision: 0, past: [] },
      states: {
        editing: {
          transitions: {
            type: (curr, text: string): Snapshot<Values, Extra> => ({
              state: "editing",
              value: { text },
              revision: curr.revision + 1,
              past: [...curr.past, curr.value.text],
            }),
            touch: (curr): Snapshot<Values, Extra> => ({ ...curr, revision: curr.revision + 1 }),
            sameFields: (curr): Snapshot<Values, Extra> => ({ ...curr }),
            dropExtra: (curr): Snapshot<Values, Extra> =>
              ({ state: curr.state, value: curr.value }) as Snapshot<Values, Extra>,
            restoreExtra: (curr): Snapshot<Values, Extra> => ({
              state: curr.state,
              value: curr.value,
              revision: 0,
              past: [],
            }),
            save: (curr): Snapshot<Values, Extra> => ({
              ...curr,
              state: "saved",
              value: curr.value,
            }),
          },
        },
        saved: {
          assert: (snapshot) => {
            if (snapshot.revision < 0) {
              throw new Error("revision must not be negative");
            }
          },
          transitions: {
            reopen: (curr): Snapshot<Values, Extra> => ({
              ...curr,
              state: "editing",
              value: curr.value,
            }),
          },
        },
      },
    });
    const machine = definition.spawn();
    const revisions: number[] = [];
    machine.attach(() => (snapshot) => {
      revisions.push(snapshot.revision);
    });

    machine.actions.editing.touch();
    await flush();
    expect(revisions).toEqual([0, 1]);

    machine.actions.editing.sameFields();
    await flush();
    expect(revisions).toEqual([0, 1]);

    machine.actions.editing.type("hello");
    machine.actions.editing.save();
    await flush();
    expect(machine.getSnapshot()).toEqual({
      state: "saved",
      value: { text: "hello" },
      revision: 2,
      past: [""],
    });
    expect(revisions).toEqual([0, 1, 2]);

    const restored = definition.spawn({
      state: "saved",
      value: { text: "hi" },
      revision: 10,
      past: ["a", "b"],
    });
    expect(restored.getSnapshot().revision).toBe(10);
    restored.actions.saved.reopen();
    expect(restored.getSnapshot()).toEqual({
      state: "editing",
      value: { text: "hi" },
      revision: 10,
      past: ["a", "b"],
    });

    const direct = createMachine(definition, {
      state: "editing",
      value: { text: "direct" },
      revision: 3,
      past: [],
    });
    expect(direct.getSnapshot().revision).toBe(3);

    const curried = createMachine<Values, Extra>()(definition, {
      state: "editing",
      value: { text: "curried" },
      revision: 4,
      past: [],
    });
    expect(curried.getSnapshot().revision).toBe(4);

    const dropped = definition.spawn();
    const droppedRevisions: Array<number | undefined> = [];
    dropped.attach(() => (snapshot) => {
      droppedRevisions.push(snapshot.revision);
    });
    dropped.actions.editing.dropExtra();
    await flush();
    expect(droppedRevisions).toEqual([0, undefined]);

    dropped.actions.editing.restoreExtra();
    await flush();
    expect(droppedRevisions).toEqual([0, undefined, 0]);
  });
});
