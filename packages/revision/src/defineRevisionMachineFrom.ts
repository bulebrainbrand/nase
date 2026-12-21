import type * as Nase from "nase";
import type { AssertFn, MachineFactory, Snapshot, SnapshotFor, StatesByState } from "nase";

export type RevisionExtra<V extends Record<string, unknown>> = {
  readonly past: readonly Snapshot<V>[];
  readonly future: readonly Snapshot<V>[];
};

export type RevisionSnapshot<
  V extends Record<string, unknown>,
  Extra extends object = {},
> = Snapshot<V, Extra & RevisionExtra<V>>;

type RevisionTransitions<
  V extends Record<string, unknown>,
  S extends keyof V & string,
  T extends StatesByState<V, Extra>,
  Extra extends object,
> = {
  [K in keyof T[S]["transitions"]]: T[S]["transitions"][K] extends (
    curr: never,
    ...args: infer A
  ) => unknown
    ? (curr: SnapshotFor<V, S, Extra & RevisionExtra<V>>, ...args: A) => RevisionSnapshot<V, Extra>
    : never;
} & {
  undo: (curr: SnapshotFor<V, S, Extra & RevisionExtra<V>>) => RevisionSnapshot<V, Extra>;
  redo: (curr: SnapshotFor<V, S, Extra & RevisionExtra<V>>) => RevisionSnapshot<V, Extra>;
};

export type RevisionStates<
  V extends Record<string, unknown>,
  T extends StatesByState<V, Extra>,
  Extra extends object = {},
> = {
  [S in keyof V & string]: {
    assert?: AssertFn<V, S, Extra & RevisionExtra<V>>;
    transitions: RevisionTransitions<V, S, T, Extra>;
  };
};

export type RevisionMachineFactory<
  V extends Record<string, unknown>,
  T extends StatesByState<V, Extra>,
  Extra extends object = {},
> = MachineFactory<V, RevisionStates<V, T, Extra>, Extra & RevisionExtra<V>>;

type AnySnap = { state: string; value?: unknown };
type InternalSnap = AnySnap & {
  past: readonly AnySnap[];
  future: readonly AnySnap[];
};

const plain = (snap: InternalSnap): AnySnap =>
  "value" in snap ? { state: snap.state, value: snap.value } : { state: snap.state };

const extraOf = (snap: InternalSnap): Record<string, unknown> => {
  const { state: _state, value: _value, past: _past, future: _future, ...rest } = snap;
  return rest;
};

const samePlain = (a: AnySnap, b: AnySnap): boolean =>
  a.state === b.state && Object.is(a.value, b.value);

type ReservedAction<
  V extends Record<string, unknown>,
  T extends StatesByState<V, Extra>,
  Extra extends object,
> = {
  [S in keyof V & string]: keyof T[S]["transitions"] & ("undo" | "redo");
}[keyof V & string];

export function createDefineRevisionMachineFrom(defineMachine: typeof Nase.defineMachine) {
  return function defineRevisionMachineFrom<
    V extends Record<string, unknown>,
    T extends StatesByState<V, Extra>,
    Extra extends object = {},
  >(
    source: MachineFactory<V, T, Extra> &
      (keyof Extra & ("past" | "future") extends never ? unknown : never) &
      (ReservedAction<V, T, Extra> extends never ? unknown : never),
    options?: { limit?: number },
  ): RevisionMachineFactory<V, T, Extra> {
    const limit = options?.limit ?? 100;
    if (!Number.isInteger(limit) || limit < 0) {
      throw new Error(
        `defineRevisionMachineFrom: limit must be a non-negative integer, got ${limit}`,
      );
    }
    const capPast = (past: readonly AnySnap[]): readonly AnySnap[] =>
      limit === 0 ? [] : past.slice(-limit);

    const states: Record<string, { assert?: unknown; transitions: Record<string, unknown> }> =
      Object.create(null);
    for (const state of Object.keys(source.states)) {
      const original = source.states[state as keyof V & string];
      if ("undo" in original.transitions || "redo" in original.transitions) {
        throw new Error(
          `defineRevisionMachineFrom: state "${state}" already has an undo/redo transition`,
        );
      }
      const transitions: Record<string, unknown> = Object.create(null);
      for (const [name, fn] of Object.entries(original.transitions)) {
        transitions[name] = (curr: InternalSnap, ...args: unknown[]) => {
          const next = (fn as (...a: unknown[]) => AnySnap)(curr, ...args);
          if (samePlain(plain(curr), plain(next as InternalSnap))) {
            return { ...next, past: curr.past, future: curr.future };
          }
          return {
            ...next,
            past: capPast([...curr.past, plain(curr)]),
            future: [],
          };
        };
      }
      transitions.undo = (curr: InternalSnap) => {
        const target = curr.past.at(-1);
        if (!target) return curr;
        return {
          ...target,
          ...extraOf(curr),
          past: capPast(curr.past.slice(0, -1)),
          future: [plain(curr), ...curr.future],
        };
      };
      transitions.redo = (curr: InternalSnap) => {
        const target = curr.future[0];
        if (!target) return curr;
        return {
          ...target,
          ...extraOf(curr),
          past: capPast([...curr.past, plain(curr)]),
          future: curr.future.slice(1),
        };
      };
      states[state] = { assert: original.assert, transitions };
    }

    return defineMachine({
      initial: { ...(source.initial as AnySnap), past: [], future: [] },
      states,
    } as never) as RevisionMachineFactory<V, T, Extra>;
  };
}
