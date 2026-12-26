import type { SnapshotLike, SnapshotWithActions, User } from "./machine";

type SnapshotAt<SnapshotType extends SnapshotLike, S extends SnapshotType["state"]> = Extract<
  SnapshotType,
  { state: S }
>;

type ScopeAt<
  SnapshotType extends SnapshotLike,
  A,
  S extends SnapshotType["state"],
> = SnapshotWithActions<SnapshotAt<SnapshotType, S>, A>;

type StateHandler<SnapshotType extends SnapshotLike, A, S extends SnapshotType["state"]> = (
  value: ScopeAt<SnapshotType, A, S>["value"],
  actions: ScopeAt<SnapshotType, A, S>["actions"],
  signal: AbortSignal,
) => void | Promise<void>;

type AnyStateHandler<SnapshotType extends SnapshotLike, A, S extends SnapshotType["state"]> = (
  snapshot: ScopeAt<SnapshotType, A, S>,
  signal: AbortSignal,
) => void | Promise<void>;

type ActionMap = Record<string, (...args: any[]) => void>;

function guardActions<A extends unknown>(actions: A, signal: AbortSignal): A {
  const actionMap = actions as ActionMap;
  const guarded: ActionMap = Object.create(null);
  for (const key of Object.keys(actionMap)) {
    const action = actionMap[key];
    guarded[key] = (...args: any[]) => {
      if (!signal.aborted) {
        action(...args);
      }
    };
  }
  return guarded as A;
}

function scopeAt<SnapshotType extends SnapshotLike, A, S extends SnapshotType["state"]>(
  snapshot: SnapshotWithActions<SnapshotType, A>,
  states: readonly S[],
): ScopeAt<SnapshotType, A, S> | null {
  return states.some((state) => state === snapshot.state)
    ? (snapshot as unknown as ScopeAt<SnapshotType, A, S>)
    : null;
}

export function when<SnapshotType extends SnapshotLike, A, const S extends SnapshotType["state"]>(
  state: S,
  handler: StateHandler<SnapshotType, A, S>,
): User<SnapshotType, A> {
  return (_initial, signal) => {
    let runController: AbortController | null = null;
    let runValue: unknown;

    const stop = () => {
      if (!runController) {
        return;
      }
      runController.abort();
      runController = null;
    };

    signal.addEventListener("abort", stop, { once: true });

    return (snapshot) => {
      const scoped = scopeAt(snapshot, [state]);
      if (!scoped) {
        stop();
        return;
      }
      if (runController && Object.is(runValue, scoped.value)) {
        return;
      }
      stop();
      const controller = new AbortController();
      runController = controller;
      runValue = scoped.value;
      const actions = guardActions(scoped.actions, controller.signal);
      void handler(scoped.value, actions, controller.signal);
    };
  };
}

export function whenAny<
  SnapshotType extends SnapshotLike,
  A,
  const S extends SnapshotType["state"],
>(states: readonly S[], handler: AnyStateHandler<SnapshotType, A, S>): User<SnapshotType, A> {
  return (_initial, signal) => {
    let runController: AbortController | null = null;
    let runState: unknown;
    let runValue: unknown;

    const stop = () => {
      if (!runController) {
        return;
      }
      runController.abort();
      runController = null;
    };

    signal.addEventListener("abort", stop, { once: true });

    return (snapshot) => {
      const scoped = scopeAt(snapshot, states);
      if (!scoped) {
        stop();
        return;
      }
      if (runController && Object.is(runState, scoped.state) && Object.is(runValue, scoped.value)) {
        return;
      }
      stop();
      const controller = new AbortController();
      runController = controller;
      runState = scoped.state;
      runValue = scoped.value;
      const actions = guardActions(scoped.actions, controller.signal);
      void handler(
        {
          ...scoped,
          actions,
        },
        controller.signal,
      );
    };
  };
}
