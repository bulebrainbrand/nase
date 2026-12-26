import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { combine } from "../src/combine";
import {
  defineMachine,
  type CombinedOf,
  type Machine,
  type NoActions,
  type Snapshot,
} from "../src/index";
import { when, whenAny } from "../src/when";

describe("types", () => {
  it("infers action arguments and snapshots from a state value map", () => {
    type Values = { idle: number; ready: number };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: 0 },
      states: {
        idle: {
          transitions: {
            add: (curr, amount: number): Snapshot<Values> => ({
              state: curr.state,
              value: curr.value + amount,
            }),
            ready: (curr): Snapshot<Values> => ({ state: "ready", value: curr.value }),
          },
        },
        ready: {
          transitions: {
            add: (curr, amount: number): Snapshot<Values> => ({
              state: curr.state,
              value: curr.value + amount,
            }),
          },
        },
      },
    });
    const machine = definition.spawn();

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<Values>>();
    expectTypeOf(machine.actions.idle.add).parameter(0).toEqualTypeOf<number>();
    expectTypeOf(machine.actions.idle.add).returns.toEqualTypeOf<void>();
    expectTypeOf(machine.actions.ready.add).parameter(0).toEqualTypeOf<number>();

    machine.actions.idle.add(2);

    expect(machine.getSnapshot().value).toBe(2);
  });

  it("narrows the value and actions from the state in transitions and users", () => {
    type Data = { title: string };
    type Values = {
      idle: null;
      pending: { url: string };
      success: Data;
      failed: Error;
    };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: null },
      states: {
        idle: {
          transitions: {
            fetch: (curr, url: string): Snapshot<Values> => {
              expectTypeOf(curr.state).toEqualTypeOf<"idle">();
              expectTypeOf(curr.value).toEqualTypeOf<null>();
              return { state: "pending", value: { url } };
            },
          },
        },
        pending: {
          transitions: {
            succeed: (_curr, data: Data): Snapshot<Values> => ({ state: "success", value: data }),
            fail: (_curr, error: Error): Snapshot<Values> => ({ state: "failed", value: error }),
            retry: (curr): Snapshot<Values> => {
              expectTypeOf(curr.state).toEqualTypeOf<"pending">();
              expectTypeOf(curr.value).toEqualTypeOf<{ url: string }>();
              return { state: "pending", value: { url: curr.value.url } };
            },
          },
        },
        success: { transitions: {} },
        failed: { transitions: {} },
      },
    });
    const machine = definition.spawn();

    machine.attach((initial) => {
      if (initial.state === "idle") {
        expectTypeOf(initial.value).toEqualTypeOf<null>();
        expectTypeOf(initial.actions).toEqualTypeOf<{ fetch: (url: string) => void }>();
        initial.actions.fetch("/article");
      }
      return (snapshot) => {
        if (snapshot.state === "pending") {
          expectTypeOf(snapshot.value).toEqualTypeOf<{ url: string }>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<{
            succeed: (data: Data) => void;
            fail: (error: Error) => void;
            retry: () => void;
          }>();
        }
        if (snapshot.state === "success") {
          expectTypeOf(snapshot.value).toEqualTypeOf<Data>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<NoActions>();
        }
      };
    });

    expectTypeOf(machine.actions.idle).toEqualTypeOf<{ fetch: (url: string) => void }>();
    expectTypeOf(machine.actions.success).toEqualTypeOf<NoActions>();
    expectTypeOf(machine.actions.idle.fetch).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(machine.actions.pending.succeed).parameter(0).toEqualTypeOf<Data>();
    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<Values>>();
  });

  it("narrows the value and actions in state scopes", () => {
    type Data = { title: string };
    type Values = {
      idle: null;
      pending: { url: string };
      success: Data;
      failed: Error;
    };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: null },
      states: {
        idle: {
          transitions: {
            fetch: (_curr, url: string): Snapshot<Values> => ({
              state: "pending",
              value: { url },
            }),
          },
        },
        pending: {
          transitions: {
            succeed: (_curr, data: Data): Snapshot<Values> => ({ state: "success", value: data }),
            fail: (_curr, error: Error): Snapshot<Values> => ({ state: "failed", value: error }),
          },
        },
        success: { transitions: {} },
        failed: { transitions: {} },
      },
    });
    const machine = definition.spawn();

    machine.attach(
      when("pending", async (value, actions, signal) => {
        expectTypeOf(value).toEqualTypeOf<{ url: string }>();
        expectTypeOf(actions).toEqualTypeOf<{
          succeed: (data: Data) => void;
          fail: (error: Error) => void;
        }>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        actions.succeed({ title: value.url });
      }),
    );

    type VoidValues = { idle: void; active: number };
    const voidMachine = defineMachine<VoidValues>()({
      initial: { state: "idle" },
      states: {
        idle: { transitions: {} },
        active: {
          transitions: {
            stop: (): Snapshot<VoidValues> => ({ state: "idle" }),
          },
        },
      },
    }).spawn();

    voidMachine.attach(
      when("idle", (value, actions, signal) => {
        expectTypeOf(value).toEqualTypeOf<void | undefined>();
        expectTypeOf(actions).toEqualTypeOf<NoActions>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
      }),
    );

    machine.attach(
      whenAny(["pending", "failed"], (snapshot, signal) => {
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        if (snapshot.state === "pending") {
          expectTypeOf(snapshot.value).toEqualTypeOf<{ url: string }>();
          snapshot.actions.fail(new Error("x"));
        } else {
          expectTypeOf(snapshot.value).toEqualTypeOf<Error>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<NoActions>();
        }
      }),
    );
  });

  it("preserves source state and value correlations through combine", () => {
    type FirstValues = { empty: null; full: number };
    type SecondValues = { waiting: null; loaded: string };
    const first = defineMachine<FirstValues>()({
      initial: { state: "empty", value: null },
      states: {
        empty: {
          transitions: {
            fill: (): Snapshot<FirstValues> => ({ state: "full", value: 1 }),
          },
        },
        full: { transitions: {} },
      },
    }).spawn();
    const second = defineMachine<SecondValues>()({
      initial: { state: "waiting", value: null },
      states: {
        waiting: {
          transitions: {
            load: (): Snapshot<SecondValues> => ({ state: "loaded", value: "one" }),
          },
        },
        loaded: { transitions: {} },
      },
    }).spawn();
    const combined = combine({ first, second });
    const snapshot = combined.getSnapshot();

    expectTypeOf(snapshot.state).toEqualTypeOf<{
      readonly first: "empty" | "full";
      readonly second: "waiting" | "loaded";
    }>();
    expectTypeOf(snapshot.value).toEqualTypeOf<{
      readonly first: null | number;
      readonly second: null | string;
    }>();
    if (snapshot.first.state === "empty") {
      expectTypeOf(snapshot.first.value).toEqualTypeOf<null>();
      expectTypeOf(snapshot.first.actions.fill).toEqualTypeOf<() => void>();
    }
    if (snapshot.second.state === "waiting") {
      expectTypeOf(snapshot.second.actions.load).toEqualTypeOf<() => void>();
    }
    expectTypeOf(combined.actions.first.empty.fill).toEqualTypeOf<() => void>();
    expectTypeOf(combined.actions.second.waiting.load).toEqualTypeOf<() => void>();
    combined.attach((initial) => {
      expectTypeOf(initial.actions.first).toEqualTypeOf<{ fill: () => void } | NoActions>();
      return () => {};
    });

    // @ts-expect-error state is reserved for the combined state record
    combine({ state: first });
    // @ts-expect-error value is reserved for the combined value record
    combine({ value: first });
    // @ts-expect-error actions is reserved for the combined actions record
    combine({ actions: first });
  });
  it("keeps snapshot extra fields in snapshots, users, and state scopes", () => {
    type Values = { editing: { text: string }; saved: { text: string } };
    type Extra = { readonly revision: number; readonly past: readonly string[] };
    const definition = defineMachine<Values, Extra>()({
      initial: { state: "editing", value: { text: "" }, revision: 0, past: [] },
      states: {
        editing: {
          transitions: {
            type: (curr, text: string): Snapshot<Values, Extra> => {
              expectTypeOf(curr.revision).toEqualTypeOf<number>();
              expectTypeOf(curr.past).toEqualTypeOf<readonly string[]>();
              return {
                state: "editing",
                value: { text },
                revision: curr.revision + 1,
                past: [...curr.past, curr.value.text],
              };
            },
            save: (curr): Snapshot<Values, Extra> => ({
              ...curr,
              state: "saved",
              value: curr.value,
            }),
          },
        },
        saved: { transitions: {} },
      },
    });
    const machine = definition.spawn();

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<Values, Extra>>();
    expectTypeOf(definition.initial).toEqualTypeOf<Snapshot<Values, Extra>>();

    machine.attach((initial) => {
      expectTypeOf(initial.revision).toEqualTypeOf<number>();
      if (initial.state === "editing") {
        expectTypeOf(initial.value).toEqualTypeOf<{ text: string }>();
        expectTypeOf(initial.actions.type).parameter(0).toEqualTypeOf<string>();
      }
      return (snapshot) => {
        expectTypeOf(snapshot.past).toEqualTypeOf<readonly string[]>();
      };
    });

    machine.attach(
      whenAny(["editing", "saved"], (snapshot) => {
        expectTypeOf(snapshot.revision).toEqualTypeOf<number>();
        if (snapshot.state === "editing") {
          expectTypeOf(snapshot.actions.type).parameter(0).toEqualTypeOf<string>();
        }
      }),
    );

    const combined = combine({ machine, again: machine });
    expectTypeOf(combined.getSnapshot().state.machine).toEqualTypeOf<"editing" | "saved">();
    expectTypeOf(combined.getSnapshot().machine.past).toEqualTypeOf<readonly string[]>();
    expectTypeOf(combined.getSnapshot().machine.revision).toEqualTypeOf<number>();

    // @ts-expect-error spawn initial must carry the extra fields
    definition.spawn({ state: "saved", value: { text: "hi" } });

    machine.actions.editing.type("hello");
    expect(machine.getSnapshot()).toEqual({
      state: "editing",
      value: { text: "hello" },
      revision: 1,
      past: [""],
    });
  });

  it("resolves nested combined actions and keeps ordinary object-state actions", () => {
    type Values = { a: number; b: number };
    const definition = defineMachine<Values>()({
      initial: { state: "a", value: 1 },
      states: {
        a: { transitions: { next: (): Snapshot<Values> => ({ state: "b", value: 2 }) } },
        b: { transitions: { next: (): Snapshot<Values> => ({ state: "a", value: 1 }) } },
      },
    });
    const outer = combine({ inner: combine({ first: definition.spawn() }) });
    outer.attach((initial) => {
      expectTypeOf(initial.actions.inner.first).toEqualTypeOf<{ next: () => void }>();
      return () => {};
    });
    expectTypeOf(outer.actions.inner.first.a.next).toEqualTypeOf<() => void>();

    const ordinary: Machine<{ state: { mode: "a" }; value: number }, { mode: { a: () => void } }> =
      {
        actions: { mode: { a: () => {} } },
        getSnapshot: () => ({ state: { mode: "a" }, value: 1 }),
        attach: () => () => {},
      };
    ordinary.attach((initial) => {
      expectTypeOf(initial.actions.mode.a).toEqualTypeOf<() => void>();
      return () => {};
    });

    const sym = Symbol("sym");
    const withSymbol = combine({ [sym]: definition.spawn(), plain: definition.spawn() });
    expectTypeOf<keyof ReturnType<typeof withSymbol.getSnapshot>>().toEqualTypeOf<
      "state" | "value" | "plain"
    >();
  });

  it("names the combine result type with CombinedOf", () => {
    type DocValues = { editing: { text: string }; saved: { text: string } };
    type ViewValues = { list: null; detail: number };
    const doc = defineMachine<DocValues>()({
      initial: { state: "editing", value: { text: "" } },
      states: {
        editing: {
          transitions: {
            save: (curr): Snapshot<DocValues> => ({ state: "saved", value: curr.value }),
          },
        },
        saved: { transitions: {} },
      },
    }).spawn();
    const view = defineMachine<ViewValues>()({
      initial: { state: "list", value: null },
      states: {
        list: {
          transitions: {
            open: (_curr, id: number): Snapshot<ViewValues> => ({ state: "detail", value: id }),
          },
        },
        detail: { transitions: {} },
      },
    }).spawn();

    type App = CombinedOf<{ doc: typeof doc; view: typeof view }>;
    const app: App = combine({ doc, view });
    const roundTripped: ReturnType<typeof combine<{ doc: typeof doc; view: typeof view }>> = app;
    expectTypeOf(app).toEqualTypeOf<App>();
    expectTypeOf(roundTripped).toEqualTypeOf<App>();

    const snapshot = app.getSnapshot();
    expectTypeOf(snapshot.state).toEqualTypeOf<{
      readonly doc: "editing" | "saved";
      readonly view: "list" | "detail";
    }>();
    if (snapshot.doc.state === "editing") {
      expectTypeOf(snapshot.doc.value).toEqualTypeOf<{ text: string }>();
      expectTypeOf(snapshot.doc.actions.save).toEqualTypeOf<() => void>();
    }
    if (snapshot.view.state === "list") {
      expectTypeOf(snapshot.view.value).toEqualTypeOf<null>();
      expectTypeOf(snapshot.view.actions.open).parameter(0).toEqualTypeOf<number>();
    }
    expectTypeOf(app.actions.doc.editing.save).toEqualTypeOf<() => void>();
    expectTypeOf(app.actions.view.list.open).parameter(0).toEqualTypeOf<number>();
    app.attach((initial) => {
      expectTypeOf(initial.actions.doc).toEqualTypeOf<{ save: () => void } | NoActions>();
      expectTypeOf(initial.actions.view).toEqualTypeOf<
        { open: (id: number) => void } | NoActions
      >();
      return () => {};
    });
  });
});
