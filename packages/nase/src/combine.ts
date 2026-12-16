import type { Machine, NoActions, SnapshotLike, SnapshotWithActions, User } from "./machine";

export type StateOf<M extends Machine<any, any>> =
  M extends Machine<infer S, any> ? S["state"] : never;

export type ValueOf<M extends Machine<any, any>> =
  M extends Machine<infer S, any> ? S["value"] : never;

type SnapshotOf<M extends Machine<any, any>> = ReturnType<M["getSnapshot"]>;

type CombinedSnapshot<
  First extends SnapshotLike,
  Second extends SnapshotLike,
> = First extends SnapshotLike
  ? Second extends SnapshotLike
    ? {
        readonly state: readonly [First["state"], Second["state"]];
        readonly value: readonly [First["value"], Second["value"]];
      }
    : never
  : never;

type Listener<SnapshotType extends SnapshotLike> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

function sameTuple(a: readonly unknown[], b: readonly unknown[]): boolean {
  return Object.is(a[0], b[0]) && Object.is(a[1], b[1]);
}

export function combine<M1 extends Machine<any, any>, M2 extends Machine<any, any>>(
  m1: M1,
  m2: M2,
): Machine<CombinedSnapshot<SnapshotOf<M1>, SnapshotOf<M2>>, NoActions> {
  type Combined = CombinedSnapshot<SnapshotOf<M1>, SnapshotOf<M2>>;
  const actions = Object.freeze({}) as NoActions;
  const listeners = new Set<Listener<Combined>>();
  let sources: AbortController | null = null;
  let flushScheduled = false;

  const read = (): Combined => {
    const first = m1.getSnapshot();
    const second = m2.getSnapshot();
    return {
      state: [first.state, second.state],
      value: [first.value, second.value],
    } as unknown as Combined;
  };

  const present = (snapshot: Combined): SnapshotWithActions<Combined, NoActions> =>
    ({
      ...snapshot,
      actions,
    }) as unknown as SnapshotWithActions<Combined, NoActions>;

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
          sameTuple(
            listener.snapshot.state as readonly unknown[],
            snapshot.state as readonly unknown[],
          ) &&
          sameTuple(
            listener.snapshot.value as readonly unknown[],
            snapshot.value as readonly unknown[],
          )
        ) {
          continue;
        }
        listener.snapshot = snapshot;
        listener.update(snapshot);
      }
    });
  };

  const subscribe = () => {
    const controller = new AbortController();
    sources = controller;
    let ready = false;
    const sourceUser: User<any, any> = () => () => {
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

  const attach = (user: User<Combined, NoActions>, externalSignal?: AbortSignal): (() => void) => {
    if (externalSignal?.aborted) {
      return () => {};
    }
    const controller = new AbortController();
    const handleExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
    const initial = read();
    const update = user(present(initial), controller.signal);
    const listener: Listener<Combined> = {
      update: (snapshot) => update(present(snapshot)),
      snapshot: initial,
    };
    listeners.add(listener);
    if (listeners.size === 1) {
      subscribe();
    }
    const latest = read();
    listener.snapshot = latest;
    update(present(latest));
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

  return { actions, getSnapshot: read, attach };
}
