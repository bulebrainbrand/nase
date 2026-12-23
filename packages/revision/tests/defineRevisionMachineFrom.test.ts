import { describe, expect, it } from "vite-plus/test";
import { createMachine, defineMachine, when } from "nase";
import { defineRevisionMachineFrom } from "../src/index";

type DocValues = {
  editing: { text: string };
  saved: { text: string };
  closed: void;
};

const assertEditing = (snap: { value: { text: string } }) => {
  if (snap.value.text.length > 10) throw new Error("too long");
};

const createDoc = () =>
  defineMachine<DocValues>()({
    initial: { state: "editing", value: { text: "" } },
    states: {
      editing: {
        assert: assertEditing,
        transitions: {
          input: (_curr, text: string) => ({ state: "editing", value: { text } }),
          touch: (curr) => curr,
          save: (curr) => ({ state: "saved", value: curr.value }),
          close: () => ({ state: "closed" }),
        },
      },
      saved: {
        transitions: {
          edit: (curr) => ({ state: "editing", value: curr.value }),
          close: () => ({ state: "closed" }),
        },
      },
      closed: {
        transitions: {
          reopen: () => ({ state: "editing", value: { text: "" } }),
        },
      },
    },
  });

describe("defineRevisionMachineFrom", () => {
  it("returns a machine factory with empty history in initial", () => {
    const revision = defineRevisionMachineFrom(createDoc());
    expect(revision.initial).toEqual({
      state: "editing",
      value: { text: "" },
      past: [],
      future: [],
    });
    expect(typeof revision.states.editing.transitions.undo).toBe("function");
    expect(typeof revision.states.closed.transitions.redo).toBe("function");
  });

  it("lifts assert from the source definition", () => {
    const doc = createDoc();
    const revision = defineRevisionMachineFrom(doc);
    expect(revision.states.editing.assert).toBe(assertEditing);
    expect(revision.states.saved.assert).toBeUndefined();
  });

  it("pushes history and undoes/redoes within a state", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.input("ab");
    expect(machine.getSnapshot().past).toEqual([
      { state: "editing", value: { text: "" } },
      { state: "editing", value: { text: "a" } },
    ]);
    machine.actions.editing.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "editing",
      value: { text: "a" },
      future: [{ state: "editing", value: { text: "ab" } }],
    });
    machine.actions.editing.redo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "editing",
      value: { text: "ab" },
      future: [],
    });
    expect(machine.getSnapshot().past).toHaveLength(2);
    machine.actions.editing.input("abc");
    machine.actions.editing.undo();
    expect(machine.getSnapshot().past).toEqual([
      { state: "editing", value: { text: "" } },
      { state: "editing", value: { text: "a" } },
    ]);
  });

  it("undoes across states including void states", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.save();
    machine.actions.saved.close();
    expect(machine.getSnapshot().state).toBe("closed");
    expect("value" in machine.getSnapshot()).toBe(false);
    machine.actions.closed.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "saved",
      value: { text: "a" },
    });
    machine.actions.saved.undo();
    expect(machine.getSnapshot().state).toBe("editing");
    machine.actions.editing.redo();
    machine.actions.saved.redo();
    expect(machine.getSnapshot().state).toBe("closed");
    expect("value" in machine.getSnapshot()).toBe(false);
  });

  it("clears future on a new transition", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.undo();
    expect(machine.getSnapshot().future).toHaveLength(1);
    machine.actions.editing.input("b");
    expect(machine.getSnapshot().future).toEqual([]);
    machine.actions.editing.redo();
    expect(machine.getSnapshot().value).toEqual({ text: "b" });
  });

  it("does not push no-op transitions", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    machine.actions.editing.touch();
    expect(machine.getSnapshot().past).toEqual([]);
    machine.actions.editing.input("a");
    machine.actions.editing.undo();
    machine.actions.editing.touch();
    expect(machine.getSnapshot().future).toHaveLength(1);
    machine.actions.editing.redo();
    expect(machine.getSnapshot().value).toEqual({ text: "a" });
  });

  it("treats empty undo and redo as no-ops", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    const before = machine.getSnapshot();
    machine.actions.editing.undo();
    machine.actions.editing.redo();
    expect(machine.getSnapshot()).toBe(before);
  });

  it("caps past at limit dropping the oldest entries", () => {
    const machine = defineRevisionMachineFrom(createDoc(), { limit: 2 }).spawn();
    machine.actions.editing.input("1");
    machine.actions.editing.input("12");
    machine.actions.editing.input("123");
    expect(machine.getSnapshot().past).toEqual([
      { state: "editing", value: { text: "1" } },
      { state: "editing", value: { text: "12" } },
    ]);
    machine.actions.editing.undo();
    machine.actions.editing.undo();
    expect(machine.getSnapshot().value).toEqual({ text: "1" });
    machine.actions.editing.undo();
    expect(machine.getSnapshot().value).toEqual({ text: "1" });
  });

  it("pushes nothing when limit is 0", () => {
    const machine = defineRevisionMachineFrom(createDoc(), { limit: 0 }).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.input("ab");
    expect(machine.getSnapshot()).toMatchObject({ value: { text: "ab" }, past: [] });
    machine.actions.editing.undo();
    expect(machine.getSnapshot().value).toEqual({ text: "ab" });
  });

  it("throws for limits that are not non-negative integers", () => {
    for (const limit of [-1, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
      expect(() => defineRevisionMachineFrom(createDoc(), { limit })).toThrow(
        `limit must be a non-negative integer, got ${limit}`,
      );
    }
  });

  it("caps past at limit on redo after spawning with excess history", () => {
    const machine = defineRevisionMachineFrom(createDoc(), { limit: 2 }).spawn({
      state: "editing",
      value: { text: "c" },
      past: [
        { state: "editing", value: { text: "a" } },
        { state: "editing", value: { text: "b" } },
        { state: "editing", value: { text: "bc" } },
      ],
      future: [{ state: "editing", value: { text: "d" } }],
    });
    machine.actions.editing.redo();
    expect(machine.getSnapshot()).toMatchObject({ value: { text: "d" } });
    expect(machine.getSnapshot().past).toEqual([
      { state: "editing", value: { text: "bc" } },
      { state: "editing", value: { text: "c" } },
    ]);
  });

  it("pushes transitions returning a new value object with the same content", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.input("a");
    expect(machine.getSnapshot().past).toHaveLength(2);
  });

  it("pushes void-state transitions returning a value through a cast", () => {
    const doc = defineMachine<DocValues>()({
      initial: { state: "closed" },
      states: {
        editing: { transitions: {} },
        saved: { transitions: {} },
        closed: {
          transitions: {
            stay: () => ({ state: "closed", value: { text: "x" } }) as never,
          },
        },
      },
    });
    const machine = defineRevisionMachineFrom(doc).spawn();
    machine.actions.closed.stay();
    expect(machine.getSnapshot().past).toEqual([{ state: "closed" }]);
  });

  it("defaults limit to 100", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    for (let i = 1; i <= 101; i++) {
      machine.actions.editing.input(String(i));
    }
    expect(machine.getSnapshot().past).toHaveLength(100);
    expect(machine.getSnapshot().past[0]).toEqual({
      state: "editing",
      value: { text: "1" },
    });
  });

  it("spawns from a snapshot with history", () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn({
      state: "saved",
      value: { text: "hi" },
      past: [{ state: "editing", value: { text: "h" } }],
      future: [{ state: "closed" }],
    });
    machine.actions.saved.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "editing",
      value: { text: "h" },
    });
    machine.actions.editing.redo();
    machine.actions.saved.redo();
    expect(machine.getSnapshot().state).toBe("closed");
  });

  it("works through createMachine", () => {
    const machine = createMachine(defineRevisionMachineFrom(createDoc()));
    machine.actions.editing.input("z");
    machine.actions.editing.undo();
    expect(machine.getSnapshot().value).toEqual({ text: "" });
  });

  it("throws when a state already has an undo transition", () => {
    const doc = defineMachine<DocValues>()({
      initial: { state: "editing", value: { text: "" } },
      states: {
        editing: { transitions: { undo: (curr) => curr } },
        saved: { transitions: {} },
        closed: { transitions: {} },
      },
    });
    expect(() => defineRevisionMachineFrom(doc as never)).toThrow(
      'state "editing" already has an undo/redo transition',
    );
  });

  it("throws when a state already has a redo transition", () => {
    const doc = defineMachine<DocValues>()({
      initial: { state: "editing", value: { text: "" } },
      states: {
        editing: { transitions: {} },
        saved: { transitions: { redo: (curr) => curr } },
        closed: { transitions: {} },
      },
    });
    expect(() => defineRevisionMachineFrom(doc as never)).toThrow(
      'state "saved" already has an undo/redo transition',
    );
  });
});

type DocExtra = { readonly revision: number; readonly dirty: boolean };

const createExtraDoc = () =>
  defineMachine<DocValues, DocExtra>()({
    initial: {
      state: "editing",
      value: { text: "" },
      revision: 0,
      dirty: false,
    },
    states: {
      editing: {
        transitions: {
          input: (curr, text: string) => ({
            state: "editing",
            value: { text },
            revision: curr.revision + 1,
            dirty: true,
          }),
          touch: (curr) => ({ ...curr, revision: curr.revision + 1 }),
          save: (curr) => ({ ...curr, state: "saved", dirty: false }),
          close: ({ value: _value, ...rest }) => ({ ...rest, state: "closed" }),
        },
      },
      saved: {
        transitions: {
          edit: (curr) => ({ ...curr, state: "editing" }),
          close: ({ value: _value, ...rest }) => ({ ...rest, state: "closed" }),
        },
      },
      closed: {
        transitions: {
          reopen: (curr) => ({
            ...curr,
            state: "editing",
            value: { text: "" },
          }),
        },
      },
    },
  });

describe("defineRevisionMachineFrom with Extra", () => {
  it("merges source Extra and does not rewind it on undo/redo", () => {
    const machine = defineRevisionMachineFrom(createExtraDoc()).spawn();
    machine.actions.editing.input("a");
    expect(machine.getSnapshot()).toMatchObject({ revision: 1, dirty: true });
    expect(machine.getSnapshot().past).toEqual([{ state: "editing", value: { text: "" } }]);
    machine.actions.editing.undo();
    expect(machine.getSnapshot()).toMatchObject({
      value: { text: "" },
      revision: 1,
      dirty: true,
    });
    machine.actions.editing.redo();
    expect(machine.getSnapshot()).toMatchObject({
      value: { text: "a" },
      revision: 1,
    });
  });

  it("keeps history through spread-curr transitions", () => {
    const machine = defineRevisionMachineFrom(createExtraDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.save();
    expect(machine.getSnapshot()).toMatchObject({
      state: "saved",
      dirty: false,
    });
    expect(machine.getSnapshot().past).toHaveLength(2);
    machine.actions.saved.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "editing",
      dirty: false,
    });
  });

  it("does not push Extra-only changes or clear future for them", () => {
    const machine = defineRevisionMachineFrom(createExtraDoc()).spawn();
    machine.actions.editing.touch();
    expect(machine.getSnapshot()).toMatchObject({ revision: 1, past: [] });
    machine.actions.editing.input("a");
    machine.actions.editing.undo();
    expect(machine.getSnapshot().future).toHaveLength(1);
    machine.actions.editing.touch();
    expect(machine.getSnapshot().future).toHaveLength(1);
    machine.actions.editing.redo();
    expect(machine.getSnapshot()).toMatchObject({
      value: { text: "a" },
      revision: 3,
    });
  });

  it("preserves Extra when undoing into a void state", () => {
    const machine = defineRevisionMachineFrom(createExtraDoc()).spawn();
    machine.actions.editing.input("a");
    machine.actions.editing.close();
    expect(machine.getSnapshot()).toMatchObject({ state: "closed", revision: 1 });
    expect("value" in machine.getSnapshot()).toBe(false);
    machine.actions.closed.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "editing",
      value: { text: "a" },
      revision: 1,
    });
    machine.actions.editing.redo();
    expect(machine.getSnapshot().state).toBe("closed");
    expect("value" in machine.getSnapshot()).toBe(false);
  });
});

describe("defineRevisionMachineFrom with reserved keys", () => {
  it("keeps a __proto__ state and its actions", () => {
    type Values = {
      ["__proto__"]: { count: number };
      normal: void;
    };
    const doc = defineMachine<Values>()({
      initial: { state: "__proto__", value: { count: 0 } },
      states: {
        ["__proto__"]: {
          transitions: {
            increment: (curr) => ({
              state: "__proto__",
              value: { count: curr.value.count + 1 },
            }),
            leave: () => ({ state: "normal" }),
          },
        },
        normal: {
          transitions: {
            back: () => ({ state: "__proto__", value: { count: 0 } }),
          },
        },
      },
    });
    const revision = defineRevisionMachineFrom(doc);
    expect(Object.keys(revision.states)).toContain("__proto__");
    const machine = revision.spawn();
    machine.actions["__proto__"].increment();
    expect(machine.getSnapshot()).toMatchObject({
      state: "__proto__",
      value: { count: 1 },
      past: [{ state: "__proto__", value: { count: 0 } }],
    });
    machine.actions["__proto__"].leave();
    expect(machine.getSnapshot().state).toBe("normal");
    machine.actions.normal.undo();
    expect(machine.getSnapshot()).toMatchObject({
      state: "__proto__",
      value: { count: 1 },
    });
    machine.actions["__proto__"].undo();
    expect(machine.getSnapshot()).toMatchObject({ value: { count: 0 } });
  });

  it("keeps a __proto__ transition", () => {
    type Values = { idle: { count: number } };
    const doc = defineMachine<Values>()({
      initial: { state: "idle", value: { count: 0 } },
      states: {
        idle: {
          transitions: {
            ["__proto__"]: (curr) => ({
              state: "idle",
              value: { count: curr.value.count + 1 },
            }),
          },
        },
      },
    });
    const machine = defineRevisionMachineFrom(doc).spawn();
    machine.actions.idle["__proto__"]();
    expect(machine.getSnapshot()).toMatchObject({
      value: { count: 1 },
      past: [{ state: "idle", value: { count: 0 } }],
    });
    machine.actions.idle.undo();
    expect(machine.getSnapshot()).toMatchObject({ value: { count: 0 } });
  });

  it("caps past at limit on undo after spawning with excess history", () => {
    const machine = defineRevisionMachineFrom(createDoc(), { limit: 2 }).spawn({
      state: "editing",
      value: { text: "d" },
      past: [
        { state: "editing", value: { text: "a" } },
        { state: "editing", value: { text: "b" } },
        { state: "editing", value: { text: "c" } },
      ],
      future: [],
    });
    expect(machine.getSnapshot().past).toHaveLength(3);
    machine.actions.editing.undo();
    expect(machine.getSnapshot()).toMatchObject({ value: { text: "c" } });
    expect(machine.getSnapshot().past).toEqual([
      { state: "editing", value: { text: "a" } },
      { state: "editing", value: { text: "b" } },
    ]);
  });
});

describe("defineRevisionMachineFrom with when", () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("does not restart the handler for a same-microtask round trip", async () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    let runs = 0;
    machine.attach(
      when("editing", () => {
        runs++;
      }),
    );
    machine.actions.editing.save();
    machine.actions.saved.undo();
    await tick();
    expect(machine.getSnapshot().state).toBe("editing");
    expect(runs).toBe(1);
  });

  it("restarts the handler for observed re-entry across microtasks", async () => {
    const machine = defineRevisionMachineFrom(createDoc()).spawn();
    let runs = 0;
    machine.attach(
      when("editing", () => {
        runs++;
      }),
    );
    machine.actions.editing.save();
    await tick();
    machine.actions.saved.undo();
    await tick();
    expect(machine.getSnapshot().state).toBe("editing");
    expect(runs).toBe(2);
  });
});
