import { describe, expect, it } from "vite-plus/test";
import { defineMachine } from "nase";
import * as revision from "../src/index";

type DocValues = {
  editing: { text: string };
  saved: { text: string };
};

const createDoc = () =>
  defineMachine<DocValues>()({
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

  it("throws on assert violations and wrong-state actions under strict core resolution", () => {
    const machine = revision.defineRevisionMachineFrom(createDoc()).spawn();
    expect(() => machine.actions.editing.input("toolong")).toThrow("too long");
    expect(machine.getSnapshot()).toMatchObject({ value: { text: "" }, past: [] });
    machine.actions.editing.save();
    expect(() => machine.actions.editing.input("a")).toThrow(
      'action "input" called in state "saved", expected "editing"',
    );
  });
});
