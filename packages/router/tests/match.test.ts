import { describe, expect, it } from "vite-plus/test";
import { matchRoute } from "../src/match";

const routes = {
  home: "/",
  articles: "/articles",
  article: "/articles/:id",
  comment: "/articles/:id/comments/:commentId",
  about: "/about",
} as const;

describe("matchRoute", () => {
  it("matches the root route", () => {
    const snapshot = matchRoute(routes, "/");

    expect(snapshot.state).toBe("home");
    expect(snapshot.value.path).toBe("/");
    expect(snapshot.value.url).toBe("/");
    expect(snapshot.value.params).toEqual({});
    expect(snapshot.value.query.toString()).toBe("");
    expect(snapshot.value.hash).toBe("");
    expect(snapshot.value.replace).toBe(false);
  });

  it("keeps query and hash", () => {
    const snapshot = matchRoute(routes, "/articles?page=2#top");

    expect(snapshot.state).toBe("articles");
    expect(snapshot.value.path).toBe("/articles");
    expect(snapshot.value.url).toBe("/articles?page=2#top");
    expect(snapshot.value.query.get("page")).toBe("2");
    expect(snapshot.value.hash).toBe("#top");
  });

  it("extracts a single parameter", () => {
    const snapshot = matchRoute(routes, "/articles/42");

    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("42");
  });

  it("extracts multiple parameters", () => {
    const snapshot = matchRoute(routes, "/articles/7/comments/9");

    expect(snapshot.state).toBe("comment");
    expect(snapshot.state === "comment" ? snapshot.value.params.id : null).toBe("7");
    expect(snapshot.state === "comment" ? snapshot.value.params.commentId : null).toBe("9");
  });

  it("decodes parameters", () => {
    const snapshot = matchRoute(routes, "/articles/hello%20world");

    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("hello world");
  });

  it("keeps malformed parameters encoded", () => {
    const snapshot = matchRoute(routes, "/articles/%E0%A4%A");

    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("%E0%A4%A");
  });

  it("falls back to notFound", () => {
    const snapshot = matchRoute(routes, "/missing?x=1#part");

    expect(snapshot.state).toBe("notFound");
    expect(snapshot.value.path).toBe("/missing");
    expect(snapshot.value.url).toBe("/missing?x=1#part");
    expect(snapshot.value.params).toEqual({});
    expect(snapshot.value.query.get("x")).toBe("1");
    expect(snapshot.value.hash).toBe("#part");
  });

  it("prefers a static segment over a parameter", () => {
    const snapshot = matchRoute(
      { article: "/articles/:id", about: "/articles/about" } as const,
      "/articles/about",
    );

    expect(snapshot.state).toBe("about");
  });

  it("keeps definition order for equal specificity", () => {
    const snapshot = matchRoute({ first: "/:left/b", second: "/a/:right" } as const, "/a/b");

    expect(snapshot.state).toBe("first");
  });

  it("ignores a trailing slash", () => {
    const snapshot = matchRoute(routes, "/articles/");

    expect(snapshot.state).toBe("articles");
    expect(snapshot.value.path).toBe("/articles/");
  });

  it("treats an empty url as the root", () => {
    const snapshot = matchRoute(routes, "");

    expect(snapshot.state).toBe("home");
    expect(snapshot.value.url).toBe("/");
  });

  it("accepts a hash only url", () => {
    const snapshot = matchRoute(routes, "#section");

    expect(snapshot.state).toBe("home");
    expect(snapshot.value.url).toBe("/#section");
  });

  it("accepts a query only url", () => {
    const snapshot = matchRoute(routes, "?page=1");

    expect(snapshot.state).toBe("home");
    expect(snapshot.value.url).toBe("/?page=1");
  });

  it("rejects paths with a different length", () => {
    const snapshot = matchRoute(routes, "/articles/1/comments");

    expect(snapshot.state).toBe("notFound");
  });

  it("rejects paths with a different static segment", () => {
    const snapshot = matchRoute(routes, "/about/x");

    expect(snapshot.state).toBe("notFound");
  });

  it("normalizes dot segments before matching and reporting", () => {
    const snapshot = matchRoute(routes, "/articles/1/../2?tab=code#top");

    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("2");
    expect(snapshot.value.path).toBe("/articles/2");
    expect(snapshot.value.url).toBe("/articles/2?tab=code#top");
    expect(snapshot.value.query.get("tab")).toBe("code");
    expect(snapshot.value.hash).toBe("#top");
  });

  it("normalizes encoded dot segments", () => {
    const snapshot = matchRoute(routes, "/articles/1/%2e%2e/3");

    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("3");
    expect(snapshot.value.path).toBe("/articles/3");
  });

  it("keeps a leading double slash as part of the path", () => {
    const snapshot = matchRoute(routes, "//articles/4");

    expect(snapshot.state).toBe("article");
    expect(snapshot.state === "article" ? snapshot.value.params.id : null).toBe("4");
    expect(snapshot.value.path).toBe("//articles/4");
    expect(snapshot.value.url).toBe("//articles/4");
  });

  it("matches decoded static pattern segments", () => {
    const encoded = {
      greeting: "/hello%20world",
      price: "/price/100%25",
      cafe: "/caf%C3%A9",
    } as const;

    expect(matchRoute(encoded, "/hello%20world").state).toBe("greeting");
    expect(matchRoute(encoded, "/price/100%25").state).toBe("price");
    expect(matchRoute(encoded, "/caf%C3%A9").state).toBe("cafe");
  });

  it("canonicalizes route patterns before matching", () => {
    const canonical = {
      about: "/articles/../about",
      article: "articles\\:id",
    } as const;

    expect(matchRoute(canonical, "/about").state).toBe("about");
    const snapshot = matchRoute(canonical, "/articles/7");
    expect(snapshot.state).toBe("article");
    expect(
      snapshot.state === "article" ? (snapshot.value.params as Record<string, string>).id : null,
    ).toBe("7");
  });

  it("matches a trailing optional parameter with and without a value", () => {
    const optional = { router: "/router/:id?" } as const;

    const without = matchRoute(optional, "/router");
    expect(without.state).toBe("router");
    expect(without.value.params).toEqual({});
    expect(Object.hasOwn(without.value.params, "id")).toBe(false);

    const withValue = matchRoute(optional, "/router/alpha");
    expect(withValue.state).toBe("router");
    expect(withValue.state === "router" ? withValue.value.params.id : null).toBe("alpha");

    expect(matchRoute(optional, "/router/alpha/beta").state).toBe("notFound");
    expect(matchRoute(optional, "/other").state).toBe("notFound");
  });

  it("fills multiple trailing optional parameters from the left", () => {
    const optional = { pair: "/pair/:left?/:right?" } as const;

    expect(matchRoute(optional, "/pair").value.params).toEqual({});
    expect(matchRoute(optional, "/pair/a").value.params).toEqual({ left: "a" });
    expect(matchRoute(optional, "/pair/a/b").value.params).toEqual({ left: "a", right: "b" });
  });

  it("prefers a required route over an optional one for the same path", () => {
    const snapshot = matchRoute({ optional: "/router/:id?", index: "/router" } as const, "/router");

    expect(snapshot.state).toBe("index");
  });

  it("rejects optional parameters that are not trailing", () => {
    expect(() => matchRoute({ bad: "/:lang?/about" } as const, "/about")).toThrow(
      'Optional parameters must be trailing segments in route "bad": /:lang?/about',
    );
    expect(() => matchRoute({ bad: "/:lang?/:id" } as const, "/en/1")).toThrow(
      "Optional parameters must be trailing",
    );
  });

  it("stores prototype-sensitive parameter names as own properties", () => {
    const snapshot = matchRoute({ proto: "/:__proto__" } as const, "/value");

    expect(snapshot.state).toBe("proto");
    if (snapshot.state === "proto") {
      const params = snapshot.value.params as Record<string, string>;
      expect(Object.getPrototypeOf(params)).toBeNull();
      expect(Object.hasOwn(params, "__proto__")).toBe(true);
      expect(params.__proto__).toBe("value");
    }
  });
});
