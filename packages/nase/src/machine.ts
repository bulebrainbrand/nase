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

export type SnapshotFor<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
> = Extract<Snapshot<ValueByState>, { state: S }>;

export type TransitionFn<
  Curr extends SnapshotLike,
  Next extends SnapshotLike = Curr,
  Args extends any[] = any[],
> = (curr: Curr, ...args: Args) => Next;

export type TransitionsMap<SnapshotType extends SnapshotLike> = Record<
  string,
  TransitionFn<SnapshotType, SnapshotType, any[]>
>;

export type StateTransitions<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
> = Record<string, TransitionFn<SnapshotFor<ValueByState, S>, Snapshot<ValueByState>, any[]>>;

export type TransitionsByState<ValueByState extends Record<string, unknown>> = {
  [S in keyof ValueByState & string]?: StateTransitions<ValueByState, S>;
};

export type ActionsFrom<T extends Record<string, (...args: any[]) => any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any ? (...args: A) => void : never;
};

export type NoActions = Record<never, never>;

export type ActionsByState<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
> = {
  [S in keyof ValueByState & string]: S extends keyof T
    ? ActionsFrom<NonNullable<T[S]>>
    : NoActions;
};

export type ActionsFor<S extends SnapshotLike, A> = S["state"] extends keyof A ? A[S["state"]] : A;

export type SnapshotWithActions<S extends SnapshotLike, A> = S extends SnapshotLike
  ? S extends { value: infer V }
    ? {
        readonly state: S["state"];
        readonly value: V;
        readonly actions: ActionsFor<S, A>;
      }
    : {
        readonly state: S["state"];
        readonly value?: S["value"];
        readonly actions: ActionsFor<S, A>;
      }
  : never;

export type User<SnapshotType extends SnapshotLike, A> = (
  initial: SnapshotWithActions<SnapshotType, A>,
  signal: AbortSignal,
) => (snapshot: SnapshotWithActions<SnapshotType, A>) => void;

export interface Machine<SnapshotType extends SnapshotLike, A> {
  readonly actions: A;
  getSnapshot(): SnapshotType;
  attach(user: User<SnapshotType, A>, signal?: AbortSignal): () => void;
}

export interface MachineDefinition<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
> {
  initial: Snapshot<ValueByState>;
  transitions: T;
}

export interface MachineFactory<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
> extends MachineDefinition<ValueByState, T> {
  spawn(
    initial?: Snapshot<ValueByState>,
  ): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
}

type Listener<SnapshotType extends SnapshotLike> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

function createMachineInstance<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
>(
  definition: MachineDefinition<ValueByState, T>,
  initial: Snapshot<ValueByState> = definition.initial,
): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>> {
  type InstanceSnapshot = Snapshot<ValueByState>;
  type InstanceActions = ActionsByState<ValueByState, T>;
  type ActionMap = Partial<Record<string, Record<string, (...args: any[]) => void>>>;

  let current = initial;
  const listeners = new Set<Listener<InstanceSnapshot>>();
  const actionMap = Object.create(null) as ActionMap;
  let flushScheduled = false;

  const actionsOf = (state: string): InstanceActions => {
    actionMap[state] ??= {};
    return actionMap[state] as unknown as InstanceActions;
  };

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

  for (const state of Object.keys(definition.transitions)) {
    const transitions = definition.transitions[state as keyof ValueByState & string] as
      | Record<string, TransitionFn<InstanceSnapshot, InstanceSnapshot, any[]>>
      | undefined;
    const stateActions: Record<string, (...args: any[]) => void> = {};
    const transitionMap = transitions ?? {};
    for (const name of Object.keys(transitionMap)) {
      const transition = transitionMap[name];
      stateActions[name] = (...args: any[]) => {
        if (current.state !== state) {
          return;
        }
        const prev = current;
        const next = transition(prev, ...args);
        current = next;
        actionsOf(next.state);
        if (!Object.is(prev.state, next.state) || !Object.is(prev.value, next.value)) {
          notify();
        }
      };
    }
    actionMap[state] = stateActions;
  }
  actionsOf(initial.state);

  const present = (
    snapshot: InstanceSnapshot,
  ): SnapshotWithActions<InstanceSnapshot, InstanceActions> => {
    const state = snapshot.state;
    const actions = actionsOf(state);
    return (
      "value" in snapshot ? { state, value: snapshot.value, actions } : { state, actions }
    ) as SnapshotWithActions<InstanceSnapshot, InstanceActions>;
  };

  const attach = (
    user: User<InstanceSnapshot, InstanceActions>,
    externalSignal?: AbortSignal,
  ): (() => void) => {
    if (externalSignal?.aborted) {
      return () => {};
    }
    const controller = new AbortController();
    const handleExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
    const update = user(present(current), controller.signal);
    const listener: Listener<InstanceSnapshot> = {
      update: (snapshot) => update(present(snapshot)),
      snapshot: current,
    };
    update(present(current));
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
    actions: actionMap as InstanceActions,
    getSnapshot: () => current,
    attach,
  };
}

export function defineMachine<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
>(definition: MachineDefinition<ValueByState, T>): MachineFactory<ValueByState, T>;
export function defineMachine<ValueByState extends Record<string, unknown>>(): <
  T extends TransitionsByState<ValueByState>,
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
    spawn: (initial?: Snapshot<any>) => createMachineInstance(source, initial),
  });
  if (definition) {
    return build(definition);
  }
  return build;
}

export function createMachine<
  ValueByState extends Record<string, unknown>,
  T extends TransitionsByState<ValueByState>,
>(
  definition: MachineDefinition<ValueByState, T>,
  initial?: Snapshot<ValueByState>,
): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
export function createMachine<ValueByState extends Record<string, unknown>>(): <
  T extends TransitionsByState<ValueByState>,
>(
  definition: MachineDefinition<ValueByState, T>,
  initial?: Snapshot<ValueByState>,
) => Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
export function createMachine(
  definition?: MachineDefinition<any, any>,
  initial?: Snapshot<any>,
):
  | Machine<any, any>
  | ((definition: MachineDefinition<any, any>, initial?: Snapshot<any>) => Machine<any, any>) {
  if (definition) {
    return defineMachine(definition).spawn(initial);
  }
  return (source, sourceInitial) => defineMachine(source).spawn(sourceInitial);
}
