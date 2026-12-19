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

export type AssertFn<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
> = (snapshot: SnapshotFor<ValueByState, S>) => void;

export interface StateDefinition<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  T extends StateTransitions<ValueByState, S> = StateTransitions<ValueByState, S>,
> {
  assert?: AssertFn<ValueByState, S>;
  transitions: T;
}

export type StatesByState<ValueByState extends Record<string, unknown>> = {
  [S in keyof ValueByState & string]: StateDefinition<ValueByState, S>;
};

export type ActionsFrom<T extends Record<string, (...args: any[]) => any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any ? (...args: A) => void : never;
};

export type NoActions = Record<never, never>;

export type ActionsByState<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState>,
> = {
  [S in keyof ValueByState & string]: keyof T[S]["transitions"] extends never
    ? NoActions
    : ActionsFrom<T[S]["transitions"]>;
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
  T extends StatesByState<ValueByState>,
> {
  initial: Snapshot<ValueByState>;
  states: T;
}

export interface MachineFactory<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState>,
> extends MachineDefinition<ValueByState, T> {
  spawn(
    initial?: Snapshot<ValueByState>,
  ): Machine<Snapshot<ValueByState>, ActionsByState<ValueByState, T>>;
}
