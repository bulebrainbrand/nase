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

function historyWriteUrl(win: Window, url: string): string {
  if (!url.startsWith("//")) {
    return url;
  }
  const hashIndex = url.indexOf("#");
  const hash = hashIndex === -1 ? "" : url.slice(hashIndex);
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  const search = queryIndex === -1 ? "" : withoutHash.slice(queryIndex);
  const pathname = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const target = new URL(win.location.href);
  target.pathname = pathname;
  target.search = search;
  target.hash = hash;
  return target.href;
}

export function createHistoryUser<SnapshotType extends RouterHistorySnapshot, A>(
  win: Window = window,
  resolveCurrentActions?: () => RouterHistoryActions,
): User<SnapshotType, A> {
  return (initial, signal) => {
    let actions = initial.actions as unknown as RouterHistoryActions;
    let lastUrl = currentUrl(win);
    const syncCurrent = (url: string) => {
      const current = resolveCurrentActions ? resolveCurrentActions() : actions;
      current.sync(url);
    };
    const onPopState = () => {
      lastUrl = currentUrl(win);
      syncCurrent(lastUrl);
    };
    win.addEventListener("popstate", onPopState);
    signal.addEventListener(
      "abort",
      () => {
        win.removeEventListener("popstate", onPopState);
      },
      { once: true },
    );
    syncCurrent(lastUrl);
    return (snapshot) => {
      const next = snapshot as unknown as {
        readonly value: { readonly url: string; readonly replace: boolean };
        readonly actions: RouterHistoryActions;
      };
      actions = next.actions;
      if (next.value.url === lastUrl) {
        return;
      }
      const destination = next.value.url;
      try {
        if (next.value.replace) {
          win.history.replaceState(win.history.state, "", historyWriteUrl(win, destination));
        } else {
          win.history.pushState(null, "", historyWriteUrl(win, destination));
        }
        lastUrl = destination;
      } catch {
        const actualUrl = currentUrl(win);
        lastUrl = actualUrl;
        syncCurrent(actualUrl);
      }
    };
  };
}

const attachedHistories = new WeakMap<object, WeakSet<Window>>();

export function attachHistory<R extends RouterRoutes>(
  router: RouterMachine<R>,
  win: Window = window,
): () => void {
  let windows = attachedHistories.get(router);
  if (windows?.has(win)) {
    throw new Error("attachHistory: this router is already attached to this window");
  }
  const detach = router.attach(
    createHistoryUser<RouterSnapshot<R>, RouterActionsMap<R>>(
      win,
      () => router.actions[router.getSnapshot().state],
    ),
  );
  windows ??= new WeakSet();
  windows.add(win);
  attachedHistories.set(router, windows);
  let detached = false;
  return () => {
    if (detached) {
      return;
    }
    detached = true;
    windows.delete(win);
    detach();
  };
}
