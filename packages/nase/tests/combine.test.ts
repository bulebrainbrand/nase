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
    const combined = combine({ first, second });
    const updates = vi.fn();

    expect(combined.getSnapshot()).toMatchObject({
      state: { first: "a", second: "x" },
      value: { first: 1, second: "one" },
      first: { state: "a", value: 1 },
      second: { state: "x", value: "one" },
    });
    expect(combined.getSnapshot().first.actions.next).toBeTypeOf("function");
    expect(combined.actions.first.a.next).toBeTypeOf("function");
    expect(combined.actions.second.x.next).toBeTypeOf("function");

    const detach = combined.attach((initial, signal) => {
      expect(initial.first.actions.next).toBeTypeOf("function");
      expect(initial.actions.first.next).toBeTypeOf("function");
      expect(signal).toBeInstanceOf(AbortSignal);
      return updates;
    });

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0]).toMatchObject({
      state: { first: "a", second: "x" },
      value: { first: 1, second: "one" },
      first: { state: "a", value: 1 },
      second: { state: "x", value: "one" },
    });

    detach();
  });

  it("batches source updates into one combined notification", async () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const combined = combine({ first, second });
    const updates = vi.fn();

    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.actions.a.next();
    second.actions.x.next();

    expect(updates).not.toHaveBeenCalled();

    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0]).toMatchObject({
      state: { first: "b", second: "y" },
      value: { first: 2, second: "one!" },
      first: { state: "b", value: 2 },
      second: { state: "y", value: "one!" },
    });

    detach();
  });

  it("schedules one flush for a synchronous source batch", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine({ first: first.machine, second: second.machine });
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
    const combined = combine({ first, second });

    first.actions.a.next();
    second.actions.x.next();

    expect(combined.getSnapshot()).toMatchObject({
      state: { first: "b", second: "y" },
      value: { first: 2, second: "one!" },
    });
  });

  it("subscribes lazily and releases sources after the last detach", () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine({ first: first.machine, second: second.machine });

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
    const combined = combine({ first: first.machine, second: second.machine });
    const schedule = vi.spyOn(globalThis, "queueMicrotask");

    const detach = combined.attach(() => () => {});

    expect(schedule).not.toHaveBeenCalled();
    schedule.mockRestore();
    detach();
  });

  it("follows an external abort signal and releases sources", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine({ first: first.machine, second: second.machine });
    const external = new AbortController();
    const updates = vi.fn();
    const addExternalListener = vi.spyOn(external.signal, "addEventListener");
    const removeExternalListener = vi.spyOn(external.signal, "removeEventListener");
    const detach = combined.attach(() => updates, external.signal);
    updates.mockClear();

    expect(addExternalListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });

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
    const combined = combine({ first, second });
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
    const combined = combine({ first: first.machine, second: second.machine });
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
    expect(updates.mock.lastCall![0]).toMatchObject({
      state: { first: "b", second: "y" },
      value: { first: 2, second: "three" },
    });

    detach();
  });

  it("compares each combined state and value position independently", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine({ first: first.machine, second: second.machine });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.emit("b", 1);
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0]).toMatchObject({
      state: { first: "b", second: "b" },
      value: { first: 1, second: "two" },
    });

    updates.mockClear();
    second.emit("b", "changed");
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0]).toMatchObject({
      state: { first: "b", second: "b" },
      value: { first: 1, second: "changed" },
    });

    detach();
  });

  it("delivers an update triggered by the initial combined callback", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const second = createSource<"b" | "y", string>({ state: "b", value: "two" });
    const combined = combine({ first: first.machine, second: second.machine });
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

  it("acts as the identity for an empty record", async () => {
    const combined = combine({});
    const updates = vi.fn();

    expect(combined.getSnapshot()).toEqual({ state: {}, value: {} });
    expect(combined.actions).toEqual({});

    const detach = combined.attach((initial) => {
      expect(initial).toEqual({ state: {}, value: {}, actions: {} });
      return updates;
    });
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates).toHaveBeenLastCalledWith({ state: {}, value: {}, actions: {} });
    detach();
  });

  it("exposes extra fields and current actions per key", async () => {
    type DocValues = { editing: { text: string }; saved: { text: string } };
    type DocExtra = { readonly past: readonly string[]; readonly typedCount: number };
    const doc = defineMachine<DocValues, DocExtra>()({
      initial: { state: "editing", value: { text: "" }, past: [], typedCount: 0 },
      states: {
        editing: {
          transitions: {
            type: (curr, text: string): Snapshot<DocValues, DocExtra> => ({
              state: "editing",
              value: { text },
              past: [...curr.past, curr.value.text],
              typedCount: curr.typedCount,
            }),
            input: (curr): Snapshot<DocValues, DocExtra> => ({
              ...curr,
              typedCount: curr.typedCount + 1,
            }),
          },
        },
        saved: { transitions: {} },
      },
    }).spawn();
    const combined = combine({ doc });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    const snapshot = combined.getSnapshot();
    expect(snapshot.doc.past).toEqual([]);
    if (snapshot.doc.state === "editing") {
      snapshot.doc.actions.type("hello");
    }
    await flush();

    expect(doc.getSnapshot().value).toEqual({ text: "hello" });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].doc.past).toEqual([""]);

    updates.mockClear();
    doc.actions.editing.input();
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].doc.typedCount).toBe(1);
    detach();
  });

  it("composes combined machines", async () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const inner = combine({ first });
    const outer = combine({ inner, second });
    const updates = vi.fn();
    const detach = outer.attach(() => updates);
    updates.mockClear();

    expect(outer.getSnapshot().inner.first.state).toBe("a");
    expect(outer.getSnapshot().inner.actions.first.next).toBeTypeOf("function");
    expect(outer.actions.inner.first.a.next).toBeTypeOf("function");

    outer.getSnapshot().inner.first.actions.next();
    await flush();
    await flush();

    expect(first.getSnapshot().state).toBe("b");
    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].inner.first.state).toBe("b");
    detach();
  });

  it("compares nested values by identity for arrays and null", async () => {
    const first = createSource<"a", readonly number[] | null>({ state: "a", value: [1] });
    const combined = combine({ first: first.machine });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    first.emit("a", [1]);
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);

    updates.mockClear();
    first.emit("a", null);
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);

    updates.mockClear();
    first.emit("a", null);
    await flush();
    expect(updates).not.toHaveBeenCalled();
    detach();
  });

  it("notifies when a source snapshot gains a field or has a null state", async () => {
    type FakeSnapshot = { state: string | null; value: number; extra?: number };
    let current: FakeSnapshot = { state: null, value: 1 };
    const listeners = new Set<(snapshot: FakeSnapshot & { actions: NoActions }) => void>();
    const machine: Machine<FakeSnapshot, NoActions> = {
      actions: {},
      getSnapshot: () => current,
      attach: (user, signal) => {
        const update = user({ ...current, actions: {} }, new AbortController().signal);
        update({ ...current, actions: {} });
        listeners.add(update);
        const detach = () => listeners.delete(update);
        signal?.addEventListener("abort", detach, { once: true });
        return () => {
          detach();
        };
      },
    };
    const combined = combine({ fake: machine });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    current = { state: null, value: 1, extra: 2 };
    for (const listener of Array.from(listeners)) {
      listener({ ...current, actions: {} });
    }
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].fake.extra).toBe(2);
    detach();
  });

  it("suppresses duplicate updates through nested combines", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const inner = combine({ first: first.machine });
    const outer = combine({ inner });
    const updates = vi.fn();
    const detach = outer.attach(() => updates);
    updates.mockClear();

    first.emit("a", 1);
    await flush();
    await flush();
    expect(updates).not.toHaveBeenCalled();

    first.emit("b", 1);
    await flush();
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    detach();
  });

  it("treats a combined-shaped custom source as an ordinary source", async () => {
    type FakeSnapshot = {
      state: { x: string };
      value: { x: number };
      revision: number;
      x: { state: string; value: number; actions: NoActions };
    };
    let revision = 1;
    const read = (): FakeSnapshot => ({
      state: { x: "a" },
      value: { x: 1 },
      revision,
      x: { state: "a", value: 1, actions: {} },
    });
    const listeners = new Set<(snapshot: FakeSnapshot & { actions: NoActions }) => void>();
    const machine: Machine<FakeSnapshot, NoActions> = {
      actions: {},
      getSnapshot: read,
      attach: (user, signal) => {
        const update = user({ ...read(), actions: {} }, new AbortController().signal);
        update({ ...read(), actions: {} });
        listeners.add(update);
        const detach = () => listeners.delete(update);
        signal?.addEventListener("abort", detach, { once: true });
        return () => {
          detach();
        };
      },
    };
    const combined = combine({ inner: machine });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    revision = 2;
    for (const listener of Array.from(listeners)) {
      listener({ ...read(), actions: {} });
    }
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].inner.revision).toBe(2);
    detach();
  });

  it("does not throw for an object-valued state and keeps flat actions", async () => {
    type FakeSnapshot = { state: { phase: string }; value: number };
    const increment = vi.fn();
    let current: FakeSnapshot = { state: { phase: "ready" }, value: 1 };
    const listeners = new Set<
      (snapshot: FakeSnapshot & { actions: { increment: () => void } }) => void
    >();
    const machine: Machine<FakeSnapshot, { increment: () => void }> = {
      actions: { increment },
      getSnapshot: () => current,
      attach: (user, signal) => {
        const update = user({ ...current, actions: { increment } }, new AbortController().signal);
        update({ ...current, actions: { increment } });
        listeners.add(update);
        const detach = () => listeners.delete(update);
        signal?.addEventListener("abort", detach, { once: true });
        return () => {
          detach();
        };
      },
    };
    const combined = combine({ fake: machine });

    expect(combined.getSnapshot().fake.state).toEqual({ phase: "ready" });
    combined.getSnapshot().fake.actions.increment();
    expect(increment).toHaveBeenCalledTimes(1);

    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();
    current = { state: { phase: "done" }, value: 2 };
    for (const listener of Array.from(listeners)) {
      listener({ ...current, actions: { increment } });
    }
    await flush();
    expect(updates).toHaveBeenCalledTimes(1);
    detach();
  });

  it("keeps flat actions for a string state without an action map", () => {
    type FakeSnapshot = { state: "ready"; value: number };
    const increment = vi.fn();
    const machine: Machine<FakeSnapshot, { increment: () => void }> = {
      actions: { increment },
      getSnapshot: () => ({ state: "ready", value: 1 }),
      attach: () => () => {},
    };
    const combined = combine({ fake: machine });

    combined.getSnapshot().fake.actions.increment();
    expect(increment).toHaveBeenCalledTimes(1);
  });

  it.each(["toString", "constructor"] as const)(
    "keeps flat actions when the state is the prototype key %s",
    (state) => {
      type FakeSnapshot = { state: typeof state; value: number };
      const increment = vi.fn();
      const machine: Machine<FakeSnapshot, { increment: () => void }> = {
        actions: { increment },
        getSnapshot: () => ({ state, value: 1 }),
        attach: () => () => {},
      };
      const combined = combine({ fake: machine });

      expect(combined.getSnapshot().fake.actions).toEqual({ increment });
      combined.getSnapshot().fake.actions.increment();
      expect(increment).toHaveBeenCalledTimes(1);
    },
  );

  it("does not collide with an [object Object] action key for an object-valued state", () => {
    type FakeSnapshot = { state: { phase: string }; value: number };
    const increment = vi.fn();
    const collide = vi.fn();
    const machine: Machine<
      FakeSnapshot,
      { increment: () => void; "[object Object]": { increment: () => void } }
    > = {
      actions: { increment, "[object Object]": { increment: collide } },
      getSnapshot: () => ({ state: { phase: "ready" }, value: 1 }),
      attach: () => () => {},
    };
    const combined = combine({ fake: machine });

    combined.getSnapshot().fake.actions.increment();
    expect(increment).toHaveBeenCalledTimes(1);
    expect(collide).not.toHaveBeenCalled();
  });

  it("resolves current actions for number and symbol states", () => {
    const byNumber = vi.fn();
    const numberMachine = {
      actions: { 1: { increment: byNumber } },
      getSnapshot: () => ({ state: 1, value: 1 }),
      attach: () => () => {},
    } as unknown as Machine<{ state: 1; value: number }, { 1: { increment: () => void } }>;
    const key = Symbol("ready");
    const bySymbol = vi.fn();
    const symbolMachine = {
      actions: { [key]: { increment: bySymbol } },
      getSnapshot: () => ({ state: key, value: 1 }),
      attach: () => () => {},
    } as unknown as Machine<
      { state: typeof key; value: number },
      Record<typeof key, { increment: () => void }>
    >;
    const combined = combine({ number: numberMachine, symbol: symbolMachine });

    combined.getSnapshot().number.actions.increment();
    combined.getSnapshot().symbol.actions.increment();
    expect(byNumber).toHaveBeenCalledTimes(1);
    expect(bySymbol).toHaveBeenCalledTimes(1);
  });

  it("keeps non-object actions as-is", () => {
    const nullMachine = {
      actions: null,
      getSnapshot: () => ({ state: "ready", value: 1 }),
      attach: () => () => {},
    } as unknown as Machine<{ state: "ready"; value: number }, null>;
    const stringMachine = {
      actions: "flat",
      getSnapshot: () => ({ state: "ready", value: 1 }),
      attach: () => () => {},
    } as unknown as Machine<{ state: "ready"; value: number }, string>;
    const functionActions = Object.assign(() => {}, { ready: { increment: vi.fn() } });
    const functionMachine = {
      actions: functionActions,
      getSnapshot: () => ({ state: "ready", value: 1 }),
      attach: () => () => {},
    } as unknown as Machine<{ state: "ready"; value: number }, typeof functionActions>;
    const combined = combine({ null: nullMachine, string: stringMachine, fn: functionMachine });

    expect(combined.getSnapshot().null.actions).toBeNull();
    expect(combined.getSnapshot().string.actions).toBe("flat");
    expect(combined.getSnapshot().fn.actions).toBe(functionActions);
  });

  it("registers the release listener with once: true", () => {
    const machine: Machine<{ state: "ready"; value: number }, NoActions> = {
      actions: {},
      getSnapshot: () => ({ state: "ready", value: 1 }),
      attach: () => () => {},
    };
    const addEventListener = vi.spyOn(AbortSignal.prototype, "addEventListener");
    const combined = combine({ fake: machine });

    const detach = combined.attach(() => () => {});

    expect(addEventListener).toHaveBeenCalledWith("abort", expect.any(Function), { once: true });
    addEventListener.mockRestore();
    detach();
  });

  it("notifies when a source replaces an undefined-valued key", async () => {
    type FakeSnapshot = { state: string; value: number; x?: undefined; y?: undefined };
    let current: FakeSnapshot = { state: "a", value: 1, x: undefined };
    const listeners = new Set<(snapshot: FakeSnapshot & { actions: NoActions }) => void>();
    const machine: Machine<FakeSnapshot, NoActions> = {
      actions: {},
      getSnapshot: () => current,
      attach: (user, signal) => {
        const update = user({ ...current, actions: {} }, new AbortController().signal);
        update({ ...current, actions: {} });
        listeners.add(update);
        const detach = () => listeners.delete(update);
        signal?.addEventListener("abort", detach, { once: true });
        return () => {
          detach();
        };
      },
    };
    const combined = combine({ fake: machine });
    const updates = vi.fn();
    const detach = combined.attach(() => updates);
    updates.mockClear();

    current = { state: "a", value: 1, y: undefined };
    for (const listener of Array.from(listeners)) {
      listener({ ...current, actions: {} });
    }
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(Object.hasOwn(updates.mock.lastCall![0].fake, "y")).toBe(true);
    detach();
  });

  it("releases sources when aborted inside the initial callback", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const combined = combine({ first: first.machine });
    const external = new AbortController();
    const updates = vi.fn();

    const detach = combined.attach(() => {
      external.abort();
      return updates;
    }, external.signal);

    expect(first.listenerCount()).toBe(0);
    first.emit("b", 2);
    await flush();
    expect(updates).not.toHaveBeenCalled();
    detach();
  });

  it("releases sources when aborted inside the first update", async () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const combined = combine({ first: first.machine });
    const external = new AbortController();
    let calls = 0;

    const detach = combined.attach(
      () => () => {
        calls++;
        external.abort();
      },
      external.signal,
    );

    expect(calls).toBe(1);
    expect(first.listenerCount()).toBe(0);
    first.emit("b", 2);
    await flush();
    expect(calls).toBe(1);
    detach();
  });

  it("unwinds subscriptions when a source attach throws", () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const broken: Machine<{ state: string; value: number }, NoActions> = {
      actions: {},
      getSnapshot: () => ({ state: "a", value: 1 }),
      attach: () => {
        throw new Error("attach failed");
      },
    };
    const combined = combine({ first: first.machine, broken });

    expect(() => combined.attach(() => () => {})).toThrow("attach failed");
    expect(first.listenerCount()).toBe(0);
  });

  it("releases sources when aborted during subscription", () => {
    const first = createSource<"a" | "b", number>({ state: "a", value: 1 });
    const external = new AbortController();
    const aborting: Machine<{ state: string; value: number }, NoActions> = {
      actions: {},
      getSnapshot: () => ({ state: "a", value: 1 }),
      attach: () => {
        external.abort();
        return () => {};
      },
    };
    const combined = combine({ first: first.machine, aborting });
    const updates = vi.fn();

    const detach = combined.attach(() => updates, external.signal);

    expect(updates).not.toHaveBeenCalled();
    expect(first.listenerCount()).toBe(0);
    detach();
  });

  it("suppresses outer updates when only a sibling re-emits the same snapshot", async () => {
    const first = firstDefinition.spawn();
    const second = createSource<"x" | "y", string>({ state: "x", value: "one" });
    const outer = combine({ inner: combine({ first }), second: second.machine });
    const updates = vi.fn();
    const detach = outer.attach(() => updates);
    updates.mockClear();

    second.emit("x", "one");
    await flush();

    expect(updates).not.toHaveBeenCalled();

    second.emit("y", "one");
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    detach();
  });

  it("notifies outer when one nested child changes in the same batch as a duplicate", async () => {
    const first = firstDefinition.spawn();
    const second = secondDefinition.spawn();
    const trigger = createSource<"x" | "y", string>({ state: "x", value: "one" });
    const outer = combine({ inner: combine({ first, second }), trigger: trigger.machine });
    const updates = vi.fn();
    const detach = outer.attach(() => updates);
    updates.mockClear();

    first.actions.a.next();
    trigger.emit("x", "one");
    await flush();
    await flush();

    expect(updates).toHaveBeenCalledTimes(1);
    expect(updates.mock.lastCall![0].inner.first.state).toBe("b");
    detach();
  });
});
