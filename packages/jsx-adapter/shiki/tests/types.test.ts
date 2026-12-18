import { describe, expectTypeOf, it } from "vite-plus/test";
import type { Highlighter } from "shiki";
import type { VNode } from "@nase/jsx";
import { Code, codeToVNode, type ShikiHighlighter } from "../src/index";

describe("shiki adapter types", () => {
  it("accepts shiki highlighters", () => {
    const accept = (highlighter: Highlighter): ShikiHighlighter => highlighter;
    expectTypeOf(accept).returns.toEqualTypeOf<ShikiHighlighter>();
  });

  it("types component and helper results as VNode", () => {
    expectTypeOf(Code).returns.toEqualTypeOf<VNode>();
    expectTypeOf(codeToVNode).returns.toEqualTypeOf<VNode>();
  });
});
