import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { combine } from "../src/combine";
import { defineMachine, type Snapshot } from "../src/machine";

describe("types", () => {
  it("infers a direct definition", () => {
    const direct = defineMachine({
      initial: { state: "idle" as const, value: 0 },
      transitions: {
        add: (curr, amount: number) => ({
          state: curr.state,
          value: curr.value + amount,
        }),
      },
    });
    const machine = direct.spawn();

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<"idle", number>>();
    expectTypeOf(machine.actions.add).parameter(0).toEqualTypeOf<number>();
    expectTypeOf(machine.actions.add).returns.toEqualTypeOf<void>();

    machine.actions.add(2);

    expect(machine.getSnapshot().value).toBe(2);
  });

  it("infers state, value and action arguments from a typed definition", () => {
    type State = "idle" | "pending" | "success";
    type Value = { url: string | null; data: unknown };
    const definition = defineMachine<State, Value>()({
      initial: { state: "idle", value: { url: null, data: null } },
      transitions: {
        fetch: (curr, url: string) => ({
          state: "pending" as const,
          value: { ...curr.value, url },
        }),
        succeed: (curr, data: unknown) => ({
          state: "success" as const,
          value: { ...curr.value, data },
        }),
      },
    });
    const machine = definition.spawn();

    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<Snapshot<State, Value>>();
    expectTypeOf(machine.actions.fetch).parameter(0).toEqualTypeOf<string>();
    expectTypeOf(machine.actions.succeed).parameter(0).toEqualTypeOf<unknown>();
    expectTypeOf(machine.actions).toEqualTypeOf<{
      fetch: (url: string) => void;
      succeed: (data: unknown) => void;
    }>();
  });

  it("infers combined state and value tuples", () => {
    type FirstState = "a" | "b";
    type SecondState = "x" | "y";
    const first = defineMachine<FirstState, number>()({
      initial: { state: "a", value: 1 },
      transitions: {
        next: (curr) => ({ state: curr.state === "a" ? "b" : "a", value: curr.value + 1 }),
      },
    }).spawn();
    const second = defineMachine<SecondState, string>()({
      initial: { state: "x", value: "one" },
      transitions: {
        next: (curr) => ({ state: curr.state === "x" ? "y" : "x", value: `${curr.value}!` }),
      },
    }).spawn();
    const combined = combine(first, second);

    expectTypeOf(combined.getSnapshot().state).toEqualTypeOf<readonly [FirstState, SecondState]>();
    expectTypeOf(combined.getSnapshot().value).toEqualTypeOf<readonly [number, string]>();
    expectTypeOf(combined.actions).toEqualTypeOf<Record<string, never>>();
  });
});
