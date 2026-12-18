import {
  createMount,
  createWhen,
  h,
  type ElementProps,
  type VNode,
  type WhenContent,
} from "@nase/jsx";
import type { RouterRoutes, RouterSnapshot } from "./match";
import type { RouterActionsMap, RouterMachine } from "./router";

export type LinkProps = ElementProps<HTMLAnchorElement> & {
  readonly href: string;
  readonly replace?: boolean;
};

export type LinkTag = (props: LinkProps) => VNode;

export type RouteRenderers<R extends RouterRoutes> = {
  [K in RouterSnapshot<R>["state"]]: (
    value: Extract<RouterSnapshot<R>, { state: K }> extends { value: infer V } ? V : undefined,
  ) => VNode;
};

function isInterceptableHref(target: URL): boolean {
  return ["http:", "https:"].includes(target.protocol) && target.origin === window.location.origin;
}

function isDownload(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

export function defineLinkTag<R extends RouterRoutes>(router: RouterMachine<R>): LinkTag {
  return (props) => {
    const { href, replace, ...rest } = props;
    const onClick = (event: PointerEvent & { currentTarget: HTMLAnchorElement }) => {
      const userOnClick = rest.onClick;
      if (typeof userOnClick === "function") {
        userOnClick(event);
      }
      if (event.defaultPrevented) {
        return;
      }
      if (event.button !== 0) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      if (typeof rest.target === "string" && rest.target !== "_self") {
        return;
      }
      if (isDownload(rest.download)) {
        return;
      }
      const target = new URL(event.currentTarget.href);
      if (!isInterceptableHref(target)) {
        return;
      }
      event.preventDefault();
      const snapshot = router.getSnapshot();
      router.actions[snapshot.state].navigate(`${target.pathname}${target.search}${target.hash}`, {
        replace: replace === true,
      });
    };
    return h("a", { ...rest, href, onClick });
  };
}

export function defineRouteTag<R extends RouterRoutes>(
  router: RouterMachine<R>,
): (props: { readonly routes: RouteRenderers<R> }) => VNode {
  const RouteMount = createMount(router);
  return (props) =>
    RouteMount({
      render: (snapshot) => {
        const renderers = props.routes as unknown as Record<string, (value: unknown) => VNode>;
        return renderers[snapshot.state](snapshot.value);
      },
    });
}

export type WhenTag<R extends RouterRoutes> = <S extends (keyof R & string) | "notFound">(
  props: { readonly state: S } & WhenContent<RouterSnapshot<R>, RouterActionsMap<R>, S>,
) => VNode;

export function defineWhenTag<R extends RouterRoutes>(router: RouterMachine<R>): WhenTag<R> {
  return createWhen<RouterSnapshot<R>, RouterActionsMap<R>>(router) as unknown as WhenTag<R>;
}
