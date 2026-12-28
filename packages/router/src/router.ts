import { createMachine, type Machine, type Snapshot, type StatesByState } from "nase";
import {
  compileRoutes,
  resolveRoute,
  type CompiledRoute,
  type RouterRoutes,
  type RouterSnapshot,
  type RouterValues,
  type ValidRoutes,
} from "./match";

export type NavigateOptions = { readonly replace?: boolean };

export type RouterActions = {
  navigate(to: string, options?: NavigateOptions): void;
  sync(url: string): void;
};

export type RouterActionsMap<R extends RouterRoutes> = {
  [K in (keyof R & string) | "notFound"]: RouterActions;
};

export type RouterMachine<R extends RouterRoutes> = Machine<RouterSnapshot<R>, RouterActionsMap<R>>;

type RuntimeSnapshot = {
  readonly state: string;
  readonly value: { readonly url: string };
};

function resolveNext(
  compiled: readonly CompiledRoute[],
  url: string,
  replace: boolean,
  curr?: RuntimeSnapshot,
): RuntimeSnapshot {
  const next = resolveRoute(compiled, url, replace);
  if (curr && curr.state === next.state && curr.value.url === next.value.url) {
    return curr;
  }
  return next;
}

function resolveRelative(to: string, currUrl: string): string {
  if (to.startsWith("/")) {
    return to;
  }
  const resolved = new URL(to, `http://nase.invalid${currUrl}`);
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

function transitionsFor(compiled: readonly CompiledRoute[]) {
  return {
    navigate: (curr: RuntimeSnapshot, to: string, options?: NavigateOptions) =>
      resolveNext(compiled, resolveRelative(to, curr.value.url), options?.replace === true, curr),
    sync: (curr: RuntimeSnapshot, url: string) => resolveNext(compiled, url, false, curr),
  };
}

export function createRouterMachine<const R extends RouterRoutes>(
  routes: R & ValidRoutes<R>,
): RouterMachine<R> {
  const compiled = compileRoutes(routes);
  const states = Object.create(null) as Record<
    string,
    { transitions: ReturnType<typeof transitionsFor> }
  >;
  for (const state of Object.keys(routes)) {
    states[state] = { transitions: transitionsFor(compiled) };
  }
  states.notFound = { transitions: transitionsFor(compiled) };
  const machine = createMachine<RouterValues<R>, StatesByState<RouterValues<R>>>({
    initial: resolveNext(compiled, "/", false) as unknown as Snapshot<RouterValues<R>>,
    states: states as unknown as StatesByState<RouterValues<R>>,
  });
  return machine as unknown as RouterMachine<R>;
}
