import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { RouterSnapshot } from "../src/match";
import { attachHistory, createHistoryUser } from "../src/history";
import { createRouterMachine, type RouterActionsMap } from "../src/router";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const routes = { home: "/", article: "/articles/:id" } as const;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("attachHistory", () => {
  it("syncs the current location without writing history", () => {
    window.history.replaceState(null, "", "/articles/42?tab=code#top");
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    const router = createRouterMachine(routes);

    const detach = attachHistory(router);

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("42");
    expect(snapshot.state === "article" ? snapshot.value.query.get("tab") : null).toBe("code");
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    detach();
  });

  it("pushes on navigate and follows popstate", async () => {
    const push = vi.spyOn(window.history, "pushState");
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/1");
    await flush();

    expect(push).toHaveBeenCalledWith(null, "", "/articles/1");
    expect(window.location.pathname).toBe("/articles/1");

    window.history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(router.getSnapshot().state).toBe("home");

    detach();
  });

  it("replaces history when requested and preserves the entry state", async () => {
    window.history.replaceState({ scroll: 12 }, "", "/");
    const replace = vi.spyOn(window.history, "replaceState");
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/2", { replace: true });
    await flush();

    expect(replace).toHaveBeenCalledWith({ scroll: 12 }, "", "/articles/2");
    expect(window.history.state).toEqual({ scroll: 12 });
    expect(window.location.pathname).toBe("/articles/2");

    detach();
  });

  it("replaces the current entry when navigating to the same url with replace", async () => {
    const push = vi.spyOn(window.history, "pushState");
    const replace = vi.spyOn(window.history, "replaceState");
    push.mockClear();
    replace.mockClear();
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/1");
    await flush();
    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();

    router.actions.article.navigate("/articles/1", { replace: true });
    await flush();

    const replaced = router.getSnapshot();
    expect(replaced.state === "article" ? replaced.value.replace : null).toBe(true);
    expect(replace).toHaveBeenCalledWith(null, "", "/articles/1");
    expect(push).toHaveBeenCalledTimes(1);

    router.actions.article.navigate("/articles/1");
    await flush();

    const snapshot = router.getSnapshot();
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(false);
    expect(push).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);

    detach();
  });

  it("removes the popstate listener on detach", async () => {
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);
    detach();

    window.history.replaceState(null, "", "/articles/9");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(router.getSnapshot().state).toBe("home");
  });

  it("uses the current route action for popstate before pending notifications", async () => {
    const push = vi.spyOn(window.history, "pushState");
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/1");
    window.history.replaceState(null, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    expect(router.getSnapshot().state).toBe("home");
    expect(window.location.pathname).toBe("/");
    expect(push).not.toHaveBeenCalled();

    detach();
  });

  it("writes canonical dot-segment destinations", async () => {
    const push = vi.spyOn(window.history, "pushState");
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/1/../2");
    await flush();

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("2");
    expect(snapshot.value.path).toBe("/articles/2");
    expect(snapshot.value.url).toBe("/articles/2");
    expect(window.location.pathname).toBe("/articles/2");
    expect(push).toHaveBeenCalledWith(null, "", "/articles/2");

    detach();
  });

  it("keeps double-slash paths on the current origin", async () => {
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("//articles/7");
    await flush();
    expect(router.getSnapshot().value.url).toBe("//articles/7");
    expect(window.location.pathname).toBe("//articles/7");

    router.actions.article.navigate("//articles/8?tab=code#top");
    await flush();
    expect(router.getSnapshot().value.url).toBe("//articles/8?tab=code#top");
    expect(window.location.pathname).toBe("//articles/8");
    expect(window.location.search).toBe("?tab=code");
    expect(window.location.hash).toBe("#top");

    detach();
  });

  it("recovers from rejected writes and retries later navigation", async () => {
    const push = vi.spyOn(window.history, "pushState").mockImplementationOnce(() => {
      throw new DOMException("blocked");
    });
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);
    const states: string[] = [];
    router.attach((_initial, _signal) => (snapshot) => {
      states.push(snapshot.state);
    });

    router.actions.home.navigate("/articles/1");
    await flush();

    expect(router.getSnapshot().state).toBe("home");
    expect(window.location.pathname).toBe("/");
    expect(states).toContain("home");

    router.actions.home.navigate("/articles/1");
    await flush();

    expect(router.getSnapshot().state).toBe("article");
    expect(window.location.pathname).toBe("/articles/1");
    expect(push).toHaveBeenCalledTimes(2);

    detach();
  });

  it("accepts a history user directly with a current-actions resolver", async () => {
    const router = createRouterMachine(routes);
    const user = createHistoryUser<RouterSnapshot<typeof routes>, RouterActionsMap<typeof routes>>(
      window,
      () => router.actions[router.getSnapshot().state],
    );

    const detach = router.attach(user);

    expect(router.getSnapshot().state).toBe("home");

    router.actions.home.navigate("/articles/5");
    window.history.replaceState(null, "", "/articles/9");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await flush();

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("9");

    detach();
  });

  it("falls back to the latest snapshot actions when invoked without a resolver", () => {
    const first = { sync: vi.fn() };
    const second = { sync: vi.fn() };
    const user = createHistoryUser<
      RouterSnapshot<typeof routes>,
      RouterActionsMap<typeof routes>
    >();
    const controller = new AbortController();
    const update = user(
      { state: "home", value: { url: "/", path: "/", replace: false }, actions: first } as never,
      controller.signal,
    );

    window.history.replaceState(null, "", "/articles/1");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(first.sync).toHaveBeenCalledWith("/articles/1");

    update({
      state: "article",
      value: { url: "/articles/1", path: "/articles/1", replace: false },
      actions: second,
    } as never);

    window.history.replaceState(null, "", "/articles/2");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(second.sync).toHaveBeenCalledWith("/articles/2");

    controller.abort();
  });
});
