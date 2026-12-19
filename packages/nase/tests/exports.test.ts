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
