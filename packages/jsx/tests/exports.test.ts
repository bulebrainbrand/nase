import { describe, expect, it } from "vite-plus/test";
import * as jsx from "../src/index";

describe("public exports", () => {
  it("exposes only the JSX and VDOM API", () => {
    expect(Object.keys(jsx).sort()).toEqual([
      "Fragment",
      "Mount",
      "When",
      "WhenAny",
      "createMount",
      "createRenderUser",
      "createWhen",
      "createWhenAny",
      "h",
      "mount",
      "patch",
      "unmount",
    ]);
  });
});
