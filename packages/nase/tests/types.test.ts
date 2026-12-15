import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { combine } from "../src/combine";
import { defineMachine, type Snapshot } from "../src/machine";

describe("types", () => {
  it("infers action arguments and snapshots from a state value map", () => {
    type Values = { idle: number; ready: number };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: 0 },
      transitions: {
        add: (curr, amount: number): Snapshot<Values> => ({
          state: curr.state,
          value: curr.value + amount,
        }),
        ready: (curr): Snapshot<Values> => ({ state: "ready", value: curr.value }),
      },
    });
    const machine = definition.spawn();

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<Values>>();
    expectTypeOf(machine.actions.add).parameter(0).toEqualTypeOf<number>();
    expectTypeOf(machine.actions.add).returns.toEqualTypeOf<void>();

    machine.actions.add(2);

    expect(machine.getSnapshot().value).toBe(2);
  });

  it("narrows the value from the state in transition and user snapshots", () => {
    type Data = { title: string };
    type Values = {
      idle: null;
      pending: { url: string };
      success: Data;
      failed: Error;
    };
    const definition = defineMachine<Values>()({
      initial: { state: "idle", value: null },
      transitions: {
        fetch: (_curr, url: string): Snapshot<Values> => ({
          state: "pending",
          value: { url },
        }),
        succeed: (_curr, data: Data): Snapshot<Values> => ({ state: "success", value: data }),
        fail: (_curr, error: Error): Snapshot<Values> => ({ state: "failed", value: error }),
        retry: (curr): Snapshot<Values> =>
          curr.state === "pending" ? { state: "pending", value: { url: curr.value.url } } : curr,
      },
    });
    const machine = definition.spawn();

    machine.attach((initial, actions) => {
      expect(initial.value).toBeNull();
      actions.fetch("/article");
      return (snapshot) => {
        if (snapshot.state === "pending") {
          expectTypeOf(snapshot.value).toEqualTypeOf<{ url: string }>();
        }
        if (snapshot.state === "success") {
          expectTypeOf(snapshot.value).toEqualTypeOf<Data>();
        }
      };
    });

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<Values>>();
  });

  it("preserves source state and value correlations through combine", () => {
    type FirstValues = { empty: null; full: number };
    type SecondValues = { waiting: null; loaded: string };
    const first = defineMachine<FirstValues>()({
      initial: { state: "empty", value: null },
      transitions: {
        fill: (): Snapshot<FirstValues> => ({ state: "full", value: 1 }),
      },
    }).spawn();
    const second = defineMachine<SecondValues>()({
      initial: { state: "waiting", value: null },
      transitions: {
        load: (): Snapshot<SecondValues> => ({ state: "loaded", value: "one" }),
      },
    }).spawn();
    const combined = combine(first, second);
    const snapshot = combined.getSnapshot();

    expectTypeOf(snapshot).toEqualTypeOf<
      | { readonly state: readonly ["empty", "waiting"]; readonly value: readonly [null, null] }
      | { readonly state: readonly ["empty", "loaded"]; readonly value: readonly [null, string] }
      | { readonly state: readonly ["full", "waiting"]; readonly value: readonly [number, null] }
      | { readonly state: readonly ["full", "loaded"]; readonly value: readonly [number, string] }
    >();
    expectTypeOf(combined.actions).toEqualTypeOf<Record<string, never>>();
  });
});
