import { describe, expect, it } from "vite-plus/test";
import * as adapter from "../src/index";

describe("public exports", () => {
  it("exposes the hono adapter API", () => {
    expect(Object.keys(adapter).sort()).toEqual(["defineHonoMachine"]);
  });
});
