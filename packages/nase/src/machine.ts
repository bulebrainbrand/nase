export type Snapshot<ValueByState extends Record<string, unknown>> = {
  [S in keyof ValueByState & string]: ValueByState[S] extends void
    ? {
        readonly state: S;
        readonly value?: ValueByState[S];
      }
    : {
        readonly state: S;
        readonly value: ValueByState[S];
      };
}[keyof ValueByState & string];

export type SnapshotLike = {
  readonly state: unknown;
  readonly value?: unknown;
};

export type TransitionFn<SnapshotType extends SnapshotLike, Args extends any[] = any[]> = (
  curr: SnapshotType,
  ...args: Args
) => SnapshotType;

export type TransitionsMap<SnapshotType extends SnapshotLike> = Record<
  string,
  TransitionFn<SnapshotType, any[]>
>;

export type ActionsFrom<T extends TransitionsMap<any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any ? (...args: A) => void : never;
};

export type User<SnapshotType extends SnapshotLike, A> = (
  initial: SnapshotType,
  actions: A,
  signal: AbortSignal,
) => (snapshot: SnapshotType) => void;

export interface Machine<SnapshotType extends SnapshotLike, A> {
  readonly actions: A;
  getSnapshot(): SnapshotType;
  attach(user: User<SnapshotType, A>, signal?: AbortSignal): () => void;
}

export interface MachineDefinition<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsMap<Snapshot<ValueByState>>,
> {
  initial: Snapshot<ValueByState>;
  transitions: T;
}

export interface MachineFactory<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsMap<Snapshot<ValueByState>>,
> extends MachineDefinition<ValueByState, T> {
  spawn(): Machine<Snapshot<ValueByState>, ActionsFrom<T>>;
}

type Listener<SnapshotType extends SnapshotLike> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

function createMachineInstance<
  SnapshotType extends SnapshotLike,
  T extends TransitionsMap<SnapshotType>,
>(definition: { initial: SnapshotType; transitions: T }): Machine<SnapshotType, ActionsFrom<T>> {
  let current = definition.initial;
  const listeners = new Set<Listener<SnapshotType>>();
  let flushScheduled = false;

  const notify = () => {
    if (flushScheduled) {
      return;
    }
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      for (const listener of Array.from(listeners)) {
        const snapshot = current;
        if (
          Object.is(listener.snapshot.state, snapshot.state) &&
          Object.is(listener.snapshot.value, snapshot.value)
        ) {
          continue;
        }
        listener.snapshot = snapshot;
        listener.update(snapshot);
      }
    });
  };

  const actionMap: Record<string, (...args: any[]) => void> = {};
  for (const name of Object.keys(definition.transitions)) {
    const transition = definition.transitions[name];
    actionMap[name] = (...args: any[]) => {
      const prev = current;
      const next = transition(prev, ...args);
      current = next;
      if (!Object.is(prev.state, next.state) || !Object.is(prev.value, next.value)) {
        notify();
      }
    };
  }

  const attach = (
    user: User<SnapshotType, ActionsFrom<T>>,
    externalSignal?: AbortSignal,
  ): (() => void) => {
    if (externalSignal?.aborted) {
      return () => {};
    }
    const controller = new AbortController();
    const handleExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
    const update = user(current, actionMap as ActionsFrom<T>, controller.signal);
    const listener: Listener<SnapshotType> = { update, snapshot: current };
    update(current);
    listeners.add(listener);
    controller.signal.addEventListener(
      "abort",
      () => {
        listeners.delete(listener);
        externalSignal?.removeEventListener("abort", handleExternalAbort);
      },
      { once: true },
    );
    return () => controller.abort();
  };

  return {
    actions: actionMap as ActionsFrom<T>,
    getSnapshot: () => current,
    attach,
  };
}

export function defineMachine<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsMap<Snapshot<ValueByState>>,
>(definition: MachineDefinition<ValueByState, T>): MachineFactory<ValueByState, T>;
export function defineMachine<ValueByState extends Record<string, unknown>>(): <
  T extends TransitionsMap<Snapshot<ValueByState>>,
>(
  definition: MachineDefinition<ValueByState, T>,
) => MachineFactory<ValueByState, T>;
export function defineMachine(
  definition?: MachineDefinition<any, any>,
):
  | MachineFactory<any, any>
  | ((definition: MachineDefinition<any, any>) => MachineFactory<any, any>) {
  const build = (source: MachineDefinition<any, any>): MachineFactory<any, any> => ({
    initial: source.initial,
    transitions: source.transitions,
    spawn: () => createMachineInstance(source),
  });
  if (definition) {
    return build(definition);
  }
  return build;
}

export function createMachine<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsMap<Snapshot<ValueByState>>,
>(definition: MachineDefinition<ValueByState, T>): Machine<Snapshot<ValueByState>, ActionsFrom<T>> {
  return defineMachine(definition).spawn();
}
