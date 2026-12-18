import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { h, mount, patch, unmount } from "@nase/jsx";
import { attachHistory } from "../src/history";
import { defineLinkTag, defineRouteTag, defineWhenTag } from "../src/jsx";
import { createRouterMachine } from "../src/router";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const routes = { home: "/", article: "/articles/:id" } as const;

beforeEach(() => {
  document.body.innerHTML = "";
  document.head.querySelectorAll("base").forEach((base) => base.remove());
  window.history.replaceState(null, "", "/");
});

function setup() {
  const router = createRouterMachine(routes);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const detach = attachHistory(router);
  return { router, container, detach };
}

function click(anchor: HTMLAnchorElement, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  anchor.dispatchEvent(event);
  return event;
}

describe("defineLinkTag", () => {
  it("navigates on a plain click", async () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = Link({ href: "/articles/42", children: "Article" });
    mount(vnode, container);
    const anchor = container.querySelector("a")!;

    const event = click(anchor);

    expect(event.defaultPrevented).toBe(true);
    expect(router.getSnapshot().state).toBe("article");
    await flush();
    expect(window.location.pathname).toBe("/articles/42");

    unmount(vnode);
    detach();
  });

  it("leaves modified clicks to the browser", () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = Link({ href: "/articles/1", children: "Article" });
    mount(vnode, container);
    const anchor = container.querySelector("a")!;

    for (const init of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      click(anchor, init);
      expect(router.getSnapshot().state).toBe("home");
    }

    unmount(vnode);
    detach();
  });

  it("ignores other targets and downloads", () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = h(
      "div",
      null,
      Link({ href: "/articles/1", target: "_blank", children: "blank" }),
      Link({ href: "/articles/2", target: "_self", children: "self" }),
      Link({ href: "/articles/3", download: "file.txt", children: "download" }),
      Link({ href: "/articles/4", download: false, children: "false download" }),
      Link({ href: "/articles/5", download: null, children: "null download" }),
    );
    mount(vnode, container);
    const [blank, self, download, falseDownload, nullDownload] = container.querySelectorAll("a");

    click(blank);
    expect(router.getSnapshot().state).toBe("home");

    click(self);
    expect(router.getSnapshot().state).toBe("article");

    click(download);
    expect(router.getSnapshot().state).toBe("article");
    expect(router.getSnapshot().state === "article" ? router.getSnapshot().value.path : null).toBe(
      "/articles/2",
    );

    click(falseDownload);
    expect(router.getSnapshot().state === "article" ? router.getSnapshot().value.path : null).toBe(
      "/articles/4",
    );

    click(nullDownload);
    expect(router.getSnapshot().state === "article" ? router.getSnapshot().value.path : null).toBe(
      "/articles/5",
    );

    unmount(vnode);
    detach();
  });

  it("ignores external links", () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = h(
      "div",
      null,
      Link({ href: "https://example.com/articles/1", children: "external" }),
      Link({ href: `${window.location.origin}/articles/6`, children: "absolute" }),
    );
    mount(vnode, container);
    const [external, absolute] = container.querySelectorAll("a");

    click(external);
    expect(router.getSnapshot().state).toBe("home");

    click(absolute);
    expect(router.getSnapshot().state).toBe("article");
    const snapshot = router.getSnapshot();
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("6");

    unmount(vnode);
    detach();
  });

  it("resolves relative links against the document base URI", () => {
    const { router, container, detach } = setup();
    const base = document.createElement("base");
    base.href = "/docs/";
    document.head.appendChild(base);
    const Link = defineLinkTag(router);
    const vnode = Link({ href: "../articles/42", children: "Article" });
    mount(vnode, container);
    const anchor = container.querySelector("a")!;

    expect(anchor.href).toBe(`${window.location.origin}/articles/42`);
    const event = click(anchor);

    expect(event.defaultPrevented).toBe(true);
    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("42");
    expect(snapshot.value.path).toBe("/articles/42");

    unmount(vnode);
    base.remove();
    detach();
  });

  it("leaves non-http links to the browser", () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = h(
      "div",
      null,
      Link({ href: `blob:${window.location.origin}/123`, children: "blob" }),
      Link({ href: "mailto:test@example.com", children: "mail" }),
      Link({ href: "data:text/plain,hello", children: "data" }),
    );
    mount(vnode, container);
    const [blob, mail, data] = container.querySelectorAll("a");

    expect(click(blob).defaultPrevented).toBe(false);
    expect(click(mail).defaultPrevented).toBe(false);
    expect(click(data).defaultPrevented).toBe(false);
    expect(router.getSnapshot().state).toBe("home");

    unmount(vnode);
    detach();
  });

  it("honors user click handlers", () => {
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const prevented = vi.fn((event: MouseEvent) => event.preventDefault());
    const observed = vi.fn();
    const vnode = h(
      "div",
      null,
      Link({ href: "/articles/1", onClick: prevented, children: "prevented" }),
      Link({ href: "/articles/2", onClick: observed, children: "observed" }),
    );
    mount(vnode, container);
    const [first, second] = container.querySelectorAll("a");

    click(first);
    expect(prevented).toHaveBeenCalledTimes(1);
    expect(router.getSnapshot().state).toBe("home");

    click(second);
    expect(observed).toHaveBeenCalledTimes(1);
    expect(router.getSnapshot().state).toBe("article");

    unmount(vnode);
    detach();
  });

  it("keeps href and passes replace without rendering it", async () => {
    const replace = vi.spyOn(window.history, "replaceState");
    const { router, container, detach } = setup();
    const Link = defineLinkTag(router);
    const vnode = Link({ href: "/articles/8", replace: true, class: "nav", children: "Article" });
    mount(vnode, container);
    const anchor = container.querySelector("a")!;

    expect(anchor.getAttribute("href")).toBe("/articles/8");
    expect(anchor.className).toBe("nav");
    expect(anchor.hasAttribute("replace")).toBe(false);

    click(anchor);
    await flush();

    expect(replace).toHaveBeenCalledWith(null, "", "/articles/8");
    const snapshot = router.getSnapshot();
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(true);

    unmount(vnode);
    detach();
  });
});

describe("defineRouteTag", () => {
  it("renders the route for the current state", async () => {
    const { router, container, detach } = setup();
    const Route = defineRouteTag(router);
    const vnode = Route({
      routes: {
        home: () => h("p", null, "home"),
        article: (value) => h("p", null, value.params.id),
        notFound: (value) => h("p", null, value.path),
      },
    });
    mount(vnode, container);

    expect(container.textContent).toBe("home");

    router.actions.home.navigate("/articles/42");
    await flush();
    expect(container.textContent).toBe("42");

    router.actions.article.navigate("/missing");
    await flush();
    expect(container.textContent).toBe("/missing");

    unmount(vnode);
    detach();
  });

  it("uses updated route mappings after rerendering", async () => {
    const { router, container, detach } = setup();
    const Route = defineRouteTag(router);
    const renderers = (label: string) => ({
      home: () => h("p", null, `${label}:home`),
      article: (value: { params: { id: string } }) => h("p", null, `${label}:${value.params.id}`),
      notFound: (value: { path: string }) => h("p", null, `${label}:${value.path}`),
    });
    const vnode = Route({ routes: renderers("first") });
    mount(vnode, container);
    expect(container.textContent).toBe("first:home");

    patch(vnode, Route({ routes: renderers("updated") }), container);
    expect(container.textContent).toBe("updated:home");

    router.actions.home.navigate("/articles/5");
    await flush();

    expect(container.textContent).toBe("updated:5");

    unmount(vnode);
    detach();
  });

  it("keeps route attachments isolated between instances", async () => {
    const { router, container: firstContainer, detach } = setup();
    const secondContainer = document.createElement("div");
    document.body.appendChild(secondContainer);
    const Route = defineRouteTag(router);
    const renderers = (label: string) => ({
      home: () => h("p", null, `${label}:home`),
      article: (value: { params: { id: string } }) => h("p", null, `${label}:${value.params.id}`),
      notFound: (value: { path: string }) => h("p", null, `${label}:${value.path}`),
    });
    const first = Route({ routes: renderers("first") });
    const second = Route({ routes: renderers("second") });
    mount(first, firstContainer);
    mount(second, secondContainer);

    patch(first, Route({ routes: renderers("updated") }), firstContainer);
    router.actions.home.navigate("/articles/1");
    await flush();

    expect(firstContainer.textContent).toBe("updated:1");
    expect(secondContainer.textContent).toBe("second:1");

    unmount(first);
    router.actions.article.navigate("/articles/2");
    await flush();

    expect(secondContainer.textContent).toBe("second:2");
    expect(firstContainer.textContent).toBe("");

    unmount(second);
    detach();
  });
});

describe("defineWhenTag", () => {
  it("runs children setup once per route entry and aborts on leave", async () => {
    const { router, container, detach } = setup();
    const RouterWhen = defineWhenTag(router);
    const signals: AbortSignal[] = [];
    const vnode = h(
      "main",
      null,
      RouterWhen({
        state: "article",
        children: (initial, signal) => {
          signals.push(signal);
          return (value) => h("p", null, `${initial.value.params.id}:${value.params.id}`);
        },
      }),
      RouterWhen({
        state: "home",
        render: () => h("p", null, "home"),
      }),
    );
    mount(vnode, container);
    expect(container.textContent).toBe("home");
    expect(signals).toHaveLength(0);

    router.actions.home.navigate("/articles/1");
    await flush();
    expect(signals).toHaveLength(1);
    expect(container.textContent).toBe("1:1");

    router.actions.article.navigate("/articles/2?tab=x");
    await flush();
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);
    expect(container.textContent).toBe("1:2");

    router.actions.article.navigate("/");
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("home");

    router.actions.home.navigate("/articles/3");
    await flush();
    expect(signals).toHaveLength(2);
    expect(container.textContent).toBe("3:3");

    unmount(vnode);
    expect(signals[1].aborted).toBe(true);
    detach();
  });
});
