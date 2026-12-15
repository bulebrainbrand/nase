export type Snapshot<S, V> = {
  readonly state: S;
  readonly value: V;
};

export type TransitionFn<S, V, Args extends any[] = any[]> = (
  curr: Snapshot<S, V>,
  ...args: Args
) => Snapshot<S, V>;

export type TransitionsMap<S, V> = Record<string, TransitionFn<S, V, any[]>>;

export type ActionsFrom<T extends TransitionsMap<any, any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any ? (...args: A) => void : never;
};

export type User<S, V, A> = (
  initialState: S,
  initialValue: V,
  actions: A,
  signal: AbortSignal,
) => (state: S, value: V) => void;

export interface Machine<S, V, A> {
  readonly actions: A;
  getSnapshot(): Snapshot<S, V>;
  attach(user: User<S, V, A>, signal?: AbortSignal): () => void;
}

export interface MachineDefinition<S, V, T extends TransitionsMap<S, V>> {
  initial: Snapshot<S, V>;
  transitions: T;
}

export interface MachineFactory<S, V, T extends TransitionsMap<S, V>> extends MachineDefinition<
  S,
  V,
  T
> {
  spawn(): Machine<S, V, ActionsFrom<T>>;
}

type Listener<S, V> = {
  update: (state: S, value: V) => void;
  state: S;
  value: V;
};

function createMachineInstance<S, V, T extends TransitionsMap<S, V>>(
  definition: MachineDefinition<S, V, T>,
): Machine<S, V, ActionsFrom<T>> {
  let current = definition.initial;
  const listeners = new Set<Listener<S, V>>();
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
          Object.is(listener.state, snapshot.state) &&
          Object.is(listener.value, snapshot.value)
        ) {
          continue;
        }
        listener.state = snapshot.state;
        listener.value = snapshot.value;
        listener.update(snapshot.state, snapshot.value);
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

  const attach = (user: User<S, V, ActionsFrom<T>>, externalSignal?: AbortSignal): (() => void) => {
    if (externalSignal?.aborted) {
      return () => {};
    }
    const controller = new AbortController();
    const handleExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", handleExternalAbort, { once: true });
    const update = user(
      current.state,
      current.value,
      actionMap as ActionsFrom<T>,
      controller.signal,
    );
    const listener: Listener<S, V> = {
      update,
      state: current.state,
      value: current.value,
    };
    update(current.state, current.value);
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

export function defineMachine<S, V, T extends TransitionsMap<S, V>>(
  definition: MachineDefinition<S, V, T>,
): MachineFactory<S, V, T>;
export function defineMachine<S, V>(): <T extends TransitionsMap<S, V>>(
  definition: MachineDefinition<S, V, T>,
) => MachineFactory<S, V, T>;
export function defineMachine(
  definition?: MachineDefinition<any, any, any>,
):
  | MachineFactory<any, any, any>
  | ((definition: MachineDefinition<any, any, any>) => MachineFactory<any, any, any>) {
  const build = (source: MachineDefinition<any, any, any>): MachineFactory<any, any, any> => ({
    initial: source.initial,
    transitions: source.transitions,
    spawn: () => createMachineInstance(source),
  });
  if (definition) {
    return build(definition);
  }
  return build;
}

export function createMachine<S, V, T extends TransitionsMap<S, V>>(
  definition: MachineDefinition<S, V, T>,
): Machine<S, V, ActionsFrom<T>> {
  return defineMachine(definition).spawn();
}
