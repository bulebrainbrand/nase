import { describe, expect, it } from "vite-plus/test";
import naseProductionStrict from "../src/production-strict";

describe("naseProductionStrict", () => {
  it("aliases nase imports to the development entry", () => {
    const plugin = naseProductionStrict();
    expect(plugin.name).toBe("nase:production-strict");
    const config = plugin.config;
    if (typeof config !== "function") throw new Error("config hook missing");
    const result = config.call(
      undefined as never,
      {},
      { command: "build", mode: "production", isSsrBuild: false, isPreview: false },
    );
    expect(result).toEqual({
      resolve: {
        alias: [{ find: /^nase$/, replacement: "nase/dev" }],
      },
      ssr: {
        noExternal: [/^nase$/, /^@nase\//],
      },
    });
  });

  it("does not rewrite subpath imports", () => {
    const plugin = naseProductionStrict();
    const config = plugin.config;
    if (typeof config !== "function") throw new Error("config hook missing");
    const result = config.call(
      undefined as never,
      {},
      { command: "serve", mode: "development", isSsrBuild: false, isPreview: false },
    ) as { resolve: { alias: { find: RegExp; replacement: string }[] } };
    const [alias] = result.resolve.alias;
    expect(alias.find.test("nase")).toBe(true);
    expect(alias.find.test("nase/dev")).toBe(false);
    expect(alias.find.test("@nase/router")).toBe(false);
  });
});
