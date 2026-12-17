import { describe, expectTypeOf, it } from "vite-plus/test";
import { h, type VNode } from "@nase/jsx";
import { when } from "nase";
import { defineLinkTag, defineRouteTag } from "../src/jsx";
import { matchRoute } from "../src/match";
import { createRouterMachine, type RouterActionsMap } from "../src/router";

const routes = {
  home: "/",
  article: "/articles/:id",
  comment: "/articles/:id/comments/:commentId",
} as const;

describe("router types", () => {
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

  it("types link props", () => {
    const router = createRouterMachine(routes);
    const Link = defineLinkTag(router);

    const vnode = Link({ href: "/articles/1", replace: true, children: "Article" });

    expectTypeOf(vnode).toEqualTypeOf<VNode>();
  });
});
