type BaseSnapshot<ValueByState extends Record<string, unknown>> = {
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

export type Snapshot<
  ValueByState extends Record<string, unknown>,
  Extra extends object = {},
> = keyof Extra extends never ? BaseSnapshot<ValueByState> : BaseSnapshot<ValueByState> & Extra;

export type SnapshotLike = {
  readonly state: unknown;
  readonly value?: unknown;
};

export type SnapshotFor<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {},
> = Extract<Snapshot<ValueByState, Extra>, { state: S }>;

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
  Extra extends object = {},
> = Record<
  string,
  TransitionFn<SnapshotFor<ValueByState, S, Extra>, Snapshot<ValueByState, Extra>, any[]>
>;

export type AssertFn<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {},
> = (snapshot: SnapshotFor<ValueByState, S, Extra>) => void;

export interface StateDefinition<
  ValueByState extends Record<string, unknown>,
  S extends keyof ValueByState & string,
  Extra extends object = {},
  T extends StateTransitions<ValueByState, S, Extra> = StateTransitions<ValueByState, S, Extra>,
> {
  assert?: AssertFn<ValueByState, S, Extra>;
  transitions: T;
}

export type StatesByState<
  ValueByState extends Record<string, unknown>,
  Extra extends object = {},
> = {
  [S in keyof ValueByState & string]: {
    assert?: AssertFn<ValueByState, S, Extra>;
    transitions: StateTransitions<ValueByState, S, Extra>;
  };
};

export type ActionsFrom<T extends Record<string, (...args: any[]) => any>> = {
  [K in keyof T]: T[K] extends (curr: any, ...args: infer A) => any ? (...args: A) => void : never;
};

export type NoActions = Record<never, never>;

export type ActionsByState<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {},
> = {
  [S in keyof ValueByState & string]: keyof T[S]["transitions"] extends never
    ? NoActions
    : ActionsFrom<T[S]["transitions"]>;
};

export type ActionsFor<S extends SnapshotLike, A> = S["state"] extends keyof A
  ? A[S["state"]]
  : S["state"] extends Record<string, unknown>
    ? {
        [K in keyof A]: K extends keyof S["state"]
          ? S["state"][K] extends keyof A[K]
            ? A[K][S["state"][K]]
            : A[K]
          : A[K];
      }
    : A;

export type SnapshotWithActions<S extends SnapshotLike, A> = S extends SnapshotLike
  ? S & { readonly actions: ActionsFor<S, A> }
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
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {},
> {
  initial: Snapshot<ValueByState, Extra>;
  states: T;
}

export interface MachineFactory<
  ValueByState extends Record<string, unknown>,
  T extends StatesByState<ValueByState, Extra>,
  Extra extends object = {},
> extends MachineDefinition<ValueByState, T, Extra> {
  spawn(
    initial?: Snapshot<ValueByState, Extra>,
  ): Machine<Snapshot<ValueByState, Extra>, ActionsByState<ValueByState, T, Extra>>;
}
