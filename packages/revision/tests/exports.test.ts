import { describe, expect, it } from "vite-plus/test";
import * as revision from "../src/index";

describe("public exports", () => {
  it("exposes the revision API", () => {
    expect(Object.keys(revision).sort()).toEqual(["defineRevisionMachineFrom"]);
  });
});
