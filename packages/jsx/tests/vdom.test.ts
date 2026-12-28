import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Fragment, h, mount, patch, unmount, type VNode } from "../src/vdom";

beforeEach(() => {
  document.body.innerHTML = "";
});

function mountIn(vnode: VNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  mount(vnode, container);
  return container;
}

describe("vdom", () => {
  it("mounts text, elements, attributes and normalized children", () => {
    const vnode = h(
      "section",
      { id: "root", class: "box", "data-kind": "demo" },
      h("h1", null, "Hello"),
      h("p", null, "Count: ", 2),
      null,
      undefined,
      true,
      false,
      ["nested", h("span", null, "child")],
    );
    const container = mountIn(vnode);
    const section = container.querySelector("section")!;

    expect(section.id).toBe("root");
    expect(section.className).toBe("box");
    expect(section.dataset.kind).toBe("demo");
    expect(section.querySelector("h1")?.textContent).toBe("Hello");
    expect(section.querySelector("p")?.textContent).toBe("Count: 2");
    expect(section.textContent).toContain("nested");
    expect(section.querySelector("span")?.textContent).toBe("child");
  });

  it("reads props.children and preserves string and number keys", () => {
    const container = mountIn(h("div", { children: ["from props"] }));
    const stringKey = h("div", { key: "item" });
    const numberKey = h("div", { key: 3 });
    const noKey = h("div");

    expect(container.textContent).toBe("from props");
    expect(stringKey.key).toBe("item");
    expect(numberKey.key).toBe(3);
    expect(noKey.key).toBeUndefined();
  });

  it("passes raw children to function components", () => {
    const seen: unknown[] = [];
    const Component = (props: { children?: unknown }) => {
      seen.push(props.children);
      return h("div");
    };
    mountIn(h(Component, null, "one", "two"));
    mountIn(h(Component, { children: "from props" }));

    expect(seen).toEqual([["one", "two"], "from props"]);
  });

  it("unwraps a single render prop child for function components", () => {
    const Component = (props: { children: (value: number) => VNode }) => props.children(1);
    const container = mountIn(h(Component, null, (value: number) => h("span", null, value)));

    expect(container.textContent).toBe("1");
  });

  it("preserves keys on function components", () => {
    const Component = () => h("div");

    expect(h(Component, { key: "item" }).key).toBe("item");
    expect(h(Component, { key: 2 }).key).toBe(2);
    expect(h(Component).key).toBeUndefined();
  });

  it("ignores render prop children on elements", () => {
    const container = mountIn(h("div", null, () => h("span", null, "ignored")));

    expect(container.querySelector("div")?.childNodes.length).toBe(0);
  });

  it("mounts and patches manual text nodes without nodeValue", () => {
    const prev: VNode = { type: "#text", props: {}, children: [] };
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(prev, container);

    expect(container.textContent).toBe("");

    const next = h("#text", { nodeValue: "text" });
    patch(prev, next, container);
    expect(container.textContent).toBe("text");

    const empty = h("#text", {});
    patch(next, empty, container);
    expect(container.textContent).toBe("");
  });

  it("mounts fragments and empty fragments", () => {
    const container = mountIn(h(Fragment, null, h("span", null, "a"), h("span", null, "b")));
    const emptyContainer = mountIn(h(Fragment, null));

    expect(container.querySelectorAll("span").length).toBe(2);
    expect(emptyContainer.childNodes.length).toBe(0);
  });

  it("mounts and patches function components", () => {
    const Component = (props: { label: string }) => h("p", { class: "comp" }, props.label);
    const prev = h(Component, { label: "one" });
    const container = mountIn(prev);

    expect(container.textContent).toBe("one");

    const next = h(Component, { label: "two" });
    patch(prev, next, container);

    expect(container.textContent).toBe("two");
  });

  it("updates text, attributes and boolean attributes", () => {
    const prev = h("p", { id: "x", title: "old", hidden: true }, "old");
    const container = mountIn(prev);
    const next = h("p", { id: "y", title: "new", hidden: false }, "new");

    patch(prev, next, container);

    const paragraph = container.querySelector("p")!;
    expect(paragraph.id).toBe("y");
    expect(paragraph.title).toBe("new");
    expect(paragraph.hasAttribute("hidden")).toBe(false);
    expect(paragraph.textContent).toBe("new");
  });

  it("removes class, for, innerHTML, textContent and old attributes", () => {
    const label = h("label", { className: "field", htmlFor: "name", title: "label" });
    const labelContainer = mountIn(label);
    const labelElement = labelContainer.querySelector("label")!;

    expect(labelElement.className).toBe("field");
    expect(labelElement.htmlFor).toBe("name");

    patch(label, h("label"), labelContainer);

    expect(labelElement.className).toBe("");
    expect(labelElement.hasAttribute("for")).toBe(false);
    expect(labelElement.hasAttribute("title")).toBe(false);

    const html = h("div", { innerHTML: "<b>bold</b>" });
    const htmlContainer = mountIn(html);
    const htmlElement = htmlContainer.querySelector("div")!;
    expect(htmlElement.innerHTML).toBe("<b>bold</b>");

    patch(html, h("div"), htmlContainer);
    expect(htmlElement.innerHTML).toBe("");

    const text = h("div", { textContent: "text" });
    const textContainer = mountIn(text);
    const textElement = textContainer.querySelector("div")!;
    expect(textElement.textContent).toBe("text");

    patch(text, h("div"), textContainer);
    expect(textElement.textContent).toBe("");
  });

  it("clears special props when their next value is null", () => {
    const prev = h("div", {
      className: "field",
      htmlFor: "target",
      innerHTML: "<b>bold</b>",
    });
    const container = mountIn(prev);
    const element = container.querySelector("div")!;

    patch(prev, h("div", { className: null, htmlFor: null, innerHTML: null }), container);

    expect(element.className).toBe("");
    expect(element.hasAttribute("for")).toBe(false);
    expect(element.innerHTML).toBe("");

    const classPrev = h("div", { class: "box" });
    const classContainer = mountIn(classPrev);
    const classElement = classContainer.querySelector("div")!;

    patch(classPrev, h("div", { class: null }), classContainer);

    expect(classElement.className).toBe("");

    const textPrev = h("div", { textContent: "text" });
    const textContainer = mountIn(textPrev);
    const textElement = textContainer.querySelector("div")!;

    patch(textPrev, h("div", { textContent: null }), textContainer);

    expect(textElement.textContent).toBe("");
  });

  it("removes the for attribute when htmlFor is false", () => {
    const prev = h("label", { htmlFor: "target" });
    const container = mountIn(prev);
    const label = container.querySelector("label")!;

    expect(label.htmlFor).toBe("target");

    patch(prev, h("label", { htmlFor: false }), container);

    expect(label.hasAttribute("for")).toBe(false);
    expect(label.htmlFor).toBe("");

    const falseContainer = mountIn(h("label", { htmlFor: false }));
    const falseLabel = falseContainer.querySelector("label")!;

    expect(falseLabel.hasAttribute("for")).toBe(false);
  });

  it("removes style and dataset props entirely", () => {
    const prev = h("div", { style: { color: "red" }, dataset: { one: "1" } });
    const container = mountIn(prev);
    const element = container.querySelector("div")!;

    expect(element.style.color).toBe("red");
    expect(element.dataset.one).toBe("1");

    patch(prev, h("div"), container);

    expect(element.style.color).toBe("");
    expect(element.dataset.one).toBeUndefined();
  });

  it("ignores unchanged event handlers during patch", () => {
    const listener = vi.fn();
    const prev = h("button", { onClick: listener }, "click");
    const container = mountIn(prev);
    const button = container.querySelector("button")!;
    const next = h("button", { onClick: listener }, "click");

    patch(prev, next, container);
    button.click();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("sets and removes DOM properties", () => {
    const prev = h("input", { value: "a", checked: true, disabled: true, tabIndex: 2 });
    const container = mountIn(prev);
    const input = container.querySelector("input")!;

    expect(input.value).toBe("a");
    expect(input.checked).toBe(true);
    expect(input.disabled).toBe(true);
    expect(input.tabIndex).toBe(2);

    const next = h("input", { value: "b", checked: false, disabled: false, tabIndex: 0 });
    patch(prev, next, container);

    expect(input.value).toBe("b");
    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(false);
    expect(input.tabIndex).toBe(0);

    const cleared = h("input", { value: null });
    patch(next, cleared, container);

    expect(input.value).toBe("");
    expect(input.hasAttribute("value")).toBe(false);

    const removed = h("input");
    patch(cleared, removed, container);

    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(false);
  });

  it("clears value when patched to undefined or false", () => {
    const prev = h("input", { value: "x" });
    const container = mountIn(prev);
    const input = container.querySelector("input")!;

    const undefinedNext = h("input", { value: undefined });
    patch(prev, undefinedNext, container);

    expect(input.value).toBe("");
    expect(input.hasAttribute("value")).toBe(false);

    const falseNext = h("input", { value: false });
    patch(undefinedNext, falseNext, container);

    expect(input.value).toBe("");
    expect(input.hasAttribute("value")).toBe(false);

    const textareaPrev = h("textarea", { value: "x" });
    const textareaContainer = mountIn(textareaPrev);
    const textarea = textareaContainer.querySelector("textarea")!;

    patch(textareaPrev, h("textarea", { value: undefined }), textareaContainer);

    expect(textarea.value).toBe("");

    const falseContainer = mountIn(h("input", { value: false }));
    const falseInput = falseContainer.querySelector("input")!;

    expect(falseInput.value).toBe("");
  });

  it("applies style strings, objects and removals", () => {
    const prev = h("div", { style: "color: red;" });
    const container = mountIn(prev);
    const element = container.querySelector("div")!;

    expect(element.style.color).toBe("red");

    const next = h("div", {
      style: { backgroundColor: "blue", "--accent": "green" },
    });
    patch(prev, next, container);

    expect(element.style.backgroundColor).toBe("blue");
    expect(element.style.getPropertyValue("--accent")).toBe("green");
    expect(element.style.color).toBe("");

    const third = h("div", {
      style: { backgroundColor: "red", opacity: 0.5, color: null },
    });
    patch(next, third, container);

    expect(element.style.backgroundColor).toBe("red");
    expect(element.style.opacity).toBe("0.5");
    expect(element.style.getPropertyValue("--accent")).toBe("");

    const fourth = h("div", { style: "color: green;" });
    patch(third, fourth, container);
    expect(element.style.color).toBe("green");

    const fifth = h("div", { style: null });
    patch(fourth, fifth, container);
    expect(element.style.cssText).toBe("");

    const sixth = h("div", { style: 5 });
    patch(fifth, sixth, container);
    expect(element.style.cssText).toBe("");

    const seventh = h("div", { style: [] });
    patch(sixth, seventh, container);
    expect(element.style.cssText).toBe("");
  });

  it("applies dataset objects and removals", () => {
    const prev = h("div", { dataset: { one: "1", two: "2" } });
    const container = mountIn(prev);
    const element = container.querySelector("div")!;

    expect(element.dataset.one).toBe("1");
    expect(element.dataset.two).toBe("2");

    const next = h("div", { dataset: { one: "3", two: null, three: "3" } });
    patch(prev, next, container);

    expect(element.dataset.one).toBe("3");
    expect(element.dataset.two).toBeUndefined();
    expect(element.dataset.three).toBe("3");

    const third = h("div", { dataset: [] });
    patch(next, third, container);

    expect(element.dataset.one).toBeUndefined();
    expect(element.dataset.three).toBeUndefined();

    const fourth = h("div", { dataset: { one: "1" } });
    patch(third, fourth, container);
    expect(element.dataset.one).toBe("1");

    const fifth = h("div", { dataset: null });
    patch(fourth, fifth, container);
    expect(element.dataset.one).toBeUndefined();
  });

  it("adds, replaces and removes event listeners", () => {
    const first = vi.fn();
    const second = vi.fn();
    const prev = h("button", { onClick: first, onCustom: "not-a-function" }, "click");
    const container = mountIn(prev);
    const button = container.querySelector("button")!;

    button.click();
    expect(first).toHaveBeenCalledTimes(1);

    const next = h("button", { onClick: second }, "click");
    patch(prev, next, container);
    button.click();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    const third = h("button", {}, "click");
    patch(next, third, container);
    button.click();

    expect(second).toHaveBeenCalledTimes(1);
  });

  it("handles a missing listener map while removing an event prop", () => {
    const listener = vi.fn();
    const element = document.createElement("div");
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.appendChild(element);
    const prev: VNode = {
      type: "div",
      props: { onClick: listener },
      children: [],
      el: element,
      nodes: [element],
    };
    const next = h("div");

    patch(prev, next, container);

    expect(container.querySelector("div")).toBe(element);
    expect(element.hasAttribute("onclick")).toBe(false);
  });

  it("reorders keyed children without recreating DOM nodes", () => {
    const item = (key: string, text: string) => h("li", { key, "data-key": key }, text);
    const prev = h("ul", null, item("a", "A"), item("b", "B"), item("c", "C"));
    const container = mountIn(prev);
    const list = container.querySelector("ul")!;
    const a = list.querySelector('[data-key="a"]')!;
    const b = list.querySelector('[data-key="b"]')!;
    const c = list.querySelector('[data-key="c"]')!;
    const next = h("ul", null, item("c", "C2"), item("a", "A2"), item("b", "B2"));

    patch(prev, next, container);

    expect(list.children[0]).toBe(c);
    expect(list.children[1]).toBe(a);
    expect(list.children[2]).toBe(b);
    expect(a.textContent).toBe("A2");

    const third = h("ul", null, item("b", "B3"), item("d", "D"));
    patch(next, third, container);

    expect(list.children.length).toBe(2);
    expect(list.children[0]).toBe(b);
    expect(list.children[1].getAttribute("data-key")).toBe("d");
  });

  it("keeps focus when patching children that stay in place", () => {
    const prev = h("div", null, h("textarea", { value: "a" }), h("p", null, "past: 0"));
    const container = mountIn(prev);
    const textarea = container.querySelector("textarea")!;
    textarea.focus();
    textarea.value = "ab";
    textarea.setSelectionRange(1, 1);

    const next = h("div", null, h("textarea", { value: "ab" }), h("p", null, "past: 1"));
    patch(prev, next, container);

    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(1);
    expect(container.querySelector("p")!.textContent).toBe("past: 1");
  });

  it("handles duplicate keys, type changes and unkeyed children", () => {
    const prev = h("div", null, h("span", { key: "x" }, "x"), h("p", null, "p"));
    const container = mountIn(prev);
    const wrapper = container.querySelector("div")!;
    const next = h("div", null, h("span", { key: "x" }, "x2"), h("span", null, "new"));
    patch(prev, next, container);

    expect(wrapper.children.length).toBe(2);
    expect(wrapper.children[0].textContent).toBe("x2");
    expect(wrapper.children[1].textContent).toBe("new");

    const duplicate = h(
      "div",
      null,
      h("span", { key: "x" }, "first"),
      h("span", { key: "x" }, "second"),
    );
    patch(next, duplicate, container);

    expect(wrapper.children.length).toBe(2);
    expect(wrapper.children[0].textContent).toBe("first");
    expect(wrapper.children[1].textContent).toBe("second");

    const replacement = h("div", null, h("div", { key: "x" }, "replaced"));
    patch(duplicate, replacement, container);

    expect(wrapper.children.length).toBe(1);
    expect(wrapper.children[0].tagName).toBe("DIV");
    expect(wrapper.children[0].textContent).toBe("replaced");
  });

  it("patches fragments before following siblings and at the end", () => {
    const prev = h("div", null, h(Fragment, null, h("span", null, "a")), h("b", null, "after"));
    const container = mountIn(prev);
    const wrapper = container.querySelector("div")!;
    const after = wrapper.querySelector("b")!;
    const next = h(
      "div",
      null,
      h(Fragment, null, h("span", null, "a2"), h("span", null, "b2")),
      h("b", null, "after"),
    );

    patch(prev, next, container);

    expect(wrapper.children[0].textContent).toBe("a2");
    expect(wrapper.children[1].textContent).toBe("b2");
    expect(wrapper.children[2]).toBe(after);

    const atEnd = h("div", null, h("span", null, "x"), h(Fragment, null, h("i", null, "y")));
    const endContainer = mountIn(atEnd);
    const endWrapper = endContainer.querySelector("div")!;
    const endNext = h(
      "div",
      null,
      h("span", null, "x"),
      h(Fragment, null, h("i", null, "y2"), h("i", null, "z")),
    );
    patch(atEnd, endNext, endContainer);

    expect(endWrapper.querySelectorAll("i").length).toBe(2);
  });

  it("patches an empty fragment into content", () => {
    const prev = h("div", null, h(Fragment, null));
    const container = mountIn(prev);
    const next = h("div", null, h(Fragment, null, h("span", null, "filled")));

    patch(prev, next, container);

    expect(container.querySelector("span")?.textContent).toBe("filled");
  });

  it("replaces nodes when the type or key changes", () => {
    const prev = h("div", { key: "a" }, h("span", null, "old"));
    const container = mountIn(prev);
    const oldElement = container.querySelector("div")!;
    const next = h("div", { key: "b" }, h("span", null, "new"));

    patch(prev, next, container);

    expect(container.querySelector("div")).not.toBe(oldElement);
    expect(container.textContent).toBe("new");

    const replaced = h("section", null, "section");
    patch(next, replaced, container);

    expect(container.querySelector("section")?.textContent).toBe("section");
  });

  it("replaces a component output at a fragment boundary", () => {
    const Component = (props: { variant: "fragment" | "element" }) =>
      props.variant === "fragment"
        ? h(Fragment, null, h("span", null, "first"))
        : h("em", null, "second");
    const prev = h("div", null, h(Component, { variant: "fragment" }), h("b", null, "after"));
    const container = mountIn(prev);
    const wrapper = container.querySelector("div")!;
    const after = wrapper.querySelector("b")!;
    const next = h("div", null, h(Component, { variant: "element" }), h("b", null, "after"));

    patch(prev, next, container);

    expect(wrapper.querySelector("em")?.textContent).toBe("second");
    expect(wrapper.lastElementChild).toBe(after);
  });

  it("mounts a component output when the previous component has no child", () => {
    const Component = (props: { label: string }) => h("p", null, props.label);
    const prev: VNode = {
      type: Component,
      props: { label: "one" },
      children: [],
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const next = h(Component, { label: "two" });

    patch(prev, next, container);

    expect(container.textContent).toBe("two");
  });

  it("mounts onMount callbacks and aborts them on unmount", () => {
    const cleanup = vi.fn();
    const mounted = vi.fn((el: HTMLElement, signal: AbortSignal) => {
      expect(el.tagName).toBe("DIV");
      signal.addEventListener("abort", cleanup, { once: true });
    });
    const vnode = h("div", { onMount: mounted }, "mounted");
    const container = mountIn(vnode);

    expect(mounted).toHaveBeenCalledTimes(1);

    unmount(vnode);

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(container.childNodes.length).toBe(0);
  });

  it("keeps onMount controllers across patches and ignores later onMount props", () => {
    const cleanup = vi.fn();
    const first = vi.fn((_el: HTMLElement, signal: AbortSignal) => {
      signal.addEventListener("abort", cleanup, { once: true });
    });
    const second = vi.fn();
    const prev = h("div", { onMount: first }, "one");
    const container = mountIn(prev);
    const next = h("div", { onMount: second }, "two");

    patch(prev, next, container);

    expect(second).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();

    unmount(next);

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("calls onPatch with the element on patches", () => {
    const patched = vi.fn();
    const prev = h("div", { onPatch: patched }, "one");
    const container = mountIn(prev);

    expect(patched).not.toHaveBeenCalled();

    const next = h("div", { onPatch: patched }, "two");
    patch(prev, next, container);

    expect(patched).toHaveBeenCalledWith(container.firstElementChild);
    expect(container.firstElementChild?.hasAttribute("onpatch")).toBe(false);
    expect(container.textContent).toBe("two");
  });

  it("leaves onUpdate to the browser event system", () => {
    const updated = vi.fn();
    const prev = h("video", { onUpdate: updated });
    const container = mountIn(prev);
    const video = container.querySelector("video")!;

    patch(prev, h("video", { onUpdate: updated }), container);
    expect(updated).not.toHaveBeenCalled();

    const event = new Event("update");
    video.dispatchEvent(event);

    expect(updated).toHaveBeenCalledTimes(1);
    expect(updated).toHaveBeenCalledWith(event);
  });

  it("unmounts components, fragments and event listeners recursively", () => {
    const listener = vi.fn();
    const Component = () => h("button", { onClick: listener }, "button");
    const vnode = h("div", null, h(Component, null), h(Fragment, null, h("i", null, "i")));
    const container = mountIn(vnode);
    const button = container.querySelector("button")!;

    button.click();
    expect(listener).toHaveBeenCalledTimes(1);

    unmount(vnode);

    button.click();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(container.childNodes.length).toBe(0);
  });

  it("unmounts text nodes and tolerates repeated unmounts", () => {
    const vnode = h("div", null, "text");
    const container = mountIn(vnode);

    unmount(vnode);
    unmount(vnode);
    unmount(h("div"));

    expect(container.childNodes.length).toBe(0);
  });

  it("mounts fragments with a before reference through component replacement", () => {
    const Component = (props: { variant: "two" | "one" }) =>
      props.variant === "two"
        ? h(Fragment, null, h("span", null, "first"), h("span", null, "second"))
        : h(Fragment, null, h("em", null, "third"));
    const prev = h("div", null, h(Component, { variant: "two" }), h("b", null, "after"));
    const container = mountIn(prev);
    const wrapper = container.querySelector("div")!;
    const after = wrapper.querySelector("b")!;
    const next = h("div", null, h(Component, { variant: "one" }), h("b", null, "after"));

    patch(prev, next, container);

    expect(wrapper.querySelector("em")?.textContent).toBe("third");
    expect(wrapper.lastElementChild).toBe(after);
  });
});
