import type {
  ActionsByState,
  Machine,
  MachineFactory,
  Snapshot,
  SnapshotLike,
  SnapshotWithActions,
  User,
} from "nase";
import { h, mount, patch, unmount, type VNode } from "./vdom";

function createRenderBinding<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotWithActions<SnapshotType, A>) => VNode,
) {
  let prevVNode: VNode | null = null;
  let updateSnapshot: ((snapshot: SnapshotWithActions<SnapshotType, A>) => void) | null = null;
  const user: User<SnapshotType, A> = (_initial, signal) => {
    signal.addEventListener("abort", () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    updateSnapshot = (snapshot) => {
      const nextVNode = Component(snapshot);
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
    return updateSnapshot;
  };
  return user;
}

export function createRenderUser<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotWithActions<SnapshotType, A>) => VNode,
): User<SnapshotType, A> {
  return createRenderBinding(container, Component);
}

type SnapshotRenderFn = (snapshot: any) => VNode;
type SnapshotSetupFn = (initial: any, signal: AbortSignal) => SnapshotRenderFn;

type NormalizedContent =
  | { readonly kind: "render"; readonly render: SnapshotRenderFn }
  | { readonly kind: "children"; readonly setup: SnapshotSetupFn };

type ScopedRecord = {
  machine: Machine<any, any>;
  content: NormalizedContent;
  renderFn: SnapshotRenderFn | null;
  scope: AbortController | null;
  signal: AbortSignal;
  user: User<any, any>;
  detach: () => void;
  lastSnapshot: any;
  rerender: (snapshot: any) => void;
  matches: (record: ScopedRecord, state: unknown) => boolean;
};

function stopScope(record: ScopedRecord): void {
  if (record.scope) {
    record.scope.abort();
    record.scope = null;
    record.renderFn = null;
  }
}

function startScope(record: ScopedRecord, initial: any): void {
  const content = record.content as Extract<NormalizedContent, { kind: "children" }>;
  const scope = new AbortController();
  let renderFn: SnapshotRenderFn;
  try {
    renderFn = content.setup(initial, scope.signal);
  } catch (error) {
    scope.abort();
    throw error;
  }
  record.scope = scope;
  record.renderFn = renderFn;
}

function createScopedBinding(container: HTMLElement, record: ScopedRecord) {
  let prevVNode: VNode | null = null;
  let updateSnapshot: ((snapshot: any) => void) | null = null;
  const user: User<any, any> = (_initial, signal) => {
    signal.addEventListener("abort", () => {
      stopScope(record);
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    updateSnapshot = (snapshot) => {
      record.lastSnapshot = snapshot;
      if (!record.matches(record, snapshot.state)) {
        stopScope(record);
        if (prevVNode) {
          unmount(prevVNode);
          prevVNode = null;
        }
        return;
      }
      if (record.content.kind === "children" && !record.scope) {
        startScope(record, snapshot);
      }
      const nextVNode = record.renderFn!(snapshot);
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
    return updateSnapshot;
  };
  return {
    user,
    rerender: (snapshot: any) => {
      updateSnapshot!(snapshot);
    },
  };
}

function applyContent(record: ScopedRecord, content: NormalizedContent): void {
  if (content.kind === "render") {
    if (record.content.kind === "children") {
      stopScope(record);
    }
    record.content = content;
    record.renderFn = content.render;
    return;
  }
  if (!record.scope) {
    record.content = content;
    record.renderFn = null;
  }
}

function scopedVNode(
  records: WeakMap<HTMLElement, ScopedRecord>,
  machine: Machine<any, any>,
  content: NormalizedContent,
  matches: (record: ScopedRecord, state: unknown) => boolean,
  updateRecord: (record: ScopedRecord) => void,
): VNode {
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const record: ScopedRecord = {
        machine,
        content,
        renderFn: content.kind === "render" ? content.render : null,
        scope: null,
        signal,
        user: null as unknown as User<any, any>,
        detach: null as unknown as () => void,
        lastSnapshot: null,
        rerender: null as unknown as (snapshot: any) => void,
        matches,
      };
      const binding = createScopedBinding(el, record);
      record.user = binding.user;
      record.rerender = binding.rerender;
      records.set(el, record);
      updateRecord(record);
      signal.addEventListener(
        "abort",
        () => {
          records.delete(el);
        },
        { once: true },
      );
      record.detach = machine.attach(binding.user, signal);
    },
    onPatch: (el: HTMLElement) => {
      const record = records.get(el)!;
      updateRecord(record);
      if (record.scope && !record.matches(record, record.lastSnapshot.state)) {
        stopScope(record);
      }
      applyContent(record, content);
      if (record.machine !== machine) {
        record.detach();
        record.machine = machine;
        record.detach = machine.attach(record.user, record.signal);
      } else {
        record.rerender(record.lastSnapshot);
      }
    },
  });
}

export type MountContent<SnapshotType extends SnapshotLike, A> =
  | {
      readonly render: (snapshot: SnapshotWithActions<SnapshotType, A>) => VNode;
      readonly children?: never;
    }
  | {
      readonly render?: never;
      readonly children: (
        initial: SnapshotWithActions<SnapshotType, A>,
        signal: AbortSignal,
      ) => (snapshot: SnapshotWithActions<SnapshotType, A>) => VNode;
    };

export type MountProps<SnapshotType extends SnapshotLike, A> = {
  readonly machine: Machine<SnapshotType, A>;
} & MountContent<SnapshotType, A>;

const mountedRecords = new WeakMap<HTMLElement, ScopedRecord>();

export function Mount<SnapshotType extends SnapshotLike, A>(
  props: MountProps<SnapshotType, A>,
): VNode {
  const content: NormalizedContent = props.render
    ? { kind: "render", render: props.render as SnapshotRenderFn }
    : { kind: "children", setup: props.children as SnapshotSetupFn };
  return scopedVNode(
    mountedRecords,
    props.machine as Machine<any, any>,
    content,
    () => true,
    () => {},
  );
}

export function createMount<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): (props: MountContent<SnapshotType, A>) => VNode {
  return (props) => Mount({ ...props, machine });
}

type SnapshotAt<SnapshotType extends SnapshotLike, S extends string> = Extract<
  SnapshotType,
  { state: S }
>;

type ScopeAt<SnapshotType extends SnapshotLike, A, S extends string> = SnapshotWithActions<
  SnapshotAt<SnapshotType, S>,
  A
>;

export type WhenContent<SnapshotType extends SnapshotLike, A, S extends string> =
  | {
      readonly render: (
        value: ScopeAt<SnapshotType, A, S>["value"],
        actions: ScopeAt<SnapshotType, A, S>["actions"],
      ) => VNode;
      readonly children?: never;
    }
  | {
      readonly render?: never;
      readonly children: (
        initial: ScopeAt<SnapshotType, A, S>,
        signal: AbortSignal,
      ) => (
        value: ScopeAt<SnapshotType, A, S>["value"],
        actions: ScopeAt<SnapshotType, A, S>["actions"],
      ) => VNode;
    };

export type WhenProps<
  SnapshotType extends SnapshotLike,
  A,
  S extends SnapshotType["state"] & string,
> = {
  readonly machine: Machine<SnapshotType, A>;
  readonly state: S;
} & WhenContent<SnapshotType, A, S>;

const whenRecords = new WeakMap<HTMLElement, ScopedRecord>();
const whenStates = new WeakMap<ScopedRecord, unknown>();

export function When<
  SnapshotType extends SnapshotLike,
  A,
  const S extends SnapshotType["state"] & string,
>(props: WhenProps<SnapshotType, A, S>): VNode {
  const content: NormalizedContent = props.render
    ? {
        kind: "render",
        render: (snapshot) => props.render(snapshot.value, snapshot.actions),
      }
    : {
        kind: "children",
        setup: (initial, signal) => {
          const inner = props.children(initial, signal);
          return (snapshot) => inner(snapshot.value, snapshot.actions);
        },
      };
  return scopedVNode(
    whenRecords,
    props.machine as Machine<any, any>,
    content,
    (record, state) => state === whenStates.get(record),
    (record) => {
      whenStates.set(record, props.state);
    },
  );
}

export function createWhen<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): <const S extends SnapshotType["state"] & string>(
  props: { readonly state: S } & WhenContent<SnapshotType, A, S>,
) => VNode {
  return (props) => When({ ...props, machine });
}

export type WhenAnyContent<SnapshotType extends SnapshotLike, A, S extends string> =
  | {
      readonly render: (snapshot: ScopeAt<SnapshotType, A, S>) => VNode;
      readonly children?: never;
    }
  | {
      readonly render?: never;
      readonly children: (
        initial: ScopeAt<SnapshotType, A, S>,
        signal: AbortSignal,
      ) => (snapshot: ScopeAt<SnapshotType, A, S>) => VNode;
    };

export type WhenAnyProps<
  SnapshotType extends SnapshotLike,
  A,
  S extends SnapshotType["state"] & string,
> = {
  readonly machine: Machine<SnapshotType, A>;
  readonly states: readonly S[];
} & WhenAnyContent<SnapshotType, A, S>;

const whenAnyRecords = new WeakMap<HTMLElement, ScopedRecord>();
const whenAnyStates = new WeakMap<ScopedRecord, readonly unknown[]>();

export function WhenAny<
  SnapshotType extends SnapshotLike,
  A,
  const S extends SnapshotType["state"] & string,
>(props: WhenAnyProps<SnapshotType, A, S>): VNode {
  const content: NormalizedContent = props.render
    ? { kind: "render", render: props.render as SnapshotRenderFn }
    : { kind: "children", setup: props.children as SnapshotSetupFn };
  return scopedVNode(
    whenAnyRecords,
    props.machine as Machine<any, any>,
    content,
    (record, state) => whenAnyStates.get(record)!.includes(state),
    (record) => {
      whenAnyStates.set(record, props.states);
    },
  );
}

export function createWhenAny<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): <const S extends SnapshotType["state"] & string>(
  props: { readonly states: readonly S[] } & WhenAnyContent<SnapshotType, A, S>,
) => VNode {
  return (props) => WhenAny({ ...props, machine });
}

type MachineOf<T> =
  T extends MachineFactory<infer V, infer Tr, infer Extra>
    ? Machine<Snapshot<V, Extra>, ActionsByState<V, Tr, Extra>>
    : T extends Machine<infer S, infer A>
      ? Machine<S, A>
      : never;

export type MountOf<T> = [MachineOf<T>] extends [never]
  ? never
  : MachineOf<T> extends Machine<infer S, infer A>
    ? (props: MountContent<S, A>) => VNode
    : never;

export type WhenOf<T> = [MachineOf<T>] extends [never]
  ? never
  : MachineOf<T> extends Machine<infer S, infer A>
    ? <St extends S["state"] & string>(
        props: { readonly state: St } & WhenContent<S, A, St>,
      ) => VNode
    : never;

export type WhenAnyOf<T> = [MachineOf<T>] extends [never]
  ? never
  : MachineOf<T> extends Machine<infer S, infer A>
    ? <St extends S["state"] & string>(
        props: { readonly states: readonly St[] } & WhenAnyContent<S, A, St>,
      ) => VNode
    : never;

export type SnapshotOf<T> = [MachineOf<T>] extends [never]
  ? never
  : MachineOf<T> extends Machine<infer S, infer A>
    ? SnapshotWithActions<S, A>
    : never;

export type RenderOf<T> = [SnapshotOf<T>] extends [never] ? never : (props: SnapshotOf<T>) => VNode;
