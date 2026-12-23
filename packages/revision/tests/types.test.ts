import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { defineMachine, type Snapshot } from "nase";
import {
  defineRevisionMachineFrom,
  type RevisionExtra,
  type RevisionMachineFactory,
  type RevisionSnapshot,
} from "../src/index";

type DocValues = {
  editing: { text: string };
  saved: { text: string };
  closed: void;
};

const doc = defineMachine<DocValues>()({
  initial: { state: "editing", value: { text: "" } },
  states: {
    editing: {
      transitions: {
        input: (_curr, text: string) => ({ state: "editing", value: { text } }),
        save: (curr) => ({ state: "saved", value: curr.value }),
      },
    },
    saved: {
      transitions: {
        edit: (curr) => ({ state: "editing", value: curr.value }),
      },
    },
    closed: {
      transitions: {},
    },
  },
});

const revision = defineRevisionMachineFrom(doc);

describe("revision types", () => {
  it("is a plain MachineFactory with history in Extra", () => {
    expectTypeOf(revision.initial).toEqualTypeOf<Snapshot<DocValues, RevisionExtra<DocValues>>>();
    const machine = revision.spawn();
    expectTypeOf(machine.getSnapshot()).toEqualTypeOf<RevisionSnapshot<DocValues>>();
    expectTypeOf(machine.getSnapshot().past).toEqualTypeOf<readonly Snapshot<DocValues>[]>();
    expectTypeOf(machine.actions.editing.input).toEqualTypeOf<(text: string) => void>();
    expectTypeOf(machine.actions.editing.undo).toEqualTypeOf<() => void>();
    expectTypeOf(machine.actions.closed.redo).toEqualTypeOf<() => void>();
    expect(machine.getSnapshot().past).toEqual([]);
  });

  it("rejects spawn without history and wrong-state actions at type level", () => {
    const check = () => {
      // @ts-expect-error spawn requires past/future
      revision.spawn({ state: "editing", value: { text: "" } });
      const machine = revision.spawn();
      // @ts-expect-error edit is not an editing action
      machine.actions.editing.edit();
      // @ts-expect-error input requires a string
      machine.actions.editing.input(1);
    };
    expectTypeOf(check).toBeFunction();
  });

  it("merges source Extra and rejects past/future collisions", () => {
    type Extra = { readonly revision: number };
    const extraDoc = defineMachine<DocValues, Extra>()({
      initial: { state: "editing", value: { text: "" }, revision: 0 },
      states: {
        editing: {
          transitions: {
            input: (curr, text: string) => ({
              state: "editing",
              value: { text },
              revision: curr.revision + 1,
            }),
            save: (curr) => ({ ...curr, state: "saved" }),
          },
        },
        saved: {
          transitions: {
            edit: (curr) => ({ ...curr, state: "editing" }),
          },
        },
        closed: {
          transitions: {},
        },
      },
    });
    const extraRevision = defineRevisionMachineFrom(extraDoc);
    const machine = extraRevision.spawn();
    expectTypeOf(machine.getSnapshot().revision).toEqualTypeOf<number>();
    expectTypeOf(machine.getSnapshot().past).toEqualTypeOf<readonly Snapshot<DocValues>[]>();
    expect(machine.getSnapshot().revision).toBe(0);

    const collisions = () => {
      const bad = defineMachine<DocValues, { readonly past: number }>()({
        initial: { state: "editing", value: { text: "" }, past: 0 },
        states: {
          editing: { transitions: {} },
          saved: { transitions: {} },
          closed: { transitions: {} },
        },
      });
      // @ts-expect-error Extra already has past
      defineRevisionMachineFrom(bad);
      // @ts-expect-error revision of revision is rejected
      defineRevisionMachineFrom(revision);
      // @ts-expect-error revision of revision with Extra is rejected
      defineRevisionMachineFrom(extraRevision);
    };
    expectTypeOf(collisions).toBeFunction();
  });

  it("rejects undo/redo transitions at type level", () => {
    const collisions = () => {
      const undoDoc = defineMachine<DocValues>()({
        initial: { state: "editing", value: { text: "" } },
        states: {
          editing: { transitions: { undo: (curr) => curr } },
          saved: { transitions: {} },
          closed: { transitions: {} },
        },
      });
      // @ts-expect-error editing already has an undo transition
      defineRevisionMachineFrom(undoDoc);
      const redoDoc = defineMachine<DocValues>()({
        initial: { state: "editing", value: { text: "" } },
        states: {
          editing: { transitions: {} },
          saved: { transitions: {} },
          closed: { transitions: { redo: (curr) => curr } },
        },
      });
      // @ts-expect-error closed already has a redo transition
      defineRevisionMachineFrom(redoDoc);
    };
    expectTypeOf(collisions).toBeFunction();
  });

  it("exposes RevisionMachineFactory as the return type", () => {
    type Factory = ReturnType<typeof defineRevisionMachineFrom<DocValues, never>>;
    expectTypeOf<Factory>().toMatchTypeOf<RevisionMachineFactory<DocValues, never>>();
  });
});
