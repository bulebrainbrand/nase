import { describe, expect, it, vi } from "vite-plus/test";
import { combine } from "../src/combine";
import {
  defineMachine,
  type Machine,
  type NoActions,
  type Snapshot,
  type SnapshotWithActions,
  type User,
} from "../src/index";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type FirstValues = { a: number; b: number };
type SecondValues = { x: string; y: string };

const firstDefinition = defineMachine<FirstValues>()({
  initial: { state: "a", value: 1 },
  states: {
    a: {
      transitions: {
        next: (curr): Snapshot<FirstValues> => ({
          state: "b",
          value: curr.value + 1,
        }),
      },
    },
    b: {
      transitions: {
        next: (curr): Snapshot<FirstValues> => ({
          state: "a",
          value: curr.value + 1,
        }),
      },
    },
  },
});

const secondDefinition = defineMachine<SecondValues>()({
  initial: { state: "x", value: "one" },
  states: {
    x: {
      transitions: {
        next: (curr): Snapshot<SecondValues> => ({
          state: "y",
          value: `${curr.value}!`,
        }),
      },
    },
    y: {
      transitions: {
        next: (curr): Snapshot<SecondValues> => ({
          state: "x",
          value: `${curr.value}!`,
        }),
      },
    },
  },
});

function createSource<S extends string, V>(initial: { state: S; value: V }) {
  type SourceSnapshot = { state: S; value: V };
  type SourceView = SnapshotWithActions<SourceSnapshot, NoActions>;
  let current = initial;
  const listeners = new Set<(snapshot: SourceView) => void>();
  const view = (snapshot: SourceSnapshot): SourceView =>
    ({ ...snapshot, actions: {} }) as unknown as SourceView;
  const attach = vi.fn((user: User<SourceSnapshot, NoActions>, signal?: AbortSignal) => {
    const update = user(view(current), new AbortController().signal);
    update(view(current));
    listeners.add(update);
    const detach = () => {
      listeners.delete(update);
    };
    signal?.addEventListener("abort", detach, { once: true });
    return detach;
  });
  const machine: Machine<SourceSnapshot, NoActions> = {
    actions: {},
    getSnapshot: () => current,
    attach,
  };
  return {
    machine,
    attach,
    emit(state: S, value: V) {
      current = { state, value };
      for (const listener of Array.from(listeners)) {
        listener(view(current));
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe("combine", () => {
  it("exposes the combined snapshot and calls the user once initially", () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const combined = combine(first, second);
    const updates = vi.fn();

    expect(combined.getSnapshot()).toEqual({
      state: ["a", "x"],
      value: [1, "one"],
    });

    const detach = combined.attach((initial, signal) => {
      expect(initial.actions).toEqual({});
      expect(signal).toBeInstanceOf(AbortSignal);
      return updates;
    });

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({
      state: ["a", "x"],
      value: [1, "one"],
      actions: combined.actions,
    });

    detach();
  });

  it("batches source updates into one combined notification", async () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const combined = combine(first, second);
    const updates = vi.fn();

    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.actions.a.next();
    second.actions.x.next();

    expect(updates).not.toHaveBeenCalled();

    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({
      state: ["b", "y"],
      value: [2, "one!"],
      actions: combined.actions,
    });

    detach();
  });

  it("schedules one flush for a synchronous source batch", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const detach = combined.attach(() => () => {});
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    first.emit("b", 2);
    second.emit("y", "three");

    expect(schedule).toHaveBeenCalledTimes(1);
    schedule.mockRestore();
    await flush();
    detach();
  });

  it("reads live source snapshots while nobody is attached", () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const combined = combine(first, second);

    first.actions.a.next();
    second.actions.x.next();

    expect(combined.getSnapshot()).toEqual({
      state: ["b", "y"],
      value: [2, "one!"],
    });
  });

  it("subscribes lazily and releases sources after the last detach", () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);

    expect(first.attach).not.toHaveBeenCalled();
    expect(second.attach).not.toHaveBeenCalled();

    const detachFirst = combined.attach(() => () => {});
    const detachSecond = combined.attach(() => () => {});

    expect(first.attach).toHaveBeenCalledTimes(1);
    expect(second.attach).toHaveBeenCalledTimes(1);
    expect(first.listenerCount()).toBe(1);
    expect(second.listenerCount()).toBe(1);

    detachFirst();
    expect(first.listenerCount()).toBe(1);

    detachSecond();
    expect(first.listenerCount()).toBe(0);
    expect(second.listenerCount()).toBe(0);
  });

  it("does not schedule a flush for initial source callbacks", () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    const detach = combined.attach(() => () => {});

    expect(schedule).not.toHaveBeenCalled();
    schedule.mockRestore();
    detach();
  });

  it("follows an external abort signal and releases sources", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const external = new AbortController();
    const updates = vi.fn();
    const addExternalListener = vi.spyOn(external.signal, "addEventListener");
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    let addInternalListener: ReturnType<typeof vi.spyOn>;

    const detach = combined.attach((_initial, signal) => {
      addInternalListener = vi.spyOn(signal, "addEventListener");
      return updates;
    }, external.signal);
    updates.mockClear();

    expect(addExternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });
    expect(addInternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });

    external.abort();

    expect(removeExternalListener).toHaveBeenCalledWith("abort", expect.any(Function));

    expect(first.listenerCount()).toBe(0);
    expect(second.listenerCount()).toBe(0);

    first.emit("b", 2);
    await flush();

    expect(updates).not.toHaveBeenCalled();

    detach();
  });

  it("returns a no-op detach when the external signal is already aborted", () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const combined = combine(first, second);
    const external = new AbortController();
    external.abort();
    const user = vi.fn();

    const detach = combined.attach(user, external.signal);

    expect(user).not.toHaveBeenCalled();
    expect(detach()).toBeUndefined();
  });

  it("suppresses duplicate combined snapshots and coalesces notifications", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const updates = vi.fn();

    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.emit("a", 1);
    second.emit("b", "two");
    await flush();

    expect(updates).not.toHaveBeenCalled();

    first.emit("b", 2);
    second.emit("y", "three");
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({
      state: ["b", "y"],
      value: [2, "three"],
      actions: combined.actions,
    });

    detach();
  });

  it("compares each combined state and value position independently", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.emit("b", 1);
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({
      state: ["b", "b"],
      value: [1, "two"],
      actions: combined.actions,
    });

    updates.mockClear();
    second.emit("b", "changed");
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({
      state: ["b", "b"],
      value: [1, "changed"],
      actions: combined.actions,
    });

    detach();
  });

  it("delivers an update triggered by the initial combined callback", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine(first.machine, second.machine);
    const updates = vi.fn();
    let triggered = false;

    combined.attach(() => {
      return () => {
        updates();
        if (!triggered) {
          triggered = true;
          first.emit("b", 2);
        }
      };
    });

    await flush();

    expect(updates).toHaveBeenCalledTimes(2);
  });
});
