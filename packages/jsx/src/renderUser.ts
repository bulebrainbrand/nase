import type { Machine, User } from "nase";
import { h, mount, patch, unmount, type VNode } from "./vdom";

export function createRenderUser<S, V, A>(
  container: HTMLElement,
  Component: (props: { state: S; value: V; actions: A }) => VNode,
): User<S, V, A> {
  return (_initialState, _initialValue, actions, signal) => {
    let prevVNode: VNode | null = null;
    signal.addEventListener("abort", () => {
      if (prevVNode) {
        unmount(prevVNode);
        prevVNode = null;
      }
    });
    return (state, value) => {
      const nextVNode = Component({ state, value, actions });
      if (!prevVNode) {
        mount(nextVNode, container);
      } else {
        patch(prevVNode, nextVNode, container);
      }
      prevVNode = nextVNode;
    };
  };
}

export function Mount<S, V, A>(props: {
  machine: Machine<S, V, A>;
  render: (snapshot: { state: S; value: V; actions: A }) => VNode;
}): VNode {
  return h("div", {
    style: "display: contents",
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const user = createRenderUser(el, props.render);
      props.machine.attach(user, signal);
    },
  });
}
