import type { Machine, SnapshotLike, SnapshotWithActions, User } from "nase";
import { h, mount, patch, unmount, type VNode } from "./vdom";

export function createRenderUser<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotWithActions<SnapshotType, A>) => VNode,
): User<SnapshotType, A> {
  return (_initial, signal) => {
    let prevVNode: VNode | null = null;
    signal.addEventListener("abort", () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    return (snapshot) => {
      const nextVNode = Component(snapshot);
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
  };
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

export function Mount<SnapshotType extends SnapshotLike, A>(
  props: MountProps<SnapshotType, A>,
): VNode {
  const content = props.render ?? props.children;
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const user = createRenderUser<SnapshotType, A>(el, content!);
      props.machine.attach(user, signal);
    },
  });
}

export function createMount<SnapshotType extends SnapshotLike, A>(
  machine: Machine<SnapshotType, A>,
): (props: MountContent<SnapshotType, A>) => VNode {
  return (props) => Mount({ ...props, machine });
}
