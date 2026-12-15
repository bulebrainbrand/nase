import type { Machine, SnapshotLike, User } from "nase";
import { h, mount, patch, unmount, type VNode } from "./vdom";

export function createRenderUser<SnapshotType extends SnapshotLike, A>(
  container: HTMLElement,
  Component: (props: SnapshotType & { actions: A }) => VNode,
): User<SnapshotType, A> {
  return (_initial, actions, signal) => {
    let prevVNode: VNode | null = null;
    signal.addEventListener("abort", () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    return (snapshot) => {
      const nextVNode = Component({ ...snapshot, actions });
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
  };
}

export function Mount<M extends Machine<any, any>>(props: {
  machine: M;
  render: (snapshot: ReturnType<M["getSnapshot"]> & { actions: M["actions"] }) => VNode;
}): VNode {
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const user = createRenderUser<ReturnType<M["getSnapshot"]>, M["actions"]>(el, props.render);
      props.machine.attach(user, signal);
    },
  });
}
