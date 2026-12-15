import { describe, expect, it, vi } from "vite-plus/test";
import { createMachine, defineMachine, type Snapshot, type User } from "../src/machine";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type CounterValue = { count: number };
type CounterValues = { idle: CounterValue; running: CounterValue };

const counterDefinition = defineMachine<CounterValues>()({
  initial: { state: "idle", value: { count: 0 } },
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
});

type NumberValues = { idle: number; ready: number };

const numberDefinition = defineMachine<NumberValues>()({
  initial: { state: "idle", value: 0 },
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
});

describe("machine", () => {
  it("spawns independent machines from a definition", () => {
    const first = counterDefinition.spawn();
    const second = counterDefinition.spawn();

    expect(counterDefinition.initial).toEqual({ state: "idle", value: { count: 0 } });
    expect(first.getSnapshot()).toEqual({ state: "idle", value: { count: 0 } });
    expect(first.getSnapshot()).toBe(first.getSnapshot());

    first.actions.start();

    expect(first.getSnapshot().state).toBe("running");
    expect(second.getSnapshot().state).toBe("idle");
  });

  it("runs transitions synchronously with inferred arguments", () => {
    const machine = counterDefinition.spawn();

    machine.actions.increment(2);
    machine.actions.increment(3);

    expect(machine.getSnapshot().value).toEqual({ count: 5 });
    expect(machine.getSnapshot().state).toBe("idle");
  });

  it("calls the user once with the initial snapshot and the actions object", () => {
    const machine = counterDefinition.spawn();
    const updates: Snapshot<CounterValues>[] = [];
    const signals: AbortSignal[] = [];

    const detach = machine.attach((snapshot, actions, signal) => {
      expect(snapshot).toEqual({ state: "idle", value: { count: 0 } });
      expect(actions).toBe(machine.actions);
      signals.push(signal);
      return (nextSnapshot) => {
        updates.push(nextSnapshot);
      };
    });

    expect(signals.length).toBe(1);
    expect(signals[0].aborted).toBe(false);
    expect(updates).toEqual([{ state: "idle", value: { count: 0 } }]);

    detach();
  });

  it("batches synchronous updates into one microtask notification", async () => {
    const machine = counterDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.increment(1);
    machine.actions.increment(2);

    expect(listener).not.toHaveBeenCalled();

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ state: "idle", value: { count: 3 } });
  });

  it("schedules one flush for a synchronous batch", async () => {
    const machine = counterDefinition.spawn();
    machine.attach(() => () => {});
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    machine.actions.increment(1);
    machine.actions.increment(2);

    expect(schedule).toHaveBeenCalledTimes(1);
    schedule.mockRestore();
    await flush();
  });

  it("skips notifications when a guard returns the same snapshot", async () => {
    const machine = counterDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.guard();
    machine.actions.same();

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ state: "idle", value: { count: 0 } });
  });

  it("does not schedule a flush for an unchanged snapshot", () => {
    const machine = counterDefinition.spawn();
    machine.attach(() => () => {});
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    machine.actions.guard();

    expect(schedule).not.toHaveBeenCalled();
    schedule.mockRestore();
  });

  it("does not notify when the batched result equals the last notified value", async () => {
    const machine = numberDefinition.spawn();
    const listener = vi.fn();

    machine.attach(() => listener);
    listener.mockClear();

    machine.actions.noop();
    await flush();

    expect(listener).not.toHaveBeenCalled();

    machine.actions.set(1);
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);

    machine.actions.noop();
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("notifies every listener once per batch", async () => {
    const machine = counterDefinition.spawn();
    const first = vi.fn();
    const second = vi.fn();

    machine.attach(() => first);
    machine.attach(() => second);
    first.mockClear();
    second.mockClear();

    machine.actions.increment(1);

    await flush();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("gives a listener attached during a pending batch only its initial call", async () => {
    const machine = numberDefinition.spawn();

    machine.actions.set(1);

    const listener = vi.fn();
    machine.attach(() => listener);

    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ state: "ready", value: 1 });
  });

  it("delivers an update triggered by the initial callback", async () => {
    const machine = numberDefinition.spawn();
    const values: number[] = [];
    let triggered = false;

    machine.attach((_initial, actions) => {
      return (snapshot) => {
        values.push(snapshot.value);
        if (!triggered) {
          triggered = true;
          actions.set(1);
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

    const detach = machine.attach((_initial, _actions, signal) => {
      signals.push(signal);
      return update;
    });
    update.mockClear();

    detach();
    detach();

    expect(signals[0].aborted).toBe(true);

    machine.actions.set(2);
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
    let addInternalListener: ReturnType<typeof vi.spyOn>;

    machine.attach((_initial, _actions, signal) => {
      signals.push(signal);
      addInternalListener = vi.spyOn(signal, "addEventListener");
      return update;
    }, external.signal);
    update.mockClear();

    expect(addExternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });
    expect(addInternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });

    external.abort();

    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));

    expect(signals[0].aborted).toBe(true);

    machine.actions.set(3);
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

  it("supports direct definition, factory and createMachine forms", () => {
    const directFactory = defineMachine<{ idle: number }>()({
      initial: { state: "idle" as const, value: 0 },
      transitions: {
        add: (curr, amount: number) => ({
          state: curr.state,
          value: curr.value + amount,
        }),
      },
    });
    const directMachine = directFactory.spawn();

    directMachine.actions.add(4);

    expect(directMachine.getSnapshot()).toEqual({ state: "idle", value: 4 });
    expect(directFactory.initial).toEqual({ state: "idle", value: 0 });

    const created = createMachine<
      { ready: string },
      { reset: (curr: Snapshot<{ ready: string }>) => Snapshot<{ ready: string }> }
    >({
      initial: { state: "ready" as const, value: "ok" },
      transitions: {
        reset: (curr) => ({ state: curr.state, value: "reset" }),
      },
    });

    created.actions.reset();

    expect(created.getSnapshot()).toEqual({ state: "ready", value: "reset" });
  });

  it("allows a typed user to be attached", () => {
    const machine = numberDefinition.spawn();
    const user: User<Snapshot<NumberValues>, typeof machine.actions> = (
      _initial,
      actions,
      _signal,
    ) => {
      return () => {
        actions.set(1);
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

    machine.actions.start();
    await flush();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ state: "running", value: { count: 0 } });

    machine.actions.increment(1);
    await flush();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith({ state: "running", value: { count: 1 } });
  });
});
