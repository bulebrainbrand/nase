import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { h, mount, patch, unmount, type VNode } from "@nase/jsx";
import type { CodeToHastOptions } from "shiki";
import { Code, codeToVNode, type CodeProps, type ShikiHighlighter } from "../src/code";

const { createHighlighterMock } = vi.hoisted(() => ({
  createHighlighterMock: vi.fn(),
}));

vi.mock("shiki", () => ({
  createHighlighter: createHighlighterMock,
}));

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function createHast(code: string, options: CodeToHastOptions): unknown {
  const raw = options as unknown as Record<string, unknown>;
  const theme = typeof raw.theme === "string" ? raw.theme : "multi";
  return {
    type: "root",
    children: [
      {
        type: "element",
        tagName: "pre",
        properties: { className: ["shiki", theme] },
        children: [
          {
            type: "element",
            tagName: "code",
            children: [{ type: "text", value: `${options.lang}:${code}` }],
          },
        ],
      },
    ],
  };
}

function createFakeHighlighter(loadThemeImpl?: () => Promise<void>) {
  const loadTheme = vi.fn(loadThemeImpl ?? (async () => {}));
  const loadLanguage = vi.fn(async (_lang: string) => {});
  const codeToHast = vi.fn((code: string, options: CodeToHastOptions) => createHast(code, options));
  const highlighter: ShikiHighlighter = { loadTheme, loadLanguage, codeToHast };
  return { highlighter, loadTheme, loadLanguage, codeToHast };
}

function renderCode(props: CodeProps): VNode {
  return h(Code, props as unknown as Record<string, unknown>);
}

beforeEach(() => {
  document.body.innerHTML = "";
  createHighlighterMock.mockReset();
});

describe("codeToVNode", () => {
  it("forwards code and options and converts the HAST", () => {
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    const options = { lang: "ts", theme: "github-dark" } as const;
    const vnode = codeToVNode({ codeToHast }, "const x = 1", options);
    expect(codeToHast).toHaveBeenCalledWith("const x = 1", options);
    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(vnode, container);
    expect(container.querySelector("pre")!.className).toBe("shiki github-dark");
    expect(container.textContent).toBe("ts:const x = 1");
    unmount(vnode);
  });
});

describe("Code", () => {
  it("shows plain fallback then highlights with a provided highlighter", async () => {
    const { highlighter, loadTheme, loadLanguage } = createFakeHighlighter();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = h(
      "div",
      null,
      renderCode({ highlighter, code: "const x = 1", lang: "ts", theme: "github-dark" }),
    );
    mount(vnode, container);
    expect(container.textContent).toBe("const x = 1");
    expect(container.querySelector("pre.shiki")).toBeNull();

    await flush();
    expect(loadTheme).toHaveBeenCalledWith("github-dark");
    expect(loadLanguage).toHaveBeenCalledWith("ts");
    const pre = container.querySelector("pre")!;
    expect(pre.className).toBe("shiki github-dark");
    expect(pre.textContent).toBe("ts:const x = 1");

    unmount(vnode);
    expect(container.innerHTML).toBe("");
  });

  it("loads all string themes from a themes map and skips special values", async () => {
    const { highlighter, loadTheme, loadLanguage, codeToHast } = createFakeHighlighter();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const themes = {
      light: "github-light",
      dark: "github-dark",
      none: "none",
      custom: { name: "custom" },
    };
    const props = {
      highlighter,
      code: "code",
      lang: "ts",
      themes,
    } as unknown as CodeProps;
    const vnode = renderCode(props);
    mount(vnode, container);
    await flush();

    expect(loadTheme).toHaveBeenCalledWith("github-light", "github-dark");
    expect(loadLanguage).toHaveBeenCalledWith("ts");
    expect(codeToHast).toHaveBeenCalledWith(
      "code",
      expect.objectContaining({ lang: "ts", themes }),
    );
    expect(container.querySelector("pre")!.className).toBe("shiki multi");
    unmount(vnode);
  });

  it("skips loading special language and theme names", async () => {
    const { highlighter, loadTheme, loadLanguage } = createFakeHighlighter();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({ highlighter, code: "plain", lang: "text", theme: "none" });
    mount(vnode, container);
    await flush();

    expect(loadTheme).not.toHaveBeenCalled();
    expect(loadLanguage).not.toHaveBeenCalled();
    expect(container.querySelector("pre")!.className).toBe("shiki none");
    expect(container.textContent).toBe("text:plain");
    unmount(vnode);
  });

  it("highlights theme registration objects without loading them", async () => {
    const { highlighter, loadTheme, loadLanguage } = createFakeHighlighter();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({
      highlighter,
      code: "const y = 2",
      lang: "ts",
      theme: { name: "custom" },
    });
    mount(vnode, container);
    await flush();

    expect(loadTheme).not.toHaveBeenCalled();
    expect(loadLanguage).toHaveBeenCalledWith("ts");
    expect(container.querySelector("pre")!.className).toBe("shiki multi");
    unmount(vnode);
  });

  it("works with a highlighter that has no loading methods", async () => {
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    const highlighter: ShikiHighlighter = { codeToHast };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({ highlighter, code: "raw", lang: "ts", theme: "github-dark" });
    mount(vnode, container);
    await flush();

    expect(codeToHast).toHaveBeenCalledTimes(1);
    expect(container.querySelector("pre")!.className).toBe("shiki github-dark");
    unmount(vnode);
  });

  it("re-highlights when parent patches the component", async () => {
    const { highlighter, loadTheme } = createFakeHighlighter();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const render = (code: string) =>
      h("div", null, renderCode({ highlighter, code, lang: "ts", theme: "github-dark" }));
    let vnode = render("first");
    mount(vnode, container);
    await flush();
    expect(container.querySelector("pre")!.textContent).toBe("ts:first");

    const next = render("second");
    patch(vnode, next, container);
    vnode = next;
    expect(container.textContent).toBe("second");
    expect(container.querySelector("pre.shiki")).toBeNull();
    await flush();
    expect(container.querySelector("pre")!.textContent).toBe("ts:second");
    expect(loadTheme).toHaveBeenCalledTimes(2);

    unmount(vnode);
    expect(container.innerHTML).toBe("");
  });

  it("drops stale results from earlier renders", async () => {
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    const highlighter: ShikiHighlighter = { codeToHast };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const render = (code: string) =>
      h("div", null, renderCode({ highlighter, code, lang: "ts", theme: "github-dark" }));
    const first = render("first");
    mount(first, container);
    const second = render("second");
    patch(first, second, container);
    await flush();

    expect(container.querySelector("pre")!.textContent).toBe("ts:second");
    expect(codeToHast).toHaveBeenCalledTimes(2);
    unmount(second);
  });

  it("ignores results after unmount", async () => {
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    const highlighter: ShikiHighlighter = { codeToHast };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({ highlighter, code: "pending", lang: "ts", theme: "github-dark" });
    mount(vnode, container);
    expect(container.textContent).toBe("pending");
    unmount(vnode);
    expect(container.innerHTML).toBe("");

    await flush();
    expect(container.innerHTML).toBe("");
    expect(codeToHast).toHaveBeenCalledTimes(1);
  });

  it("keeps the fallback when highlighting throws", async () => {
    const codeToHast = vi.fn(() => {
      throw new Error("boom");
    });
    const highlighter: ShikiHighlighter = { codeToHast };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({ highlighter, code: "broken", lang: "ts", theme: "github-dark" });
    mount(vnode, container);
    await flush();

    expect(container.textContent).toBe("broken");
    expect(container.querySelector("pre.shiki")).toBeNull();
    unmount(vnode);
  });

  it("keeps the fallback when loading fails", async () => {
    const { highlighter, loadLanguage } = createFakeHighlighter(async () => {
      throw new Error("load failed");
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const vnode = renderCode({ highlighter, code: "broken", lang: "ts", theme: "github-dark" });
    mount(vnode, container);
    await flush();

    expect(container.textContent).toBe("broken");
    expect(loadLanguage).not.toHaveBeenCalled();
    unmount(vnode);
  });

  it("lazily creates and shares a default highlighter", async () => {
    const loadTheme = vi.fn(async () => {});
    const loadLanguage = vi.fn(async () => {});
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    createHighlighterMock.mockResolvedValue({ loadTheme, loadLanguage, codeToHast });
    const firstContainer = document.createElement("div");
    const secondContainer = document.createElement("div");
    document.body.append(firstContainer, secondContainer);
    const first = renderCode({ code: "one", lang: "ts", theme: "github-dark" });
    const second = renderCode({ code: "two", lang: "ts", theme: "github-dark" });
    mount(first, firstContainer);
    mount(second, secondContainer);
    await flush();

    expect(createHighlighterMock).toHaveBeenCalledTimes(1);
    expect(createHighlighterMock).toHaveBeenCalledWith({ langs: [], themes: [] });
    expect(firstContainer.querySelector("pre")!.textContent).toBe("ts:one");
    expect(secondContainer.querySelector("pre")!.textContent).toBe("ts:two");
    expect(loadTheme).toHaveBeenCalledTimes(2);
    unmount(first);
    unmount(second);
  });

  it("shows the new code as fallback when highlighting the update fails", async () => {
    const { highlighter, codeToHast } = createFakeHighlighter();
    codeToHast.mockImplementation((code: string, options: CodeToHastOptions) => {
      if (code === "second") {
        throw new Error("boom");
      }
      return createHast(code, options);
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const render = (code: string) =>
      h("div", null, renderCode({ highlighter, code, lang: "ts", theme: "github-dark" }));
    const first = render("first");
    mount(first, container);
    await flush();
    expect(container.querySelector("pre")!.textContent).toBe("ts:first");

    const second = render("second");
    patch(first, second, container);
    expect(container.textContent).toBe("second");
    await flush();

    expect(container.textContent).toBe("second");
    expect(container.querySelector("pre.shiki")).toBeNull();
    unmount(second);
  });

  it("retries default highlighter initialization after a failure", async () => {
    vi.resetModules();
    const { Code: FreshCode } = await import("../src/code");
    const loadTheme = vi.fn(async () => {});
    const loadLanguage = vi.fn(async () => {});
    const codeToHast = vi.fn((code: string, options: CodeToHastOptions) =>
      createHast(code, options),
    );
    createHighlighterMock
      .mockRejectedValueOnce(new Error("init failed"))
      .mockResolvedValue({ loadTheme, loadLanguage, codeToHast });
    const render = (code: string) => h(FreshCode, { code, lang: "ts", theme: "github-dark" });
    const firstContainer = document.createElement("div");
    const secondContainer = document.createElement("div");
    document.body.append(firstContainer, secondContainer);
    const first = render("one");
    mount(first, firstContainer);
    await flush();

    expect(firstContainer.textContent).toBe("one");
    expect(createHighlighterMock).toHaveBeenCalledTimes(1);

    const second = render("two");
    mount(second, secondContainer);
    await flush();

    expect(createHighlighterMock).toHaveBeenCalledTimes(2);
    expect(secondContainer.querySelector("pre")!.textContent).toBe("ts:two");
    unmount(first);
    unmount(second);
  });
});
