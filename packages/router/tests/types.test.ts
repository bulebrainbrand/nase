import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { h, type VNode } from "@nase/jsx";
import { when } from "nase";
import { defineLinkTag, defineRouteTag, defineWhenTag } from "../src/jsx";
import { matchRoute, type NotFoundValue, type RouteValue, type RouteValueFor } from "../src/match";
import { createRouterMachine, type RouterActionsMap } from "../src/router";

const routes = {
  home: "/",
  article: "/articles/:id",
  comment: "/articles/:id/comments/:commentId",
} as const;

describe("router types", () => {
  it("reserves the notFound route name", () => {
    expect(() =>
      // @ts-expect-error notFound is reserved for the not-found state
      matchRoute({ home: "/", notFound: "/missing" }, "/"),
    ).toThrow('Route name "notFound" is reserved for the not-found state');
    expect(() =>
      // @ts-expect-error notFound is reserved for the not-found state
      createRouterMachine({ home: "/", notFound: "/missing" }),
    ).toThrow('Route name "notFound" is reserved for the not-found state');
  });

  it("rejects percent signs in parameter names", () => {
    expect(() =>
      // @ts-expect-error param names must not contain %
      matchRoute({ spaced: "/:a%20b" }, "/value"),
    ).toThrow('Parameter names must not contain "%" in route "spaced": /:a%20b');
    expect(() =>
      // @ts-expect-error param names must not contain %
      matchRoute({ pair: "/:left/:right%20name" }, "/a/b"),
    ).toThrow('Parameter names must not contain "%" in route "pair": /:left/:right%20name');
    expect(() =>
      // @ts-expect-error param names must not contain %
      matchRoute({ maybe: "/:a%20b?" }, "/value"),
    ).toThrow('Parameter names must not contain "%" in route "maybe": /:a%20b?');
    expect(() =>
      // @ts-expect-error param names must not contain %
      createRouterMachine({ spaced: "/:a%20b" }),
    ).toThrow('Parameter names must not contain "%" in route "spaced": /:a%20b');
    const spaced = matchRoute({ spaced: "/:a b" } as const, "/value");
    expect(spaced.state === "spaced" ? spaced.value.params["a b"] : null).toBe("value");
    const dynamic: Record<string, string> = { article: "/articles/:id" };
    expect(matchRoute(dynamic, "/articles/42").state).toBe("article");
  });

  it("narrows route values", () => {
    const snapshot = matchRoute(routes, "/articles/42");

    expectTypeOf(snapshot.state).toEqualTypeOf<"home" | "article" | "comment" | "notFound">();
    type Article = Extract<typeof snapshot, { state: "article" }>;
    type Comment = Extract<typeof snapshot, { state: "comment" }>;
    type Home = Extract<typeof snapshot, { state: "home" }>;
    expectTypeOf<Article["value"]["params"]["id"]>().toEqualTypeOf<string>();
    expectTypeOf<Comment["value"]["params"]["commentId"]>().toEqualTypeOf<string>();
    expectTypeOf<Home["value"]["params"]>().toEqualTypeOf<Record<never, never>>();
  });

  it("derives route values from routes and state names", () => {
    expectTypeOf<RouteValueFor<typeof routes, "article">>().toEqualTypeOf<
      RouteValue<"/articles/:id">
    >();
    expectTypeOf<RouteValueFor<typeof routes, "home" | "article">>().toEqualTypeOf<
      RouteValue<"/"> | RouteValue<"/articles/:id">
    >();
    expectTypeOf<RouteValueFor<typeof routes, "notFound">>().toEqualTypeOf<NotFoundValue>();
    expectTypeOf<
      RouteValueFor<typeof routes, "comment">["params"]["commentId"]
    >().toEqualTypeOf<string>();
  });

  it("types optional parameters as optional", () => {
    const optionalRoutes = {
      router: "/router/:id?",
      pair: "/pair/:left/:right?",
    } as const;

    const routerParams = null as unknown as RouteValueFor<
      typeof optionalRoutes,
      "router"
    >["params"];
    expectTypeOf(routerParams).toExtend<{ readonly id?: string }>();
    expectTypeOf<{ readonly id?: string }>().toExtend<typeof routerParams>();
    const pairParams = null as unknown as RouteValueFor<typeof optionalRoutes, "pair">["params"];
    expectTypeOf(pairParams).toExtend<{ readonly left: string; readonly right?: string }>();
    expectTypeOf<{ readonly left: string; readonly right?: string }>().toExtend<
      typeof pairParams
    >();
    expectTypeOf<RouteValueFor<typeof optionalRoutes, "router">["params"]["id"]>().toEqualTypeOf<
      string | undefined
    >();
  });

  it("types state-scoped actions", () => {
    type ArticleActions = RouterActionsMap<typeof routes>["article"];
    type HomeActions = RouterActionsMap<typeof routes>["home"];

    expectTypeOf<ArticleActions["navigate"]>().parameter(0).toEqualTypeOf<string>();
    expectTypeOf<HomeActions["navigate"]>().returns.toEqualTypeOf<void>();
    expectTypeOf<RouterActionsMap<typeof routes>>().not.toBeAny();
  });

  it("types when handlers", () => {
    const router = createRouterMachine(routes);

    router.attach(
      when("article", (value) => {
        expectTypeOf(value.params.id).toEqualTypeOf<string>();
      }),
    );
  });

  it("types route renderers", () => {
    const router = createRouterMachine(routes);
    const Route = defineRouteTag(router);

    const vnode = Route({
      routes: {
        home: () => h("p", null, "home"),
        article: (value) => {
          expectTypeOf(value.params.id).toEqualTypeOf<string>();
          return h("p", null, value.params.id);
        },
        comment: (value) => {
          expectTypeOf(value.params.commentId).toEqualTypeOf<string>();
          return h("p", null, value.params.commentId);
        },
        notFound: (value) => {
          expectTypeOf(value.path).toEqualTypeOf<string>();
          return h("p", null, value.path);
        },
      },
    });

    expectTypeOf(vnode).toEqualTypeOf<VNode>();
  });

  it("types when tag content", () => {
    const router = createRouterMachine(routes);
    const RouterWhen = defineWhenTag(router);

    const renderNode = RouterWhen({
      state: "article",
      render: (value, actions) => {
        expectTypeOf(value.params.id).toEqualTypeOf<string>();
        expectTypeOf<(typeof actions)["navigate"]>().parameter(0).toEqualTypeOf<string>();
        return h("p", null, value.params.id);
      },
    });
    const childrenNode = RouterWhen({
      state: "comment",
      children: (initial, signal) => {
        expectTypeOf(initial.state).toEqualTypeOf<"comment">();
        expectTypeOf(initial.value.params.commentId).toEqualTypeOf<string>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        return (value) => h("p", null, value.params.commentId);
      },
    });
    const notFoundNode = RouterWhen({
      state: "notFound",
      render: (value) => h("p", null, value.path),
    });

    expectTypeOf(renderNode).toEqualTypeOf<VNode>();
    expectTypeOf(childrenNode).toEqualTypeOf<VNode>();
    expectTypeOf(notFoundNode).toEqualTypeOf<VNode>();
  });

  it("types link props", () => {
    const router = createRouterMachine(routes);
    const Link = defineLinkTag(router);

    const vnode = Link({ href: "/articles/1", replace: true, children: "Article" });

    expectTypeOf(vnode).toEqualTypeOf<VNode>();
  });
});
