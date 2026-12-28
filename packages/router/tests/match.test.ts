import { describe, expect, it } from "vite-plus/test";
import {
  compareRanks,
  compareIndexedRoutes,
  compileRoutes,
  firstMatchIndex,
  matchRoute,
  indexRoutes,
  matchesSegments,
  paramEntries,
  sortIndexedRoutes,
  unindexRoutes,
} from "../src/match";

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

  it("ranks segments from the left, so an earlier static segment wins", () => {
    const paramFirst = matchRoute({ first: "/:left/b", second: "/a/:right" } as const, "/a/b");
    const staticFirst = matchRoute({ second: "/a/:right", first: "/:left/b" } as const, "/a/b");

    expect(paramFirst.state).toBe("second");
    expect(staticFirst.state).toBe("second");
  });

  it("keeps definition order for a complete rank tie", () => {
    const first = matchRoute({ first: "/:left/b", second: "/:right/b" } as const, "/a/b");
    const second = matchRoute({ second: "/:right/b", first: "/:left/b" } as const, "/a/b");

    expect(first.state).toBe("first");
    expect(second.state).toBe("second");
  });

  it("lets the leftmost rank difference decide over later static segments", () => {
    const snapshot = matchRoute(
      { optional: "/x/:a/:b?", laterStatic: "/:a/:b/z" } as const,
      "/x/y/z",
    );

    expect(snapshot.state).toBe("optional");
  });

  it("prefers the root route over an optional parameter", () => {
    const rootFirst = matchRoute({ home: "/", maybe: "/:a?" } as const, "/");
    const optionalFirst = matchRoute({ maybe: "/:a?", home: "/" } as const, "/");

    expect(rootFirst.state).toBe("home");
    expect(optionalFirst.state).toBe("home");
  });

  it("ranks a required parameter over an optional one", () => {
    const snapshot = matchRoute({ optional: "/a/:b?", required: "/a/:b/:c?" } as const, "/a/x");

    expect(snapshot.state).toBe("required");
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

  it("matches decoded pattern segments and parameter names", () => {
    const encoded = {
      greeting: "/hello%20world",
      price: "/price/100%25",
      cafe: "/caf%C3%A9",
    } as const;

    expect(matchRoute(encoded, "/hello%20world").state).toBe("greeting");
    expect(matchRoute(encoded, "/price/100%25").state).toBe("price");
    expect(matchRoute(encoded, "/caf%C3%A9").state).toBe("cafe");
    expect(matchRoute({ spaced: "/:a b" } as const, "/value").value.params).toEqual({
      "a b": "value",
    });
    expect(matchRoute({ cafe: "/:café" } as const, "/value").value.params).toEqual({
      café: "value",
    });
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

  it("prefers the longer route when ranks tie up to the shorter length", () => {
    const snapshot = matchRoute({ optional: "/router/:id?", index: "/router" } as const, "/router");
    const reversed = matchRoute({ index: "/router", optional: "/router/:id?" } as const, "/router");

    expect(snapshot.state).toBe("optional");
    expect(reversed.state).toBe("optional");
  });

  it("prefers the longer route when the extra segment is optional after a parameter", () => {
    const snapshot = matchRoute({ longer: "/a/:b/:c?", shorter: "/a/:b" } as const, "/a/x");
    const reversed = matchRoute({ shorter: "/a/:b", longer: "/a/:b/:c?" } as const, "/a/x");

    expect(snapshot.state).toBe("longer");
    expect(reversed.state).toBe("longer");
  });

  it("prefers the longer route when it has two extra optional segments", () => {
    const snapshot = matchRoute({ longer: "/a/:b?/:c?", shorter: "/a" } as const, "/a");
    const reversed = matchRoute({ shorter: "/a", longer: "/a/:b?/:c?" } as const, "/a");

    expect(snapshot.state).toBe("longer");
    expect(reversed.state).toBe("longer");
  });

  it("prefers the root route over two optional parameters", () => {
    const snapshot = matchRoute({ home: "/", maybe: "/:a?/:b?" } as const, "/");
    const reversed = matchRoute({ maybe: "/:a?/:b?", home: "/" } as const, "/");

    expect(snapshot.state).toBe("home");
    expect(reversed.state).toBe("home");
  });

  it("ranks a required parameter over an optional one at the same length", () => {
    const snapshot = matchRoute({ optional: "/a/:b?", required: "/a/:b" } as const, "/a/x");
    const reversed = matchRoute({ required: "/a/:b", optional: "/a/:b?" } as const, "/a/x");

    expect(snapshot.state).toBe("required");
    expect(reversed.state).toBe("required");
  });

  it("ranks a static segment over an optional parameter at the same position", () => {
    const snapshot = matchRoute({ optional: "/a/:b?", fixed: "/a/b" } as const, "/a/b");
    const reversed = matchRoute({ fixed: "/a/b", optional: "/a/:b?" } as const, "/a/b");

    expect(snapshot.state).toBe("fixed");
    expect(reversed.state).toBe("fixed");
  });

  it("breaks complete ties by Object.keys order for integer-like route names", () => {
    const snapshot = matchRoute({ 2: "/:a", 10: "/:b", 1: "/:c" } as const, "/value");
    expect(snapshot.state).toBe("1");
  });

  it("does not treat a bare question mark or a static question mark as optional", () => {
    expect(matchRoute({ bare: "/:?" } as const, "/value").value.params).toEqual({ "?": "value" });
    expect(matchRoute({ bare: "/:?" } as const, "/").state).toBe("notFound");
    expect(matchRoute({ fixed: "/ab?" } as const, "/ab%3F").state).toBe("fixed");
    expect(matchRoute({ fixed: "/ab?" } as const, "/ab?").state).toBe("notFound");
    expect(matchRoute({ fixed: "/ab?" } as const, "/").state).toBe("notFound");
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

describe("compileRoutes", () => {
  it("compiles parameter segments with decoded names", () => {
    expect(compileRoutes({ spaced: "/:a b", cafe: "/:café" } as const)[0].segments).toEqual([
      { kind: "param", name: "a b", optional: false },
    ]);
    expect(compileRoutes({ spaced: "/:a b", cafe: "/:café" } as const)[1].segments).toEqual([
      { kind: "param", name: "café", optional: false },
    ]);
  });

  it("rejects percent signs in parameter names at runtime", () => {
    expect(() => compileRoutes({ spaced: "/:a%20b" } as const)).toThrow(
      'Parameter names must not contain "%" in route "spaced": /:a%20b',
    );
    const dynamic: Record<string, string> = { spaced: "/:a%20b" };
    expect(() => matchRoute(dynamic, "/value")).toThrow(
      'Parameter names must not contain "%" in route "spaced": /:a%20b',
    );
  });

  it("orders routes by rank and keeps registration order for complete ties", () => {
    const compiled = compileRoutes({
      param: "/:left/b",
      first: "/:a/b",
      fixed: "/a/:right",
      second: "/:c/b",
    } as const);
    expect(compiled.map((route) => route.name)).toEqual(["fixed", "param", "first", "second"]);
  });
});

describe("indexed routes", () => {
  const compiled = compileRoutes({
    param: "/:left/b",
    first: "/:a/b",
    fixed: "/a/:right",
    second: "/:c/b",
  } as const);

  it("compares by rank first and registration index on complete ties", () => {
    const indexed = indexRoutes(compiled);
    expect(indexed.map((entry) => entry.registrationIndex)).toEqual([0, 1, 2, 3]);
    expect(compareIndexedRoutes(indexed[0], indexed[1])).toBeLessThan(0);
    expect(compareIndexedRoutes(indexed[1], indexed[0])).toBeGreaterThan(0);
    expect(compareIndexedRoutes(indexed[1], indexed[2])).toBeLessThan(0);
    expect(compareIndexedRoutes(indexed[2], indexed[1])).toBeGreaterThan(0);
    expect(compareIndexedRoutes(indexed[1], indexed[1])).toBe(0);
  });

  it("sorts indexed routes and unindexes back to compiled routes", () => {
    const indexed = indexRoutes(compiled);
    const reversed = [...indexed].reverse();
    const sorted = sortIndexedRoutes(reversed);
    expect(sorted.map((entry) => entry.route.name)).toEqual(["fixed", "param", "first", "second"]);
    expect(unindexRoutes(sorted)).toEqual(compiled);
    expect(indexRoutes([])).toEqual([]);
    expect(sortIndexedRoutes([])).toEqual([]);
    expect(unindexRoutes([])).toEqual([]);
  });
});

describe("matchesSegments and paramEntries", () => {
  const route = {
    name: "article",
    segments: [
      { kind: "static", value: "articles" },
      { kind: "param", name: "id", optional: false },
      { kind: "param", name: "tab", optional: true },
    ],
    ranks: [2, 1, 0],
    optionalCount: 1,
  } as const;

  it("matches exactly the length range with all static segments equal", () => {
    expect(matchesSegments(route, ["articles", "42"])).toBe(true);
    expect(matchesSegments(route, ["articles", "42", "comments"])).toBe(true);
    expect(matchesSegments(route, ["articles"])).toBe(false);
    expect(matchesSegments(route, ["articles", "42", "comments", "extra"])).toBe(false);
    expect(matchesSegments(route, ["other", "42"])).toBe(false);
  });

  it("enumerates parameter entries in position order", () => {
    expect(paramEntries(route, ["articles", "42", "comments"])).toEqual([
      { name: "id", value: "42", position: 1 },
      { name: "tab", value: "comments", position: 2 },
    ]);
    expect(paramEntries(route, ["articles", "42"])).toEqual([
      { name: "id", value: "42", position: 1 },
    ]);
  });
});

describe("firstMatchIndex", () => {
  const compiled = compileRoutes({
    param: "/:left/b",
    first: "/:a/b",
    fixed: "/a/:right",
    second: "/:c/b",
  } as const);

  it("returns the earliest matching route among complete ties", () => {
    expect(compiled[firstMatchIndex(compiled, ["x", "b"])].name).toBe("param");
    expect(compiled[firstMatchIndex(compiled, ["a", "b"])].name).toBe("fixed");
  });

  it("returns -1 when no route matches", () => {
    expect(firstMatchIndex(compiled, ["x"])).toBe(-1);
    expect(firstMatchIndex([], ["x"])).toBe(-1);
  });
});

describe("compareRanks", () => {
  it("returns zero for equal ranks", () => {
    expect(compareRanks([], [])).toBe(0);
    expect(compareRanks([2, 1, 0], [2, 1, 0])).toBe(0);
  });

  it("puts the higher rank first at the first difference", () => {
    expect(compareRanks([2, 1], [1, 2])).toBeLessThan(0);
    expect(compareRanks([1, 2], [2, 1])).toBeGreaterThan(0);
    expect(compareRanks([2, 0], [2, 1])).toBeGreaterThan(0);
  });

  it("puts the longer ranks first when one is a prefix of the other", () => {
    expect(compareRanks([2, 1, 0], [2, 1])).toBeLessThan(0);
    expect(compareRanks([2, 1], [2, 1, 0])).toBeGreaterThan(0);
    expect(compareRanks([2], [])).toBeLessThan(0);
    expect(compareRanks([], [2])).toBeGreaterThan(0);
  });
});
