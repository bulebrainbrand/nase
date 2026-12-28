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
  <
    ValueByState extends Record<string, unknown>,
    T extends StatesByState<ValueByState, Extra>,
    Extra extends object = {},
  >(
    definition: MachineDefinition<ValueByState, T, Extra>,
  ): MachineFactory<ValueByState, T, Extra>;
  <ValueByState extends Record<string, unknown>, Extra extends object = {}>(): <
    T extends StatesByState<ValueByState, Extra>,
  >(
    definition: MachineDefinition<ValueByState, T, Extra>,
  ) => MachineFactory<ValueByState, T, Extra>;
}

export interface CreateMachine {
  <
    ValueByState extends Record<string, unknown>,
    T extends StatesByState<ValueByState, Extra>,
    Extra extends object = {},
  >(
    definition: MachineFactory<ValueByState, T, Extra>,
    initial?: Snapshot<ValueByState, Extra>,
  ): Machine<Snapshot<ValueByState, Extra>, ActionsByState<ValueByState, T, Extra>>;
  <
    ValueByState extends Record<string, unknown>,
    T extends StatesByState<ValueByState, Extra>,
    Extra extends object = {},
  >(
    definition: MachineDefinition<ValueByState, T, Extra>,
    initial?: Snapshot<ValueByState, Extra>,
  ): Machine<Snapshot<ValueByState, Extra>, ActionsByState<ValueByState, T, Extra>>;
  <ValueByState extends Record<string, unknown>, Extra extends object = {}>(): <
    T extends StatesByState<ValueByState, Extra>,
  >(
    definition: MachineDefinition<ValueByState, T, Extra>,
    initial?: Snapshot<ValueByState, Extra>,
  ) => Machine<Snapshot<ValueByState, Extra>, ActionsByState<ValueByState, T, Extra>>;
}

type Listener<SnapshotType> = {
  update: (snapshot: SnapshotType) => void;
  snapshot: SnapshotType;
};

function sameSnapshot(a: object, b: object): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every(
      (key) => Object.hasOwn(b, key) && Object.is(Reflect.get(a, key), Reflect.get(b, key)),
    )
  );
}

function createMachineInstance<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {},
>(
  definition: MachineDefinition<ValueByState, T, Extra>,
  strict: boolean,
  initial: Snapshot<ValueByState, Extra> = definition.initial,
): Machine<Snapshot<ValueByState, Extra>, ActionsByState<ValueByState, T, Extra>> {
  type InstanceSnapshot = Snapshot<ValueByState, Extra>;
  type InstanceActions = ActionsByState<ValueByState, T, Extra>;
  type ActionMap = Partial<Record<string, Record<string, (...args: any[]) => void>>>;

  const runAssert = (snapshot: InstanceSnapshot): void => {
    if (!strict) {
      return;
    }
    const assert = definition.states[snapshot.state].assert;
    assert?.(snapshot);
  };

  runAssert(initial);
  let current = initial;
  const listeners = new Set<Listener<InstanceSnapshot>>();
  const actionMap: ActionMap = Object.create(null);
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
        if (sameSnapshot(listener.snapshot, snapshot)) {
          continue;
        }
        listener.snapshot = snapshot;
        listener.update(snapshot);
      }
    });
  };

  for (const [state, stateDefinition] of Object.entries(definition.states)) {
    const transitionMap = stateDefinition.transitions as Record<
      string,
      TransitionFn<InstanceSnapshot, InstanceSnapshot, any[]>
    >;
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
        runAssert(next);
        current = next;
        if (!sameSnapshot(prev, next)) {
          notify();
        }
      };
    }
    actionMap[state] = stateActions;
  }

  const present = (
    snapshot: InstanceSnapshot,
  ): Parameters<User<InstanceSnapshot, InstanceActions>>[0] => {
    return {
      ...snapshot,
      state: snapshot.state,
      ...("value" in snapshot ? { value: snapshot.value } : {}),
      actions: actionsOf(snapshot.state),
    } as Parameters<User<InstanceSnapshot, InstanceActions>>[0];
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
    if (controller.signal.aborted) {
      return () => {};
    }
    const listener: Listener<InstanceSnapshot> = {
      update: (snapshot) => update(present(snapshot)),
      snapshot: current,
    };
    listeners.add(listener);
    controller.signal.addEventListener(
      "abort",
      () => {
        listeners.delete(listener);
        externalSignal?.removeEventListener("abort", handleExternalAbort);
      },
      { once: true },
    );
    update(present(current));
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
