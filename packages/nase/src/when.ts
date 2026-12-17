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

type ActionMap = Record<string, (...args: any[]) => void>;

function guardActions<A>(actions: A, signal: AbortSignal): A {
  const guarded = Object.create(null) as ActionMap;
  for (const key of Object.keys(actions as object)) {
    const action = (actions as ActionMap)[key];
    guarded[key] = (...args: any[]) => {
      if (!signal.aborted) {
        action(...args);
      }
    };
  }
  return guarded as A;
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
      if (snapshot.state !== state) {
        stop();
        return;
      }
      if (runController && Object.is(runValue, snapshot.value)) {
        return;
      }
      stop();
      const controller = new AbortController();
      runController = controller;
      runValue = snapshot.value;
      const actions = guardActions(snapshot.actions, controller.signal);
      void handler(
        snapshot.value as ScopeAt<SnapshotType, A, S>["value"],
        actions as ScopeAt<SnapshotType, A, S>["actions"],
        controller.signal,
      );
    };
  };
}
