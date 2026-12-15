import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { defineMachine, type Snapshot } from "nase";
import { createRenderUser, Mount } from "../src/renderUser";
import { h, mount, patch, unmount, type VNode } from "../src/vdom";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

const definition = defineMachine<"idle" | "active", number>()({
  initial: { state: "idle", value: 0 },
  transitions: {
    activate: (curr): Snapshot<"idle" | "active", number> => ({
      state: "active",
      value: curr.value,
    }),
    setValue: (curr, value: number): Snapshot<"idle" | "active", number> => ({
      state: curr.state,
      value,
    }),
  },
});

beforeEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme");
});

describe("createRenderUser", () => {
  it("mounts the first render and patches later renders", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const user = createRenderUser<"idle" | "active", number, typeof machine.actions>(
      container,
      ({ state, value, actions }) =>
        h("button", { onClick: () => actions.setValue(value + 1) }, `${state}:${value}`),
    );

    const detach = machine.attach(user);

    expect(container.textContent).toBe("idle:0");

    machine.actions.activate();
    machine.actions.setValue(2);
    await flush();

    expect(container.textContent).toBe("active:2");

    detach();

    expect(container.childNodes.length).toBe(0);
  });

  it("unmounts immediately when aborted before the first render", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const machine = definition.spawn();
    const user = createRenderUser<"idle" | "active", number, typeof machine.actions>(
      container,
      () => h("div", null, "content"),
    );
    const controller = new AbortController();
    const update = user("idle", 0, machine.actions, controller.signal);

    controller.abort();

    expect(container.childNodes.length).toBe(0);

    update("idle", 0);
    expect(container.textContent).toBe("content");
  });
});

describe("Mount", () => {
  it("attaches a machine user and updates its subtree", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      h(Mount, {
        machine,
        render: ({
          state,
          value,
        }: {
          state: "idle" | "active";
          value: number;
          actions: typeof machine.actions;
        }) => h("p", { "data-mounted": state }, `${state}:${value}`),
      }),
    );

    mount(app, container);

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:0");

    machine.actions.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("active:0");

    unmount(app);
  });

  it("keeps the existing user when the parent is patched", async () => {
    const machine = definition.spawn();
    const attach = vi.spyOn(machine, "attach");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const render = ({ state, value }: { state: string; value: number; actions: unknown }) =>
      h("p", { "data-mounted": state }, `${state}:${value}`);
    const prev = h("main", null, h(Mount, { machine, render }), h("span", null, "sibling"));
    mount(prev, container);

    expect(attach).toHaveBeenCalledTimes(1);

    const next = h("main", null, h(Mount, { machine, render }), h("span", null, "sibling"));
    patch(prev, next, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("[data-mounted]").length).toBe(1);

    machine.actions.setValue(5);
    await flush();

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:5");

    unmount(next);
  });

  it("cleans up the mounted user when the parent unmounts", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      h(Mount, {
        machine,
        render: ({
          state,
        }: {
          state: "idle" | "active";
          value: number;
          actions: typeof machine.actions;
        }) => h("p", { "data-mounted": state }, state),
      }),
    );
    mount(app, container);

    expect(container.querySelector("[data-mounted]")).not.toBeNull();

    unmount(app);

    expect(container.querySelector("[data-mounted]")).toBeNull();

    machine.actions.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")).toBeNull();
  });
});

describe("Mount in JSX", () => {
  it("renders a VNode with display contents", () => {
    const machine = definition.spawn();
    const vnode: VNode = Mount({
      machine,
      render: () => h("span", null, "jsx"),
    });

    expect(vnode.type).toBe("div");
    expect(vnode.props.style).toBe("display: contents");
    expect(typeof vnode.props.onMount).toBe("function");
  });
});
