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
});
