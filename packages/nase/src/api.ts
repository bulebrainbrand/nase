import type {
  ActionsByState,
  Machine,
  MachineDefinition,
  MachineFactory,
  Snapshot,
  TransitionFn,
  StatesByState,
  User,
} from "./machine";

export interface DefineMachine {
  <ValueByState extends Record<string, unknown>, T extends StatesByState<ValueByState>>(
    definition: MachineDefinition<ValueByState, T>,
  ): MachineFactory<ValueByState, T>;
  <ValueByState extends Record<string, unknown>>(): <T extends StatesByState<ValueByState>>(
    definition: MachineDefinition<ValueByState, T>,
  ) => MachineFactory<ValueByState, T>;
}

export interface CreateMachine {
  <ValueByState extends Record<string, unknown>, T extends StatesByState<ValueByState>>(
    definition: MachineDefinition<ValueByState, T>,
    initial?: Snapshot<ValueByState>,
  ): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
  <ValueByState extends Record<string, unknown>>(): <T extends StatesByState<ValueByState>>(
    definition: MachineDefinition<ValueByState, T>,
    initial?: Snapshot<ValueByState>,
  ) => Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
}

type Listener<SnapshotType> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

function createMachineInstance<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState>,
>(
  definition: MachineDefinition<ValueByState, T>,
  strict: boolean,
  initial: Snapshot<ValueByState> = definition.initial,
): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>> {
  type InstanceSnapshot = Snapshot<ValueByState>;
  type InstanceActions = ActionsByState<ValueByState, T>;
  type ActionMap = Partial<Record<string, Record<string, (...args: any[]) => void>>>;

  const assertGuard = (snapshot: InstanceSnapshot): void => {
    if (!strict) {
      return;
    }
    const guard = definition.states[snapshot.state].guard;
    guard?.(snapshot);
  };

  assertGuard(initial);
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

  for (const state of Object.keys(definition.states)) {
    const transitionMap = definition.states[state as keyof ValueByState & string]
      .transitions as Record<string, TransitionFn<InstanceSnapshot, InstanceSnapshot, any[]>>;
    const stateActions: Record<string, (...args: any[]) => void> = {};
    for (const name of Object.keys(transitionMap)) {
      const transition = transitionMap[name];
      stateActions[name] = (...args: any[]) => {
        if (current.state !== state) {
          if (strict) {
            throw new Error(
              `action "${name}" called in state "${current.state}", expected "${state}"`,
            );
          }
          return;
        }
        const prev = current;
        const next = transition(prev, ...args);
        assertGuard(next);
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
  ): Parameters<User<InstanceSnapshot, InstanceActions>>[0] => {
    const state = snapshot.state;
    const actions = actionsOf(state);
    return (
      "value" in snapshot ? { state, value: snapshot.value, actions } : { state, actions }
    ) as Parameters<User<InstanceSnapshot, InstanceActions>>[0];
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

export function createMachineApi(strict: boolean): {
  defineMachine: DefineMachine;
  createMachine: CreateMachine;
} {
  const defineMachine = ((
    definition?: MachineDefinition<any, any>,
  ):
    | MachineFactory<any, any>
    | ((definition: MachineDefinition<any, any>) => MachineFactory<any, any>) => {
    const build = (source: MachineDefinition<any, any>): MachineFactory<any, any> => ({
      initial: source.initial,
      states: source.states,
      spawn: (initial?: Snapshot<any>) => createMachineInstance(source, strict, initial),
    });
    if (definition) {
      return build(definition);
    }
    return build;
  }) as DefineMachine;

  const createMachine = ((
    definition?: MachineDefinition<any, any>,
    initial?: Snapshot<any>,
  ):
    | Machine<any, any>
    | ((definition: MachineDefinition<any, any>, initial?: Snapshot<any>) => Machine<any, any>) => {
    if (definition) {
      return defineMachine(definition).spawn(initial);
    }
    return (source, sourceInitial) => defineMachine(source).spawn(sourceInitial);
  }) as CreateMachine;

  return { defineMachine, createMachine };
}
