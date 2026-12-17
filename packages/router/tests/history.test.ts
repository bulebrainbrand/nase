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

  it("replaces history when requested", async () => {
    const replace = vi.spyOn(window.history, "replaceState");
    const router = createRouterMachine(routes);
    const detach = attachHistory(router);

    router.actions.home.navigate("/articles/2", { replace: true });
    await flush();

    expect(replace).toHaveBeenCalledWith(null, "", "/articles/2");
    expect(window.location.pathname).toBe("/articles/2");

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

  it("accepts a history user directly", () => {
    const router = createRouterMachine(routes);
    const user = createHistoryUser<
      RouterSnapshot<typeof routes>,
      RouterActionsMap<typeof routes>
    >();

    const detach = router.attach(user);

    expect(router.getSnapshot().state).toBe("home");

    detach();
  });
});
