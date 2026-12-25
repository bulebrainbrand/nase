import type { Machine, SnapshotWithActions, User } from "./machine";

type AnyMachine = Machine<any, any>;

export type StateOf<M extends AnyMachine> = M extends Machine<infer S, any> ? S["state"] : never;

export type ValueOf<M extends AnyMachine> = M extends Machine<infer S, any> ? S["value"] : never;

export type ActionsOf<M extends AnyMachine> = M extends Machine<any, infer A> ? A : never;

type SnapshotOf<M extends AnyMachine> = ReturnType<M["getSnapshot"]>;

export type CombinedSnapshot<M extends Record<string, AnyMachine>> = {
  readonly state: { readonly [K in keyof M]: StateOf<M[K]> };
  readonly value: { readonly [K in keyof M]: ValueOf<M[K]> };
} & {
  readonly [K in keyof M]: SnapshotWithActions<SnapshotOf<M[K]>, ActionsOf<M[K]>>;
};

export type CombinedActions<M extends Record<string, AnyMachine>> = {
  readonly [K in keyof M]: ActionsOf<M[K]>;
};

type Listener<SnapshotType> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

type PresentedRecord = Record<string, unknown>;

function sameSource(a: PresentedRecord, b: PresentedRecord): boolean {
  if (typeof a.state === "object" && a.state !== null) {
    return sameCombined(a, b);
  }
  const aKeys = Object.keys(a).filter((key) => key !== "actions");
  const bKeys = Object.keys(b).filter((key) => key !== "actions");
  return aKeys.length === bKeys.length && aKeys.every((key) => Object.is(a[key], b[key]));
}

function sameCombined(a: PresentedRecord, b: PresentedRecord): boolean {
  return Object.keys(a.state as PresentedRecord).every((key) =>
    sameSource(a[key] as PresentedRecord, b[key] as PresentedRecord),
  );
}

function currentActionsOf(machine: AnyMachine, snapshot: PresentedRecord): unknown {
  const state = snapshot.state;
  if (typeof state === "object" && state !== null) {
    return Object.fromEntries(
      Object.keys(state).map((key) => [key, (snapshot[key] as PresentedRecord).actions]),
    );
  }
  const actions = machine.actions as PresentedRecord;
  return actions[state as string] ?? {};
}

export function combine<const M extends Record<string, AnyMachine>>(
  machines: M & { readonly state?: never; readonly value?: never; readonly actions?: never },
): Machine<CombinedSnapshot<M>, CombinedActions<M>> {
  type Combined = CombinedSnapshot<M>;
  type Actions = CombinedActions<M>;
  const entries = Object.entries<AnyMachine>(machines);
  const actions = Object.fromEntries(
    entries.map(([key, machine]) => [key, machine.actions]),
  ) as Actions;
  const listeners = new Set<Listener<Combined>>();
  let sources: AbortController | null = null;
  let flushScheduled = false;

  const read = (): Combined => {
    const presented: [string, Record<string, unknown>][] = entries.map(([key, machine]) => {
      const snapshot = machine.getSnapshot() as Record<string, unknown>;
      return [key, { ...snapshot, actions: currentActionsOf(machine, snapshot) }] as const;
    });
    return {
      ...Object.fromEntries(presented),
      state: Object.fromEntries(presented.map(([key, snapshot]) => [key, snapshot.state])),
      value: Object.fromEntries(presented.map(([key, snapshot]) => [key, snapshot.value])),
    } as unknown as Combined;
  };

  const present = (snapshot: Combined): SnapshotWithActions<Combined, Actions> => {
    const record = snapshot as unknown as Record<string, Record<string, unknown>>;
    return {
      ...snapshot,
      actions: Object.fromEntries(entries.map(([key]) => [key, record[key].actions])),
    } as unknown as SnapshotWithActions<Combined, Actions>;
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
        if (sameCombined(listener.snapshot, snapshot)) {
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
    for (const [, machine] of entries) {
      machine.attach(sourceUser, controller.signal);
    }
    ready = true;
  };

  const unsubscribe = () => {
    sources!.abort();
    sources = null;
  };

  const attach = (user: User<Combined, Actions>, externalSignal?: AbortSignal): (() => void) => {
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
