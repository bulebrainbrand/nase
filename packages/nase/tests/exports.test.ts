import { describe, expect, it } from "vite-plus/test";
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
      transitions: {
        idle: {
          increment: (curr, amount: number) => ({
            state: "idle",
            value: { count: curr.value.count + amount },
          }),
        },
      },
    });
    const machine = definition.spawn();
    machine.actions.idle.increment(2);
    expect(machine.getSnapshot()).toEqual({ state: "idle", value: { count: 2 } });

    const created = naseDev.createMachine<Values>()({
      initial: { state: "idle", value: { count: 1 } },
      transitions: { idle: {} },
    });
    expect(created.getSnapshot()).toEqual({ state: "idle", value: { count: 1 } });
  });
});

describe("strict wrong-state actions", () => {
  type DocValues = {
    editing: { text: string };
    saved: { text: string };
  };

  const docDefinition: nase.MachineDefinition<DocValues, nase.TransitionsByState<DocValues>> = {
    initial: { state: "editing", value: { text: "" } },
    transitions: {
      editing: {
        save: (curr) => ({
          state: "saved",
          value: curr.value,
        }),
      },
      saved: {},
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
