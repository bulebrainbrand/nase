import { describe, expect, it } from "vite-plus/test";
import { defineMachine } from "../../nase/src/index";
import { createDefineRevisionMachineFrom } from "../src/defineRevisionMachineFrom";
import { defineMachine as defineMachineDev } from "nase/dev";
import * as revision from "../src/index";
import * as revisionDev from "../src/index.dev";

type DocValues = {
  editing: { text: string };
  saved: { text: string };
};

const createDoc = (define: typeof defineMachine) =>
  define<DocValues>()({
    initial: { state: "editing", value: { text: "" } },
    states: {
      editing: {
        assert: (snap) => {
          if (snap.value.text.length > 3) throw new Error("too long");
        },
        transitions: {
          input: (_curr, text: string) => ({
            state: "editing",
            value: { text },
          }),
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
  });

describe("public exports", () => {
  it("exposes the revision API", () => {
    expect(Object.keys(revision).sort()).toEqual(["defineRevisionMachineFrom"]);
  });

  it("exposes the same revision API from the development entry", () => {
    expect(Object.keys(revisionDev).sort()).toEqual(Object.keys(revision).sort());
  });

  it("throws on assert violations and wrong-state actions from the development entry", () => {
    const doc = createDoc(defineMachineDev);
    const machine = revisionDev.defineRevisionMachineFrom(doc).spawn();
    expect(() => machine.actions.editing.input("toolong")).toThrow("too long");
    expect(machine.getSnapshot()).toMatchObject({ value: { text: "" }, past: [] });
    machine.actions.editing.save();
    expect(() => machine.actions.editing.input("a")).toThrow(
      'action "input" called in state "saved", expected "editing"',
    );
  });

  it("passes assert violations and wrong-state actions from the production entry", () => {
    const doc = createDoc(defineMachine);
    const machine = createDefineRevisionMachineFrom(defineMachine)(doc).spawn();
    machine.actions.editing.input("toolong");
    expect(machine.getSnapshot().value).toEqual({ text: "toolong" });
    machine.actions.editing.save();
    expect(() => machine.actions.editing.input("a")).not.toThrow();
    expect(machine.getSnapshot().state).toBe("saved");
  });
});
