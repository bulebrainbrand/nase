import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vite-plus/test";
import { defineMachine, type Snapshot, type SnapshotWithActions } from "nase";
import {
  createMount,
  createRenderUser,
  createWhen,
  createWhenAny,
  Mount,
  When,
  WhenAny,
} from "../src/renderUser";
import { h, mount, patch, unmount, type VNode } from "../src/vdom";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

type Values = { idle: number; active: number };

const definition = defineMachine<Values>()({
  initial: { state: "idle", value: 0 },
  states: {
    idle: {
      transitions: {
        activate: (curr): Snapshot<Values> => ({
          state: "active",
          value: curr.value,
        }),
        setValue: (curr, value: number): Snapshot<Values> => ({
          state: curr.state,
          value,
        }),
      },
    },
    active: {
      transitions: {
        setValue: (curr, value: number): Snapshot<Values> => ({
          state: curr.state,
          value,
        }),
      },
    },
  },
});

type Actions = ReturnType<typeof definition.spawn>["actions"];
type View = SnapshotWithActions<Snapshot<Values>, Actions>;

type AnyValues = {
  idle: void;
  pending: { url: string };
  failed: Error;
  done: void;
};

const anyDefinition = defineMachine<AnyValues>()({
  initial: { state: "idle" },
  states: {
    idle: {
      transitions: {
        start: (_curr, url: string): Snapshot<AnyValues> => ({
          state: "pending",
          value: { url },
        }),
      },
    },
    pending: {
      transitions: {
        fail: (_curr, error: Error): Snapshot<AnyValues> => ({
          state: "failed",
          value: error,
        }),
        succeed: (): Snapshot<AnyValues> => ({
          state: "done",
        }),
      },
    },
    failed: {
      transitions: {
        reset: (): Snapshot<AnyValues> => ({
          state: "idle",
        }),
      },
    },
    done: {
      transitions: {
        reset: (): Snapshot<AnyValues> => ({
          state: "idle",
        }),
      },
    },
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
      children: (initial, signal) => {
        expectTypeOf(initial.state).toEqualTypeOf<"idle" | "active">();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        return ({ state, actions }) => {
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
        };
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
      h(
        Mount,
        { machine },
        () =>
          ({ state, value }: View) =>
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
    const app = h(
      BoundMount,
      null,
      () =>
        ({ state }: View) =>
          h("p", null, state),
    );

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

    expectTypeOf(BoundMount).parameter(0).toEqualTypeOf<
      | { readonly render: (snapshot: View) => VNode; readonly children?: never }
      | {
          readonly render?: never;
          readonly children: (initial: View, signal: AbortSignal) => (snapshot: View) => VNode;
        }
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

describe("When", () => {
  it("mounts only while the machine is in the matching state", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      When({
        machine,
        state: "active",
        render: (value, actions) =>
          h(
            "button",
            {
              "data-when": "active",
              onClick: () => actions.setValue(value + 1),
            },
            `active:${value}`,
          ),
      }),
    );

    mount(app, container);

    expect(container.querySelector("[data-when]")).toBeNull();

    machine.actions.idle.setValue(1);
    await flush();

    expect(container.querySelector("[data-when]")).toBeNull();

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-when]")?.textContent).toBe("active:1");

    machine.actions.active.setValue(4);
    await flush();

    expect(container.querySelector("[data-when]")?.textContent).toBe("active:4");

    unmount(app);

    expect(container.querySelector("[data-when]")).toBeNull();

    machine.actions.active.setValue(7);
    await flush();

    expect(container.querySelector("[data-when]")).toBeNull();
  });

  it("unmounts when leaving the matching state and cleans up when unmounted while unmatched", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      When({
        machine,
        state: "idle",
        children: () => (value) => h("p", { "data-when": "idle" }, `idle:${value}`),
      }),
    );

    mount(app, container);

    expect(container.querySelector("[data-when]")?.textContent).toBe("idle:0");

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-when]")).toBeNull();

    unmount(app);

    expect(container.querySelector("[data-when]")).toBeNull();
  });

  it("narrows value and actions by the literal state", () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const idleNode = When({
      machine,
      state: "idle",
      render: (value, actions) => {
        expectTypeOf(value).toEqualTypeOf<number>();
        expectTypeOf(actions).toEqualTypeOf<{
          activate: () => void;
          setValue: (value: number) => void;
        }>();
        return h("p", null, String(value));
      },
    });
    const activeNode = When({
      machine,
      state: "active",
      children: (initial, signal) => {
        expectTypeOf(initial.state).toEqualTypeOf<"active">();
        expectTypeOf(initial.value).toEqualTypeOf<number>();
        expectTypeOf(initial.actions).toEqualTypeOf<{
          setValue: (value: number) => void;
        }>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        return (value, actions) => {
          expectTypeOf(value).toEqualTypeOf<number>();
          expectTypeOf(actions).toEqualTypeOf<{
            setValue: (value: number) => void;
          }>();
          return h("p", null, String(value));
        };
      },
    });

    mount(idleNode, container);
    mount(activeNode, container);

    expect(container.textContent).toBe("0");

    unmount(idleNode);
    unmount(activeNode);
  });

  it("updates content and target state on patch without reattaching", async () => {
    const machine = definition.spawn();
    const attach = vi.spyOn(machine, "attach");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const first = When({
      machine,
      state: "idle",
      render: (value) => h("p", null, `first:${value}`),
    });
    mount(first, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("first:0");

    const second = When({
      machine,
      state: "idle",
      render: (value) => h("p", null, `second:${value}`),
    });
    patch(first, second, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("second:0");

    const third = When({
      machine,
      state: "active",
      render: (value) => h("p", null, `active:${value}`),
    });
    patch(second, third, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("");

    machine.actions.idle.activate();
    await flush();

    expect(container.textContent).toBe("active:0");

    unmount(third);
  });

  it("switches to a new machine when the machine prop changes", async () => {
    const first = definition.spawn();
    const second = definition.spawn();
    second.actions.idle.setValue(5);
    await flush();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const prev = When({
      machine: first,
      state: "idle",
      render: (value) => h("p", null, `first:${value}`),
    });
    mount(prev, container);

    expect(container.textContent).toBe("first:0");

    const next = When({
      machine: second,
      state: "idle",
      render: (value) => h("p", null, `second:${value}`),
    });
    patch(prev, next, container);

    expect(container.textContent).toBe("second:5");

    first.actions.idle.setValue(9);
    await flush();
    expect(container.textContent).toBe("second:5");

    second.actions.idle.setValue(8);
    await flush();
    expect(container.textContent).toBe("second:8");

    unmount(next);
    expect(container.textContent).toBe("");
  });
});

describe("createWhen", () => {
  it("binds a machine and renders via render or children", async () => {
    const machine = definition.spawn();
    const BoundWhen = createWhen(machine);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      h(BoundWhen, {
        state: "idle",
        render: (value: number) => h("span", { "data-idle": "true" }, `idle:${value}`),
      }),
      h(
        BoundWhen,
        { state: "active" },
        () => (value: number) => h("span", { "data-active": "true" }, `active:${value}`),
      ),
    );

    mount(app, container);

    expect(container.querySelector("[data-idle]")?.textContent).toBe("idle:0");
    expect(container.querySelector("[data-active]")).toBeNull();

    machine.actions.idle.activate();
    await flush();

    expect(container.querySelector("[data-idle]")).toBeNull();
    expect(container.querySelector("[data-active]")?.textContent).toBe("active:0");

    unmount(app);
  });

  it("keeps render and children mutually exclusive in types", () => {
    const BoundWhen = createWhen(definition.spawn());

    type ActiveProps =
      | {
          readonly state: "active";
          readonly render: (value: number, actions: { setValue: (value: number) => void }) => VNode;
          readonly children?: never;
        }
      | {
          readonly state: "active";
          readonly render?: never;
          readonly children: (
            initial: {
              readonly state: "active";
              readonly value: number;
              readonly actions: { setValue: (value: number) => void };
            },
            signal: AbortSignal,
          ) => (value: number, actions: { setValue: (value: number) => void }) => VNode;
        };

    const node: VNode = BoundWhen({
      state: "active",
      render: (value, actions) => {
        expectTypeOf(value).toEqualTypeOf<number>();
        expectTypeOf(actions).toEqualTypeOf<{ setValue: (value: number) => void }>();
        return h("p", null, String(value));
      },
    } satisfies ActiveProps);

    expect(node.type).toBe("div");
  });
});

describe("WhenAny", () => {
  it("mounts only while the machine is in any listed state", async () => {
    const machine = anyDefinition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      WhenAny({
        machine,
        states: ["pending", "failed"],
        render: (snapshot) =>
          h(
            "p",
            { "data-any": snapshot.state },
            snapshot.state === "pending" ? snapshot.value.url : snapshot.value.message,
          ),
      }),
    );

    mount(app, container);

    expect(container.querySelector("[data-any]")).toBeNull();

    machine.actions.idle.start("/a");
    await flush();

    const first = container.querySelector("[data-any]");
    expect(first?.getAttribute("data-any")).toBe("pending");
    expect(first?.textContent).toBe("/a");

    machine.actions.pending.fail(new Error("boom"));
    await flush();

    const second = container.querySelector("[data-any]");
    expect(second).toBe(first);
    expect(second?.getAttribute("data-any")).toBe("failed");
    expect(second?.textContent).toBe("boom");

    machine.actions.failed.reset();
    await flush();

    expect(container.querySelector("[data-any]")).toBeNull();

    machine.actions.idle.start("/b");
    await flush();

    expect(container.querySelector("[data-any]")?.textContent).toBe("/b");

    unmount(app);

    expect(container.querySelector("[data-any]")).toBeNull();

    machine.actions.pending.fail(new Error("late"));
    await flush();

    expect(container.querySelector("[data-any]")).toBeNull();
  });

  it("updates states and content on patch without reattaching", async () => {
    const machine = anyDefinition.spawn();
    const attach = vi.spyOn(machine, "attach");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const first = WhenAny({
      machine,
      states: ["idle"],
      render: () => h("p", null, "first"),
    });
    mount(first, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("first");

    const second = WhenAny({
      machine,
      states: ["idle"],
      render: () => h("p", null, "second"),
    });
    patch(first, second, container);

    expect(attach).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("second");

    const third = WhenAny({
      machine,
      states: ["pending"],
      render: (snapshot) => h("p", null, `pending:${snapshot.value.url}`),
    });
    patch(second, third, container);

    expect(container.textContent).toBe("");

    const fourth = WhenAny({
      machine,
      states: ["idle", "pending"],
      render: (snapshot) => h("p", null, `matched:${snapshot.state}`),
    });
    patch(third, fourth, container);

    expect(container.textContent).toBe("matched:idle");

    const fifth = WhenAny({
      machine,
      states: ["failed"],
      render: (snapshot) => h("p", null, `failed:${snapshot.value.message}`),
    });
    patch(fourth, fifth, container);

    expect(container.textContent).toBe("");

    machine.actions.idle.start("/a");
    await flush();

    expect(container.textContent).toBe("");

    const sixth = WhenAny({
      machine,
      states: ["pending", "failed"],
      render: (snapshot) => h("p", null, `matched:${snapshot.state}`),
    });
    patch(fifth, sixth, container);

    expect(container.textContent).toBe("matched:pending");

    machine.actions.pending.fail(new Error("boom"));
    await flush();

    expect(container.textContent).toBe("matched:failed");

    const seventh = WhenAny({
      machine,
      states: ["pending"],
      render: (snapshot) => h("p", null, `pending:${snapshot.value.url}`),
    });
    patch(sixth, seventh, container);

    expect(container.textContent).toBe("");

    const eighth = WhenAny({
      machine,
      states: ["pending", "failed"],
      render: (snapshot) => h("p", null, `again:${snapshot.state}`),
    });
    patch(seventh, eighth, container);

    expect(container.textContent).toBe("again:failed");
    expect(attach).toHaveBeenCalledTimes(1);

    unmount(eighth);
    expect(container.textContent).toBe("");
  });

  it("switches to a new machine when the machine prop changes", async () => {
    const first = anyDefinition.spawn();
    const second = anyDefinition.spawn();
    second.actions.idle.start("/second");
    await flush();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const prev = WhenAny({
      machine: first,
      states: ["pending"],
      render: (snapshot) => h("p", null, `first:${snapshot.value.url}`),
    });
    mount(prev, container);

    expect(container.textContent).toBe("");

    const next = WhenAny({
      machine: second,
      states: ["pending"],
      render: (snapshot) => h("p", null, `second:${snapshot.value.url}`),
    });
    patch(prev, next, container);

    expect(container.textContent).toBe("second:/second");

    first.actions.idle.start("/first");
    await flush();

    expect(container.textContent).toBe("second:/second");

    second.actions.pending.fail(new Error("boom"));
    await flush();

    expect(container.textContent).toBe("");

    unmount(next);
    expect(container.textContent).toBe("");
  });

  it("renders nothing when states is empty", async () => {
    const machine = anyDefinition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      WhenAny({
        machine,
        states: [],
        render: () => h("p", { "data-empty": "true" }, "empty"),
      }),
    );

    mount(app, container);
    expect(container.querySelector("[data-empty]")).toBeNull();

    machine.actions.idle.start("/a");
    await flush();
    expect(container.querySelector("[data-empty]")).toBeNull();

    unmount(app);
  });

  it("narrows the snapshot by the listed states", () => {
    const machine = anyDefinition.spawn();
    const node = WhenAny({
      machine,
      states: ["pending", "failed"],
      render: (snapshot) => {
        if (snapshot.state === "pending") {
          expectTypeOf(snapshot.value).toEqualTypeOf<{ url: string }>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<{
            fail: (error: Error) => void;
            succeed: () => void;
          }>();
        } else {
          expectTypeOf(snapshot.state).toEqualTypeOf<"failed">();
          expectTypeOf(snapshot.value).toEqualTypeOf<Error>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<{ reset: () => void }>();
        }
        return h("p", null, snapshot.state);
      },
    });

    expect(node.type).toBe("div");
  });
});

describe("createWhenAny", () => {
  it("binds a machine and renders via render or children", async () => {
    const machine = anyDefinition.spawn();
    const BoundWhenAny = createWhenAny(machine);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const app = h(
      "main",
      null,
      h(BoundWhenAny, {
        states: ["idle"],
        render: () => h("span", { "data-idle": "true" }, "idle"),
      }),
      h(
        BoundWhenAny,
        { states: ["pending", "failed"] },
        () =>
          (
            snapshot: SnapshotWithActions<
              Extract<Snapshot<AnyValues>, { state: "pending" | "failed" }>,
              typeof machine.actions
            >,
          ) =>
            h(
              "span",
              { "data-pending": "true" },
              snapshot.state === "pending" ? snapshot.value.url : snapshot.value.message,
            ),
      ),
    );

    mount(app, container);

    expect(container.querySelector("[data-idle]")?.textContent).toBe("idle");
    expect(container.querySelector("[data-pending]")).toBeNull();

    machine.actions.idle.start("/a");
    await flush();

    expect(container.querySelector("[data-idle]")).toBeNull();
    expect(container.querySelector("[data-pending]")?.textContent).toBe("/a");

    machine.actions.pending.fail(new Error("boom"));
    await flush();

    expect(container.querySelector("[data-pending]")?.textContent).toBe("boom");

    unmount(app);
  });

  it("keeps render and children mutually exclusive in types", () => {
    const machine = anyDefinition.spawn();
    const BoundWhenAny = createWhenAny(machine);

    type PendingSnapshot = SnapshotWithActions<
      Extract<Snapshot<AnyValues>, { state: "pending" }>,
      typeof machine.actions
    >;
    type FailedSnapshot = SnapshotWithActions<
      Extract<Snapshot<AnyValues>, { state: "failed" }>,
      typeof machine.actions
    >;
    type PendingProps =
      | {
          readonly states: readonly "pending"[];
          readonly render: (snapshot: PendingSnapshot) => VNode;
          readonly children?: never;
        }
      | {
          readonly states: readonly "pending"[];
          readonly render?: never;
          readonly children: (
            initial: PendingSnapshot,
            signal: AbortSignal,
          ) => (snapshot: PendingSnapshot) => VNode;
        };
    type FailedProps =
      | {
          readonly states: readonly "failed"[];
          readonly render: (snapshot: FailedSnapshot) => VNode;
          readonly children?: never;
        }
      | {
          readonly states: readonly "failed"[];
          readonly render?: never;
          readonly children: (
            initial: FailedSnapshot,
            signal: AbortSignal,
          ) => (snapshot: FailedSnapshot) => VNode;
        };

    const renderNode: VNode = BoundWhenAny({
      states: ["pending"],
      render: (snapshot) => {
        expectTypeOf(snapshot.value).toEqualTypeOf<{ url: string }>();
        expectTypeOf(snapshot.actions).toEqualTypeOf<{
          fail: (error: Error) => void;
          succeed: () => void;
        }>();
        return h("p", null, snapshot.value.url);
      },
    } satisfies PendingProps);
    const childrenNode: VNode = BoundWhenAny({
      states: ["failed"],
      children: (initial, signal) => {
        expectTypeOf(initial.value).toEqualTypeOf<Error>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        return (snapshot) => {
          expectTypeOf(snapshot.value).toEqualTypeOf<Error>();
          expectTypeOf(snapshot.actions).toEqualTypeOf<{ reset: () => void }>();
          return h("p", null, snapshot.value.message);
        };
      },
    } satisfies FailedProps);

    expect(renderNode.type).toBe("div");
    expect(childrenNode.type).toBe("div");
  });
});

describe("two-stage children", () => {
  it("runs Mount setup once and aborts its signal on unmount", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const setups: Array<{ initial: View; signal: AbortSignal }> = [];
    const children = (initial: View, signal: AbortSignal) => {
      setups.push({ initial, signal });
      let renders = 0;
      return ({ state, value }: View) => {
        renders += 1;
        return h("p", null, `${state}:${value}:${renders}`);
      };
    };
    const prev = Mount({ machine, children });
    mount(prev, container);

    expect(setups).toHaveLength(1);
    expect(setups[0].initial.state).toBe("idle");
    expect(setups[0].initial.value).toBe(0);
    expect(setups[0].signal.aborted).toBe(false);
    expect(container.textContent).toBe("idle:0:1");

    machine.actions.idle.setValue(2);
    await flush();
    machine.actions.idle.activate();
    await flush();

    expect(setups).toHaveLength(1);
    expect(container.textContent).toBe("active:2:3");

    const next = Mount({
      machine,
      children: () => () => h("p", null, "replaced"),
    });
    patch(prev, next, container);

    expect(setups).toHaveLength(1);
    expect(container.textContent).toBe("active:2:4");

    unmount(next);

    expect(setups[0].signal.aborted).toBe(true);
    expect(container.textContent).toBe("");
  });

  it("reruns Mount setup with a fresh signal when the machine prop changes", async () => {
    const first = definition.spawn();
    const second = definition.spawn();
    second.actions.idle.setValue(5);
    await flush();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const children = (initial: View, signal: AbortSignal) => {
      signals.push(signal);
      return ({ state, value }: View) => h("p", null, `${initial.value}:${state}:${value}`);
    };
    const prev = Mount({ machine: first, children });
    mount(prev, container);
    expect(container.textContent).toBe("0:idle:0");

    const next = Mount({ machine: second, children });
    patch(prev, next, container);

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    expect(container.textContent).toBe("5:idle:5");

    unmount(next);
    expect(signals[1].aborted).toBe(true);
  });

  it("switches between render and children forms on patch", () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const first = Mount({
      machine,
      render: ({ state }: View) => h("p", null, `render:${state}`),
    });
    mount(first, container);
    expect(container.textContent).toBe("render:idle");

    const second = Mount({
      machine,
      children: (_initial, signal) => {
        signals.push(signal);
        return ({ state }: View) => h("p", null, `children:${state}`);
      },
    });
    patch(first, second, container);
    expect(container.textContent).toBe("children:idle");
    expect(signals[0].aborted).toBe(false);

    const third = Mount({
      machine,
      render: ({ state }: View) => h("p", null, `render-again:${state}`),
    });
    patch(second, third, container);
    expect(container.textContent).toBe("render-again:idle");
    expect(signals[0].aborted).toBe(true);

    unmount(third);
  });

  it("aborts the setup signal when Mount setup throws", () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    let captured: AbortSignal | null = null;
    const app = Mount({
      machine,
      children: (_initial, signal) => {
        captured = signal;
        throw new Error("setup failed");
      },
    });

    expect(() => mount(app, container)).toThrow("setup failed");
    expect(captured!.aborted).toBe(true);
  });

  it("runs When setup on entry, keeps it across value changes, and aborts on exit", async () => {
    const machine = definition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const setups: Array<{ value: number; signal: AbortSignal }> = [];
    const app = When({
      machine,
      state: "idle",
      children: (initial, signal) => {
        setups.push({ value: initial.value, signal });
        return (value) => h("p", null, `idle:${initial.value}:${value}`);
      },
    });
    mount(app, container);

    expect(setups).toHaveLength(1);
    expect(container.textContent).toBe("idle:0:0");

    machine.actions.idle.setValue(3);
    await flush();

    expect(setups).toHaveLength(1);
    expect(setups[0].signal.aborted).toBe(false);
    expect(container.textContent).toBe("idle:0:3");

    machine.actions.idle.activate();
    await flush();

    expect(setups[0].signal.aborted).toBe(true);
    expect(container.textContent).toBe("");

    unmount(app);
  });

  it("reruns When setup on re-entry and when the state prop moves into match", async () => {
    const machine = anyDefinition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const children = (initial: { readonly value: { url: string } }, signal: AbortSignal) => {
      signals.push(signal);
      return (value: { url: string }) => h("p", null, `${initial.value.url}:${value.url}`);
    };
    const first = When({ machine, state: "pending", children });
    mount(first, container);
    expect(signals).toHaveLength(0);

    machine.actions.idle.start("/a");
    await flush();
    expect(signals).toHaveLength(1);
    expect(container.textContent).toBe("/a:/a");

    machine.actions.pending.fail(new Error("boom"));
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("");

    machine.actions.failed.reset();
    await flush();
    machine.actions.idle.start("/b");
    await flush();
    expect(signals).toHaveLength(2);
    expect(container.textContent).toBe("/b:/b");

    const second = When({
      machine,
      state: "failed",
      children: () => () => h("p", null, "failed"),
    });
    patch(first, second, container);
    expect(signals[1].aborted).toBe(true);
    expect(container.textContent).toBe("");

    machine.actions.pending.fail(new Error("again"));
    await flush();
    expect(container.textContent).toBe("failed");

    unmount(second);
  });

  it("reruns When setup when the machine prop changes", async () => {
    const first = definition.spawn();
    const second = definition.spawn();
    second.actions.idle.setValue(7);
    await flush();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const children = (initial: { readonly value: number }, signal: AbortSignal) => {
      signals.push(signal);
      return (value: number) => h("p", null, `${initial.value}:${value}`);
    };
    const prev = When({ machine: first, state: "idle", children });
    mount(prev, container);
    expect(container.textContent).toBe("0:0");

    const next = When({ machine: second, state: "idle", children });
    patch(prev, next, container);

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("7:7");

    unmount(next);
    expect(signals[1].aborted).toBe(true);
  });

  it("keeps WhenAny setup across states in the set and aborts when leaving it", async () => {
    const machine = anyDefinition.spawn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const app = WhenAny({
      machine,
      states: ["pending", "failed"],
      children: (initial, signal) => {
        signals.push(signal);
        return (snapshot) =>
          h(
            "p",
            null,
            `${initial.state}:${snapshot.state}:${
              snapshot.state === "pending" ? snapshot.value.url : snapshot.value.message
            }`,
          );
      },
    });
    mount(app, container);
    expect(signals).toHaveLength(0);

    machine.actions.idle.start("/a");
    await flush();
    expect(signals).toHaveLength(1);
    expect(container.textContent).toBe("pending:pending:/a");

    machine.actions.pending.fail(new Error("boom"));
    await flush();
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);
    expect(container.textContent).toBe("pending:failed:boom");

    machine.actions.failed.reset();
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("");

    machine.actions.idle.start("/b");
    await flush();
    expect(signals).toHaveLength(2);
    expect(container.textContent).toBe("pending:pending:/b");

    unmount(app);
    expect(signals[1].aborted).toBe(true);
  });

  it("keeps WhenAny setup when states change but still match, aborts when they stop matching", async () => {
    const machine = anyDefinition.spawn();
    machine.actions.idle.start("/a");
    await flush();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const children = (_initial: unknown, signal: AbortSignal) => {
      signals.push(signal);
      return (snapshot: { readonly state: string }) => h("p", null, snapshot.state);
    };
    const first = WhenAny({ machine, states: ["pending"], children });
    mount(first, container);
    expect(signals).toHaveLength(1);
    expect(container.textContent).toBe("pending");

    const second = WhenAny({ machine, states: ["pending", "failed"], children });
    patch(first, second, container);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);
    expect(container.textContent).toBe("pending");

    const third = WhenAny({ machine, states: ["failed"], children });
    patch(second, third, container);
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("");

    machine.actions.pending.fail(new Error("boom"));
    await flush();
    expect(signals).toHaveLength(2);
    expect(container.textContent).toBe("failed");

    unmount(third);
    expect(signals[1].aborted).toBe(true);
  });

  it("reruns WhenAny setup when the machine prop changes", async () => {
    const first = anyDefinition.spawn();
    const second = anyDefinition.spawn();
    first.actions.idle.start("/first");
    second.actions.idle.start("/second");
    await flush();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const signals: AbortSignal[] = [];
    const children = (initial: { readonly value: { url: string } }, signal: AbortSignal) => {
      signals.push(signal);
      return (snapshot: { readonly value: { url: string } }) =>
        h("p", null, `${initial.value.url}:${snapshot.value.url}`);
    };
    const prev = WhenAny({ machine: first, states: ["pending"], children });
    mount(prev, container);
    expect(container.textContent).toBe("/first:/first");

    const next = WhenAny({ machine: second, states: ["pending"], children });
    patch(prev, next, container);

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(container.textContent).toBe("/second:/second");

    unmount(next);
    expect(signals[1].aborted).toBe(true);
  });
});
