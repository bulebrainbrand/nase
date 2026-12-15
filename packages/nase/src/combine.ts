import type { Machine, Snapshot, User } from "./machine";

export type StateOf<M extends Machine<any, any, any>> =
  M extends Machine<infer S, any, any> ? S : never;

export type ValueOf<M extends Machine<any, any, any>> =
  M extends Machine<any, infer V, any> ? V : never;

type CombinedState<
  M1 extends Machine<any, any, any>,
  M2 extends Machine<any, any, any>,
> = readonly [StateOf<M1>, StateOf<M2>];

type CombinedValue<
  M1 extends Machine<any, any, any>,
  M2 extends Machine<any, any, any>,
> = readonly [ValueOf<M1>, ValueOf<M2>];

type CombinedSnapshot<
  M1 extends Machine<any, any, any>,
  M2 extends Machine<any, any, any>,
> = Snapshot<CombinedState<M1, M2>, CombinedValue<M1, M2>>;

type Listener<M1 extends Machine<any, any, any>, M2 extends Machine<any, any, any>> = {
  update: (state: CombinedState<M1, M2>, value: CombinedValue<M1, M2>) => void;
  state: CombinedState<M1, M2>;
  value: CombinedValue<M1, M2>;
};

function sameTuple(a: readonly unknown[], b: readonly unknown[]): boolean {
  return Object.is(a[0], b[0]) && Object.is(a[1], b[1]);
}

export function combine<M1 extends Machine<any, any, any>, M2 extends Machine<any, any, any>>(
  m1: M1,
  m2: M2,
): Machine<CombinedState<M1, M2>, CombinedValue<M1, M2>, Record<string, never>> {
  const actions = Object.freeze({}) as Record<string, never>;
  const listeners = new Set<Listener<M1, M2>>();
  let sources: AbortController | null = null;
  let flushScheduled = false;

  const read = (): CombinedSnapshot<M1, M2> => {
    const first = m1.getSnapshot();
    const second = m2.getSnapshot();
    return {
      state: [first.state, second.state] as const,
      value: [first.value, second.value] as const,
    };
  };

  const notify = () => {
    if (flushScheduled) {
      return;
    }
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      for (const listener of Array.from(listeners)) {
        const snapshot = read();
        if (
          sameTuple(listener.state, snapshot.state) &&
          sameTuple(listener.value, snapshot.value)
        ) {
          continue;
        }
        listener.state = snapshot.state;
        listener.value = snapshot.value;
        listener.update(snapshot.state, snapshot.value);
      }
    });
  };

  const subscribe = () => {
    const controller = new AbortController();
    sources = controller;
    let ready = false;
    const sourceUser: User<any, any, any> = () => () => {
      if (ready) {
        notify();
      }
    };
    m1.attach(sourceUser, controller.signal);
    m2.attach(sourceUser, controller.signal);
    ready = true;
  };

  const unsubscribe = () => {
    sources!.abort();
    sources = null;
  };

  const attach = (
    user: User<CombinedState<M1, M2>, CombinedValue<M1, M2>, Record<string, never>>,
    externalSignal?: AbortSignal,
  ): (() => void) => {
    if (externalSignal?.aborted) {
      return () => {};
    }
    const controller = new AbortController();
    const handleExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
    const initial = read();
    const update = user(initial.state, initial.value, actions, controller.signal);
    const listener: Listener<M1, M2> = {
      update,
      state: initial.state,
      value: initial.value,
    };
    listeners.add(listener);
    if (listeners.size === 1) {
      subscribe();
    }
    const latest = read();
    listener.state = latest.state;
    listener.value = latest.value;
    update(latest.state, latest.value);
    controller.signal.addEventListener(
      "abort",
      () => {
        listeners.delete(listener);
        externalSignal?.removeEventListener("abort", handleExternalAbort);
        if (listeners.size === 0) {
          unsubscribe();
        }
      },
      { once: true },
    );
    return () => controller.abort();
  };

  return {
    actions,
    getSnapshot: read,
    attach,
  };
}
