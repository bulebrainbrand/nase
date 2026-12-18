import { describe, expect, it } from "vite-plus/test";
import * as router from "../src/index";

describe("public exports", () => {
  it("exposes the router API", () => {
    expect(Object.keys(router).sort()).toEqual([
      "attachHistory",
      "createHistoryUser",
      "createRouterMachine",
      "defineLinkTag",
      "defineRouteTag",
      "defineWhenTag",
      "matchRoute",
    ]);
  });
});
