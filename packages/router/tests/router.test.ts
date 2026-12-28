import { describe, expect, it } from "vite-plus/test";
import { when } from "nase";
import { createRouterMachine } from "../src/router";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const routes = { home: "/", article: "/articles/:id" } as const;

describe("createRouterMachine", () => {
  it("starts at the root route", () => {
    const router = createRouterMachine(routes);
    const snapshot = router.getSnapshot();

    expect(snapshot.state).toBe("home");
    expect(snapshot.value.path).toBe("/");
    expect(snapshot.value.params).toEqual({});
  });

  it("navigates to a parameterized route", () => {
    const router = createRouterMachine(routes);

    router.actions.home.navigate("/articles/42?tab=code#top");

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("42");
    expect(snapshot.state === "article" ? snapshot.value.query.get("tab") : null).toBe("code");
    expect(snapshot.state === "article" ? snapshot.value.hash : null).toBe("#top");
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(false);
  });

  it("marks replacements", () => {
    const router = createRouterMachine(routes);

    router.actions.home.navigate("/articles/1", { replace: true });

    const snapshot = router.getSnapshot();
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(true);
  });

  it("accepts options without replace", () => {
    const router = createRouterMachine(routes);

    router.actions.home.navigate("/articles/1", {});

    const snapshot = router.getSnapshot();
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(false);
  });

  it("keeps the snapshot when the url does not change", () => {
    const router = createRouterMachine(routes);
    const before = router.getSnapshot();

    router.actions.home.navigate("/");

    expect(router.getSnapshot()).toBe(before);
  });

  it("resolves a hash-only navigate against the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1?tab=code");

    router.actions.article.navigate("#section");

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.value.url).toBe("/articles/1?tab=code#section");
  });

  it("resolves a query-only navigate against the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1?tab=code#top");

    router.actions.article.navigate("?tab=info");

    expect(router.getSnapshot().value.url).toBe("/articles/1?tab=info");
  });

  it("resolves an empty navigate against the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1?tab=code#top");

    router.actions.article.navigate("");

    expect(router.getSnapshot().value.url).toBe("/articles/1?tab=code");
  });

  it("resolves a relative path against the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1");

    router.actions.article.navigate("2");

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("2");
  });

  it("resolves a parent-relative path against the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1");

    router.actions.article.navigate("../");

    expect(router.getSnapshot().state).toBe("home");
    expect(router.getSnapshot().value.url).toBe("/");
  });

  it("keeps double-slash paths as-is", () => {
    const router = createRouterMachine(routes);

    router.actions.home.navigate("//articles/7");

    expect(router.getSnapshot().value.url).toBe("//articles/7");
  });

  it("keeps the snapshot when a relative navigate lands on the current url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1?tab=code#top");
    const before = router.getSnapshot();

    router.actions.article.navigate("#top");
    router.actions.article.navigate("1?tab=code#top");

    expect(router.getSnapshot()).toBe(before);
  });

  it("marks replacements on relative navigates", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/1");

    router.actions.article.navigate("#section", { replace: true });

    const snapshot = router.getSnapshot();
    expect(snapshot.value.url).toBe("/articles/1#section");
    expect(snapshot.state === "article" ? snapshot.value.replace : null).toBe(true);
  });

  it("syncs to an external url", () => {
    const router = createRouterMachine(routes);

    router.actions.home.sync("/articles/7");

    const snapshot = router.getSnapshot();
    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("7");
  });

  it("keeps the snapshot when sync repeats the url", () => {
    const router = createRouterMachine(routes);
    router.actions.home.navigate("/articles/7");
    const before = router.getSnapshot();

    router.actions.article.sync("/articles/7");

    expect(router.getSnapshot()).toBe(before);
  });

  it("rejects a route named notFound", () => {
    expect(() =>
      // @ts-expect-error notFound is reserved for the not-found state
      createRouterMachine({ home: "/", notFound: "/missing" }),
    ).toThrow('Route name "notFound" is reserved for the not-found state');
  });

  it("falls back to notFound and leaves it again", () => {
    const router = createRouterMachine(routes);

    router.actions.home.navigate("/missing");

    expect(router.getSnapshot().state).toBe("notFound");

    router.actions.notFound.navigate("/");

    expect(router.getSnapshot().state).toBe("home");
  });

  it("notifies attached users", async () => {
    const router = createRouterMachine(routes);
    const states: string[] = [];

    router.attach((_initial, _signal) => (snapshot) => {
      states.push(snapshot.state);
    });

    router.actions.home.navigate("/articles/1");
    await flush();

    expect(states).toEqual(["home", "article"]);
  });

  it("supports routes named __proto__", () => {
    const protoRoutes = { ["__proto__"]: "/proto", home: "/" } as const;
    const router = createRouterMachine(protoRoutes);

    router.actions.home.navigate("/proto");
    expect(router.getSnapshot().state).toBe("__proto__");

    router.actions["__proto__"].navigate("/");
    expect(router.getSnapshot().state).toBe("home");
  });

  it("restarts when handlers for route values", async () => {
    const router = createRouterMachine(routes);
    const ids: string[] = [];
    const signals: AbortSignal[] = [];

    const detach = router.attach(
      when("article", (value, _actions, signal) => {
        ids.push(value.params.id);
        signals.push(signal);
      }),
    );

    router.actions.home.navigate("/articles/1");
    await flush();
    expect(ids).toEqual(["1"]);
    expect(signals[0].aborted).toBe(false);

    router.actions.article.navigate("/articles/2");
    await flush();
    expect(ids).toEqual(["1", "2"]);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    router.actions.article.navigate("/");
    await flush();
    expect(signals[1].aborted).toBe(true);

    detach();
  });
});
