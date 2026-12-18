import { beforeEach, describe, expect, it } from "vite-plus/test";
import { Fragment, mount, unmount } from "@nase/jsx";
import { hastToVNode } from "../src/hast";

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("hastToVNode", () => {
  it("converts a single root element with properties and children", () => {
    const vnode = hastToVNode({
      type: "root",
      children: [
        {
          type: "element",
          tagName: "pre",
          properties: {
            className: ["shiki", "github-dark"],
            style: "color: red",
            tabindex: "0",
            dataLanguage: "ts",
            dataFooBar: "x",
            ariaHidden: "true",
            hidden: true,
            title: "t",
            disabled: false,
            count: 3,
            empty: null,
            missing: undefined,
            tokens: ["a", "b"],
          },
          children: [
            { type: "text", value: "const x = 1;" },
            { type: "comment", value: "ignored" },
            { type: "element", tagName: "span", children: [{ type: "text", value: "x" }] },
            { type: "element", tagName: "br" },
            { type: "root", children: [{ type: "text", value: "nested" }] },
            { type: "root" },
            { type: "unknown" },
            { type: "text" },
            null,
          ],
        },
      ],
    });
    expect(vnode.type).toBe("pre");

    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(vnode, container);
    const pre = container.querySelector("pre")!;
    expect(pre.className).toBe("shiki github-dark");
    expect(pre.style.color).toBe("red");
    expect(pre.getAttribute("tabindex")).toBe("0");
    expect(pre.getAttribute("data-language")).toBe("ts");
    expect(pre.getAttribute("data-foo-bar")).toBe("x");
    expect(pre.getAttribute("aria-hidden")).toBe("true");
    expect(pre.hasAttribute("hidden")).toBe(true);
    expect(pre.getAttribute("title")).toBe("t");
    expect(pre.hasAttribute("disabled")).toBe(false);
    expect(pre.getAttribute("count")).toBe("3");
    expect(pre.hasAttribute("empty")).toBe(false);
    expect(pre.hasAttribute("missing")).toBe(false);
    expect(pre.getAttribute("tokens")).toBe("a b");
    expect(pre.textContent).toBe("const x = 1;xnested");
    expect(pre.querySelector("br")).not.toBeNull();
    expect(pre.querySelectorAll("span")).toHaveLength(1);
    unmount(vnode);
    expect(container.innerHTML).toBe("");
  });

  it("wraps non-element roots in a fragment", () => {
    expect(hastToVNode(null).type).toBe(Fragment);
    expect(hastToVNode("not-a-node").type).toBe(Fragment);
    expect(hastToVNode({ type: "root" }).children).toHaveLength(0);
    expect(hastToVNode({ type: "root", children: [null] }).children).toHaveLength(0);

    const text = hastToVNode({ type: "root", children: [{ type: "text", value: "hi" }] });
    expect(text.type).toBe(Fragment);
    expect(text.children).toHaveLength(1);
    const textContainer = document.createElement("div");
    mount(text, textContainer);
    expect(textContainer.textContent).toBe("hi");
    unmount(text);

    const mixed = hastToVNode({
      type: "root",
      children: [
        { type: "text", value: "a" },
        { type: "element", tagName: "b", children: [] },
      ],
    });
    expect(mixed.type).toBe(Fragment);
    expect(mixed.children).toHaveLength(2);
    const mixedContainer = document.createElement("div");
    mount(mixed, mixedContainer);
    expect(mixedContainer.innerHTML).toBe("a<b></b>");
    unmount(mixed);
  });

  it("converts very large child lists without spreading arguments", () => {
    const children = Array.from({ length: 200_000 }, () => ({ type: "text", value: "x" }));
    const vnode = hastToVNode({
      type: "root",
      children: [{ type: "element", tagName: "pre", children }],
    });

    expect(vnode.type).toBe("pre");
    expect(vnode.children.length).toBeGreaterThan(0);
  });
});
