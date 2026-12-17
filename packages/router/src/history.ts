import type { User } from "nase";
import type { RouterRoutes, RouterSnapshot } from "./match";
import type { RouterActionsMap, RouterMachine } from "./router";

export type RouterHistorySnapshot = {
  readonly state: unknown;
  readonly value: { readonly url: string; readonly replace: boolean };
};

export type RouterHistoryActions = {
  sync(url: string): void;
};

function currentUrl(win: Window): string {
  const { pathname, search, hash } = win.location;
  return `${pathname}${search}${hash}`;
}

export function createHistoryUser<SnapshotType extends RouterHistorySnapshot, A>(
  win: Window = window,
): User<SnapshotType, A> {
  return (initial, signal) => {
    let actions = initial.actions as unknown as RouterHistoryActions;
    let lastUrl = currentUrl(win);
    const onPopState = () => {
      lastUrl = currentUrl(win);
      actions.sync(lastUrl);
    };
    win.addEventListener("popstate", onPopState);
    signal.addEventListener(
      "abort",
      () => {
        win.removeEventListener("popstate", onPopState);
      },
      { once: true },
    );
    actions.sync(lastUrl);
    return (snapshot) => {
      const next = snapshot as unknown as {
        readonly value: { readonly url: string; readonly replace: boolean };
        readonly actions: RouterHistoryActions;
      };
      actions = next.actions;
      if (next.value.url === lastUrl) {
        return;
      }
      lastUrl = next.value.url;
      if (next.value.replace) {
        win.history.replaceState(null, "", lastUrl);
      } else {
        win.history.pushState(null, "", lastUrl);
      }
    };
  };
}

export function attachHistory<R extends RouterRoutes>(
  router: RouterMachine<R>,
  win: Window = window,
): () => void {
  return router.attach(createHistoryUser<RouterSnapshot<R>, RouterActionsMap<R>>(win));
}
