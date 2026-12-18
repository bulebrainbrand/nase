import type { Machine, SnapshotLike, SnapshotWithActions, User } from "nase";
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
  return {
    user,
    rerender: (snapshot: SnapshotWithActions<SnapshotType, A>) => {
      updateSnapshot!(snapshot);
    },
  };
}

export function createRenderUser<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotWithActions<SnapshotType, A>) => VNode,
): User<SnapshotType, A> {
  return createRenderBinding(container, Component).user;
}

export type MountContent<SnapshotType extends SnapshotLike, A> =
  | {
      readonly render: (snapshot: SnapshotWithActions<SnapshotType, A>) => VNode;
      readonly children?: never;
    }
  | {
      readonly render?: never;
      readonly children: (snapshot: SnapshotWithActions<SnapshotType, A>) => VNode;
    };

export type MountProps<SnapshotType extends SnapshotLike, A> = {
  readonly machine: Machine<SnapshotType, A>;
} & MountContent<SnapshotType, A>;

type MountedContent = (snapshot: any) => VNode;

type MountedRecord = {
  machine: Machine<any, any>;
  content: MountedContent;
  signal: AbortSignal;
  user: User<any, any>;
  detach: () => void;
  lastSnapshot: any;
  rerender: (snapshot: any) => void;
};

const mountedRecords = new WeakMap<HTMLElement, MountedRecord>();

export function Mount<SnapshotType extends SnapshotLike, A>(
  props: MountProps<SnapshotType, A>,
): VNode {
  const content = (props.render ?? props.children) as MountedContent;
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      let record!: MountedRecord;
      const binding = createRenderBinding(el, (snapshot: any) => {
        record.lastSnapshot = snapshot;
        return record.content(snapshot);
      });
      record = {
        machine: props.machine as Machine<any, any>,
        content,
        signal,
        user: binding.user as User<any, any>,
        detach: null as unknown as () => void,
        lastSnapshot: null,
        rerender: binding.rerender as (snapshot: any) => void,
      };
      mountedRecords.set(el, record);
      signal.addEventListener(
        "abort",
        () => {
          mountedRecords.delete(el);
        },
        { once: true },
      );
      record.detach = props.machine.attach(binding.user as User<SnapshotType, A>, signal);
    },
    onPatch: (el: HTMLElement) => {
      const record = mountedRecords.get(el)!;
      record.content = content;
      if (record.machine !== props.machine) {
        record.detach();
        record.machine = props.machine as Machine<any, any>;
        record.detach = props.machine.attach(record.user, record.signal);
      } else {
        record.rerender(record.lastSnapshot);
      }
    },
  });
}

export function createMount<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): (props: MountContent<SnapshotType, A>) => VNode {
  return (props) => Mount({ ...props, machine });
}

type SnapshotAt<SnapshotType extends SnapshotLike, S extends SnapshotType["state"]> = Extract<
  SnapshotType,
  { state: S }
>;

type ScopeAt<
  SnapshotType extends SnapshotLike,
  A,
  S extends SnapshotType["state"],
> = SnapshotWithActions<SnapshotAt<SnapshotType, S>, A>;

export type WhenContent<SnapshotType extends SnapshotLike, A, S extends SnapshotType["state"]> =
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
        value: ScopeAt<SnapshotType, A, S>["value"],
        actions: ScopeAt<SnapshotType, A, S>["actions"],
      ) => VNode;
    };

export type WhenProps<SnapshotType extends SnapshotLike, A, S extends SnapshotType["state"]> = {
  readonly machine: Machine<SnapshotType, A>;
  readonly state: S;
} & WhenContent<SnapshotType, A, S>;

type WhenContentFn = (value: any, actions: any) => VNode;

type WhenRecord = {
  machine: Machine<any, any>;
  state: unknown;
  content: WhenContentFn;
  signal: AbortSignal;
  user: User<any, any>;
  detach: () => void;
  lastSnapshot: any;
  rerender: (snapshot: any) => void;
};

const whenRecords = new WeakMap<HTMLElement, WhenRecord>();

function createWhenBinding(
  container: HTMLElement,
  getState: () => unknown,
  renderContent: WhenContentFn,
  onSnapshot: (snapshot: any) => void,
) {
  let prevVNode: VNode | null = null;
  let updateSnapshot: ((snapshot: any) => void) | null = null;
  const user: User<any, any> = (_initial, signal) => {
    signal.addEventListener("abort", () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    updateSnapshot = (snapshot) => {
      onSnapshot(snapshot);
      if (snapshot.state !== getState()) {
        if (prevVNode) {
          unmount(prevVNode);
          prevVNode = null;
        }
        return;
      }
      const nextVNode = renderContent(snapshot.value, snapshot.actions);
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

export function When<SnapshotType extends SnapshotLike, A, const S extends SnapshotType["state"]>(
  props: WhenProps<SnapshotType, A, S>,
): VNode {
  const content = (props.render ?? props.children) as WhenContentFn;
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      let record!: WhenRecord;
      const binding = createWhenBinding(
        el,
        () => record.state,
        (value, actions) => record.content(value, actions),
        (snapshot) => {
          record.lastSnapshot = snapshot;
        },
      );
      record = {
        machine: props.machine as Machine<any, any>,
        state: props.state,
        content,
        signal,
        user: binding.user,
        detach: null as unknown as () => void,
        lastSnapshot: null,
        rerender: binding.rerender,
      };
      whenRecords.set(el, record);
      signal.addEventListener(
        "abort",
        () => {
          whenRecords.delete(el);
        },
        { once: true },
      );
      record.detach = props.machine.attach(binding.user as User<SnapshotType, A>, signal);
    },
    onPatch: (el: HTMLElement) => {
      const record = whenRecords.get(el)!;
      record.content = content;
      record.state = props.state;
      if (record.machine !== props.machine) {
        record.detach();
        record.machine = props.machine as Machine<any, any>;
        record.detach = props.machine.attach(record.user, record.signal);
      } else {
        record.rerender(record.lastSnapshot);
      }
    },
  });
}

export function createWhen<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): <const S extends SnapshotType["state"]>(
  props: { readonly state: S } & WhenContent<SnapshotType, A, S>,
) => VNode {
  return (props) => When({ ...props, machine });
}
