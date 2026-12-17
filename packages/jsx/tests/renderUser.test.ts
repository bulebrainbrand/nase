import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import { defineMachine, type Snapshot, type SnapshotWithActions } from "nase";
import { createMount, createRenderUser, Mount } from "../src/renderUser";
import { h, mount, patch, unmount, type VNode } from "../src/vdom";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type Values = { idle: number; active: number };

const definition = defineMachine<Values>()({
  initial: { state: "idle", value: 0 },
  transitions: {
    idle: {
      activate: (curr): Snapshot<Values> => ({
        state: "active",
        value: curr.value,
      }),
      setValue: (curr, value: number): Snapshot<Values> => ({
        state: curr.state,
        value,
      }),
    },
    active: {
      setValue: (curr, value: number): Snapshot<Values> => ({
        state: curr.state,
        value,
      }),
    },
  },
});

type Actions = ReturnType<typeof definition.spawn>["actions"];
type View = SnapshotWithActions<Snapshot<Values>, Actions>;

beforeEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme");
});

describe("createRenderUser", () => {
  it("mounts the first render and patches later renders", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const user = createRenderUser<Snapshot<Values>, typeof machine.actions>(
      container,
      ({ state, value, actions }) =>
        h("button", { onClick: () => actions.setValue(value + 1) }, `${state}:${value}`),
    );

    const detach = machine.attach(user);

    expect(container.textContent).toBe("idle:0");

    machine.actions.idle.activate();
    machine.actions.active.setValue(2);
    await flush();

    expect(container.textContent).toBe("active:2");

    detach();

    expect(container.childNodes.length).toBe(0);
  });

  it("unmounts immediately when aborted before the first render", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const machine = definition.spawn();
    const user = createRenderUser<Snapshot<Values>, typeof machine.actions>(container, () =>
      h("div", null, "content"),
    );
    const controller = new AbortController();
    const update = user(
      { state: "idle", value: 0, actions: machine.actions.idle },
      controller.signal,
    );

    controller.abort();

    expect(container.childNodes.length).toBe(0);

    update({ state: "idle", value: 0, actions: machine.actions.idle });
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
        render: ({ state, value }: View) => h("p", { "data-mounted": state }, `${state}:${value}`),
      }),
    );

    mount(app, container);

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:0");

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("active:0");

    unmount(app);
  });

  it("keeps the existing user when the parent is patched", async () => {
    const machine = definition.spawn();
    const attach = vi.spyOn(machine, "attach");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const render = ({
      state,
      value,
    }: SnapshotWithActions<Snapshot<Values>, typeof machine.actions>) =>
      h("p", { "data-mounted": state }, `${state}:${value}`);
    const prev = h("main", null, h(Mount, { machine, render }), h("span", null, "sibling"));
    mount(prev, container);

    expect(attach).toHaveBeenCalledTimes(1);

    const next = h("main", null, h(Mount, { machine, render }), h("span", null, "sibling"));
    patch(prev, next, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("[data-mounted]").length).toBe(1);

    machine.actions.idle.setValue(5);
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
        render: ({ state }: View) => h("p", { "data-mounted": state }, state),
      }),
    );
    mount(app, container);

    expect(container.querySelector("[data-mounted]")).not.toBeNull();

    unmount(app);

    expect(container.querySelector("[data-mounted]")).toBeNull();

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")).toBeNull();
  });

  it("passes only the actions of the current state to render", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const seen: string[] = [];
    const app = h(
      "main",
      null,
      h(Mount, {
        machine,
        render: ({ state, actions }: View) => {
          seen.push(`${state}:${Object.keys(actions).sort().join(",")}`);
          return h("p", null, state);
        },
      }),
    );
    mount(app, container);

    machine.actions.idle.activate();
    await flush();

    expect(seen).toEqual(["idle:activate,setValue", "active:setValue"]);

    unmount(app);
  });

  it("narrows actions by the state type in render", () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      Mount({
        machine,
        render: ({ state, actions }) => {
          if (state === "idle") {
            expectTypeOf(actions).toEqualTypeOf<{
              activate: () => void;
              setValue: (value: number) => void;
            }>();
          } else {
            expectTypeOf(actions).toEqualTypeOf<{
              setValue: (value: number) => void;
            }>();
          }
          return h("p", null, state);
        },
      }),
    );

    mount(app, container);
    expect(container.textContent).toBe("idle");
    unmount(app);
  });

  it("narrows actions by the state type in children", () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = Mount({
      machine,
      children: ({ state, actions }) => {
        if (state === "idle") {
          expectTypeOf(actions).toEqualTypeOf<{
            activate: () => void;
            setValue: (value: number) => void;
          }>();
        } else {
          expectTypeOf(actions).toEqualTypeOf<{
            setValue: (value: number) => void;
          }>();
        }
        return h("p", null, state);
      },
    });

    mount(app, container);
    expect(container.textContent).toBe("idle");
    unmount(app);
  });

  it("renders through a children render prop passed as the JSX child", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      h(Mount, { machine }, ({ state, value }: View) =>
        h("p", { "data-mounted": state }, `${state}:${value}`),
      ),
    );

    mount(app, container);

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:0");

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("active:0");

    unmount(app);
  });
});

describe("createMount", () => {
  it("binds a machine and renders through a render prop", async () => {
    const machine = definition.spawn();
    const BoundMount = createMount(machine);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(BoundMount, {
      render: ({ state, value }: View) => h("p", { "data-mounted": state }, `${state}:${value}`),
    });

    mount(app, container);

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:0");

    machine.actions.idle.setValue(3);
    await flush();

    expect(container.querySelector("[data-mounted]")?.textContent).toBe("idle:3");

    unmount(app);

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-mounted]")).toBeNull();
  });

  it("binds a machine and renders through a children render prop", () => {
    const machine = definition.spawn();
    const BoundMount = createMount(machine);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(BoundMount, null, ({ state }: View) => h("p", null, state));

    mount(app, container);

    expect(container.textContent).toBe("idle");

    unmount(app);
  });

  it("updates mounted render content without reattaching", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const prev = Mount({
      machine,
      render: ({ state }: View) => h("p", null, `first:${state}`),
    });
    mount(prev, container);

    const next = Mount({
      machine,
      render: ({ state }: View) => h("p", null, `updated:${state}`),
    });
    patch(prev, next, container);
    expect(container.textContent).toBe("updated:idle");

    machine.actions.idle.activate();
    await flush();

    expect(container.textContent).toBe("updated:active");

    unmount(next);
    machine.actions.active.setValue(4);
    await flush();

    expect(container.textContent).toBe("");
  });

  it("switches to a new machine when the machine prop changes", async () => {
    const first = definition.spawn();
    const second = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const prev = Mount({
      machine: first,
      render: ({ state, value }: View) => h("p", null, `first:${state}:${value}`),
    });
    mount(prev, container);
    expect(container.textContent).toBe("first:idle:0");

    const next = Mount({
      machine: second,
      render: ({ state, value }: View) => h("p", null, `second:${state}:${value}`),
    });
    patch(prev, next, container);
    expect(container.textContent).toBe("second:idle:0");

    first.actions.idle.setValue(9);
    await flush();
    expect(container.textContent).toBe("second:idle:0");

    second.actions.idle.setValue(3);
    await flush();
    expect(container.textContent).toBe("second:idle:3");

    unmount(next);
    expect(container.textContent).toBe("");
  });

  it("keeps render and children mutually exclusive in types", () => {
    const BoundMount = createMount(definition.spawn());

    expectTypeOf(BoundMount)
      .parameter(0)
      .toEqualTypeOf<
        | { readonly render: (snapshot: View) => VNode; readonly children?: never }
        | { readonly render?: never; readonly children: (snapshot: View) => VNode }
      >();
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
    expect(typeof vnode.props.onPatch).toBe("function");
  });
});
