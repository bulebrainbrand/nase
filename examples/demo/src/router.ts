import { createMount } from "@nase/jsx";
import { createRouterMachine, defineLinkTag, defineRouteTag } from "@nase/router";

export const routes = {
  home: "/",
  article: "/article",
  playground: "/playground",
  routerIndex: "/router",
  routerDetail: "/router/:id",
} as const;

export const router = createRouterMachine(routes);
export const Link = defineLinkTag(router);
export const Route = defineRouteTag(router);
export const RouterMount = createMount(router);

export type SiteName = keyof typeof routes | "notFound";
