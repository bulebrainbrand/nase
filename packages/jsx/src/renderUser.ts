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

export function Mount<SnapshotType extends SnapshotLike, A>(props: {
  machine: Machine<SnapshotType, A>;
  render: (snapshot: SnapshotWithActions<SnapshotType, A>) => VNode;
}): VNode {
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const user = createRenderUser<SnapshotType, A>(el, props.render);
      props.machine.attach(user, signal);
    },
  });
}
