import { describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import * as nase from "../src/index";
import * as naseDev from "../src/index.dev";

describe("public exports", () => {
  it("exposes only the core API", () => {
    expect(Object.keys(nase).sort()).toEqual([
      "combine",
      "createMachine",
      "defineMachine",
      "when",
      "whenAny",
    ]);
  });

  it("exposes the same core API from the development entry", () => {
    expect(Object.keys(naseDev).sort()).toEqual(Object.keys(nase).sort());
  });

  it("creates machines from the development entry", () => {
    type Values = { idle: { count: number } };
    const definition = naseDev.defineMachine<Values>()({
      initial: { state: "idle", value: { count: 0 } },
      states: {
        idle: {
          transitions: {
            increment: (curr, amount: number) => ({
              state: "idle",
              value: { count: curr.value.count + amount },
            }),
          },
        },
      },
    });
    const machine = definition.spawn();
    machine.actions.idle.increment(2);
    expect(machine.getSnapshot()).toEqual({ state: "idle", value: { count: 2 } });

    const created = naseDev.createMachine<Values>()({
      initial: { state: "idle", value: { count: 1 } },
      states: {
        idle: {
          transitions: {},
        },
      },
    });
    expect(created.getSnapshot()).toEqual({ state: "idle", value: { count: 1 } });
  });
});

describe("strict wrong-state actions", () => {
  type DocValues = {
    editing: { text: string };
    saved: { text: string };
  };

  const docDefinition: nase.MachineDefinition<DocValues, nase.StatesByState<DocValues>> = {
    initial: { state: "editing", value: { text: "" } },
    states: {
      editing: {
        transitions: {
          save: (curr) => ({
            state: "saved",
            value: curr.value,
          }),
        },
      },
      saved: {
        transitions: {},
      },
    },
  };

  it("throws from the development entry with the action and both states", () => {
    const definition = naseDev.defineMachine<DocValues>()(docDefinition);
    const machine = definition.spawn();
    machine.actions.editing.save();
    expect(machine.getSnapshot().state).toBe("saved");
    expect(() => machine.actions.editing.save()).toThrowError(
      'action "save" called in state "saved", expected "editing"',
    );
    expect(machine.getSnapshot().state).toBe("saved");
  });

  it("throws for createMachine forms and spawn with an initial snapshot", () => {
    const curried = naseDev.createMachine<DocValues>()(docDefinition, {
      state: "saved",
      value: { text: "done" },
    });
    expect(() => curried.actions.editing.save()).toThrowError(
      'action "save" called in state "saved", expected "editing"',
    );

    const direct = naseDev.createMachine(docDefinition);
    direct.actions.editing.save();
    expect(() => direct.actions.editing.save()).toThrowError(
      'action "save" called in state "saved", expected "editing"',
    );

    const definition = naseDev.defineMachine(docDefinition);
    const restored = definition.spawn({ state: "saved", value: { text: "done" } });
    expect(() => restored.actions.editing.save()).toThrowError(
      'action "save" called in state "saved", expected "editing"',
    );
  });

  it("silently ignores wrong-state actions from the production entry", () => {
    const machine = nase.createMachine<DocValues>()(docDefinition);
    machine.actions.editing.save();
    expect(() => machine.actions.editing.save()).not.toThrow();
    expect(machine.getSnapshot()).toEqual({ state: "saved", value: { text: "" } });
  });
});

describe("strict state asserts", () => {
  type DocValues = {
    editing: { text: string };
    saved: { text: string };
  };

  const assertSpy = vi.fn((snapshot: { state: "saved"; value: { text: string } }) => {
    if (snapshot.value.text.length === 0) {
      throw new Error("saved text must not be empty");
    }
  });

  const docDefinition = {
    initial: { state: "editing", value: { text: "" } },
    states: {
      editing: {
        assert: (snapshot) => {
          expectTypeOf(snapshot.state).toEqualTypeOf<"editing">();
          expectTypeOf(snapshot.value).toEqualTypeOf<{ text: string }>();
          if (snapshot.value.text.length > 3) {
            throw new Error("editing text is too long");
          }
        },
        transitions: {
          type: (_curr, text: string) => ({ state: "editing", value: { text } }),
          save: (curr) => ({ state: "saved", value: curr.value }),
        },
      },
      saved: {
        assert: assertSpy,
        transitions: {},
      },
    },
  } satisfies nase.MachineDefinition<DocValues, nase.StatesByState<DocValues>>;

  it("throws on assert violation and keeps the current state without notifying", async () => {
    const machine = naseDev.defineMachine<DocValues>()(docDefinition).spawn();
    const seen: string[] = [];
    machine.attach(() => (snapshot) => {
      seen.push(snapshot.state);
    });
    const notified = seen.length;

    expect(() => machine.actions.editing.save()).toThrowError("saved text must not be empty");
    expect(machine.getSnapshot()).toEqual({ state: "editing", value: { text: "" } });

    expect(() => machine.actions.editing.type("abcd")).toThrowError("editing text is too long");
    expect(machine.getSnapshot()).toEqual({ state: "editing", value: { text: "" } });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toHaveLength(notified);

    machine.actions.editing.type("hi");
    machine.actions.editing.save();
    expect(machine.getSnapshot()).toEqual({ state: "saved", value: { text: "hi" } });
  });

  it("throws when the initial snapshot violates an assert", () => {
    const invalidInitial = {
      ...docDefinition,
      initial: { state: "saved", value: { text: "" } },
    } satisfies nase.MachineDefinition<DocValues, nase.StatesByState<DocValues>>;
    expect(() => naseDev.defineMachine<DocValues>()(invalidInitial).spawn()).toThrowError(
      "saved text must not be empty",
    );

    const definition = naseDev.defineMachine<DocValues>()(docDefinition);
    expect(Object.keys(definition.states)).toEqual(["editing", "saved"]);
    expect(() => definition.spawn({ state: "saved", value: { text: "" } })).toThrowError(
      "saved text must not be empty",
    );
    expect(() =>
      naseDev.createMachine<DocValues>()(docDefinition, { state: "saved", value: { text: "" } }),
    ).toThrowError("saved text must not be empty");
  });

  it("does not call asserts from the production entry", () => {
    assertSpy.mockClear();
    const machine = nase.createMachine<DocValues>()(docDefinition, {
      state: "saved",
      value: { text: "" },
    });
    expect(machine.getSnapshot()).toEqual({ state: "saved", value: { text: "" } });

    const editing = nase.createMachine<DocValues>()(docDefinition);
    editing.actions.editing.type("abcd");
    editing.actions.editing.save();
    expect(editing.getSnapshot()).toEqual({ state: "saved", value: { text: "abcd" } });
    expect(assertSpy).not.toHaveBeenCalled();
  });
  it("passes snapshot extra fields to asserts in the development entry", () => {
    type Extra = { readonly revision: number };
    const definition = naseDev.defineMachine<DocValues, Extra>()({
      initial: { state: "editing", value: { text: "" }, revision: 0 },
      states: {
        editing: {
          transitions: {
            save: (curr) => ({ ...curr, state: "saved", value: curr.value }),
          },
        },
        saved: {
          assert: (snapshot) => {
            expectTypeOf(snapshot.revision).toEqualTypeOf<number>();
            if (snapshot.revision < 0) {
              throw new Error("revision must not be negative");
            }
          },
          transitions: {},
        },
      },
    });

    expect(() =>
      definition.spawn({ state: "saved", value: { text: "hi" }, revision: -1 }),
    ).toThrowError("revision must not be negative");
    expect(definition.spawn().getSnapshot().revision).toBe(0);
  });
});
