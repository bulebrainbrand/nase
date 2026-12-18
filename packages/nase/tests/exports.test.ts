import { describe, expect, it } from "vite-plus/test";
import * as nase from "../src/index";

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
});
