import type { Machine, SnapshotWithActions, User } from "./machine";

type AnyMachine = Machine<any, any>;

export type StateOf<M extends AnyMachine> = M extends Machine<infer S, any> ? S["state"] : never;

export type ValueOf<M extends AnyMachine> = M extends Machine<infer S, any> ? S["value"] : never;

export type ActionsOf<M extends AnyMachine> = M extends Machine<any, infer A> ? A : never;

type SnapshotOf<M extends AnyMachine> = ReturnType<M["getSnapshot"]>;

export type CombinedSnapshot<M extends Record<string, AnyMachine>> = {
  readonly state: { readonly [K in keyof M & string]: StateOf<M[K]> };
  readonly value: { readonly [K in keyof M & string]: ValueOf<M[K]> };
} & {
  readonly [K in keyof M & string]: SnapshotWithActions<SnapshotOf<M[K]>, ActionsOf<M[K]>>;
};

export type CombinedActions<M extends Record<string, AnyMachine>> = {
  readonly [K in keyof M & string]: ActionsOf<M[K]>;
};

export type CombinedOf<M extends Record<string, AnyMachine>> = Machine<
  CombinedSnapshot<M>,
  CombinedActions<M>
>;

type Listener<SnapshotType> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

type PresentedRecord = Record<string, unknown>;

type Presented = PresentedRecord & {
  readonly state: PresentedRecord;
  readonly value: PresentedRecord;
};

type CombinedEntries = readonly (readonly [string, AnyMachine])[];

const combinedEntries = new WeakMap<AnyMachine, CombinedEntries>();

function recordAt(record: PresentedRecord, key: string): PresentedRecord {
  return record[key] as PresentedRecord;
}

function samePresented(machine: AnyMachine, a: PresentedRecord, b: PresentedRecord): boolean {
  const entries = combinedEntries.get(machine);
  if (entries) {
    return entries.every(([key, child]) =>
      samePresented(child, recordAt(a, key), recordAt(b, key)),
    );
  }
  const aKeys = Object.keys(a).filter((key) => key !== "actions");
  const bKeys = Object.keys(b).filter((key) => key !== "actions");
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
  );
}

function currentActionsOf(machine: AnyMachine, snapshot: PresentedRecord): unknown {
  const entries = combinedEntries.get(machine);
  if (entries) {
    return Object.fromEntries(entries.map(([key]) => [key, recordAt(snapshot, key).actions]));
  }
  const actions: Record<PropertyKey, unknown> = machine.actions;
  const state = snapshot.state;
  return (typeof state === "string" || typeof state === "number" || typeof state === "symbol") &&
    actions !== null &&
    typeof actions === "object" &&
    Object.hasOwn(actions, state)
    ? actions[state]
    : actions;
}

export function combine<const M extends Record<string, AnyMachine>>(
  machines: M & { readonly state?: never; readonly value?: never; readonly actions?: never },
): CombinedOf<M> {
  type Combined = CombinedSnapshot<M>;
  type Actions = CombinedActions<M>;
  const entries = Object.entries<AnyMachine>(machines);
  const actions = Object.fromEntries(
    entries.map(([key, machine]) => [key, machine.actions]),
  ) as Actions;
  const listeners = new Set<Listener<Presented>>();
  let sources: AbortController | null = null;
  let flushScheduled = false;

  const read = (): Presented => {
    const presented: [string, PresentedRecord][] = entries.map(
      ([key, machine]): [string, PresentedRecord] => {
        const snapshot: PresentedRecord = machine.getSnapshot();
        return [key, { ...snapshot, actions: currentActionsOf(machine, snapshot) }];
      },
    );
    return {
      ...Object.fromEntries(presented),
      state: Object.fromEntries(presented.map(([key, snapshot]) => [key, snapshot.state])),
      value: Object.fromEntries(presented.map(([key, snapshot]) => [key, snapshot.value])),
    };
  };

  const present = (snapshot: Presented): SnapshotWithActions<Combined, Actions> => {
    return {
      ...snapshot,
      actions: Object.fromEntries(entries.map(([key]) => [key, recordAt(snapshot, key).actions])),
    } as SnapshotWithActions<Combined, Actions>;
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
          entries.every(([key, machine]) =>
            samePresented(machine, recordAt(listener.snapshot, key), recordAt(snapshot, key)),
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
    let listener: Listener<Presented> | null = null;
    const release = () => {
      listeners.delete(listener as Listener<Presented>);
      externalSignal?.removeEventListener("abort", handleExternalAbort);
      if (listeners.size === 0 && sources) {
        unsubscribe();
      }
    };
    controller.signal.addEventListener("abort", release, { once: true });
    const initial = read();
    const update = user(present(initial), controller.signal);
    if (controller.signal.aborted) {
      return () => {};
    }
    listener = {
      update: (snapshot) => update(present(snapshot)),
      snapshot: initial,
    };
    listeners.add(listener);
    if (listeners.size === 1) {
      try {
        subscribe();
      } catch (error) {
        controller.abort();
        throw error;
      }
    }
    if (controller.signal.aborted) {
      return () => {};
    }
    const latest = read();
    listener.snapshot = latest;
    update(present(latest));
    return () => controller.abort();
  };

  const machine: Machine<Combined, Actions> = {
    actions,
    getSnapshot: () => read() as Combined,
    attach,
  };
  combinedEntries.set(machine, entries);
  return machine;
}
