import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { combine, defineMachine, type Snapshot } from "nase";
import {
  createMount,
  createWhen,
  createWhenAny,
  type MountOf,
  type RenderOf,
  type SnapshotOf,
  type WhenAnyOf,
  type WhenOf,
} from "../src/renderUser";
import { h, mount, type VNode } from "../src/vdom";

type Values = { idle: number; active: number };

const definition = defineMachine<Values>()({
  initial: { state: "idle", value: 0 },
  states: {
    idle: {
      transitions: {
        activate: (curr): Snapshot<Values> => ({ state: "active", value: curr.value }),
      },
    },
    active: {
      transitions: {
        setValue: (_curr, value: number): Snapshot<Values> => ({ state: "active", value }),
      },
    },
  },
});

describe("mount type utilities", () => {
  it("derives mount types from a definition", () => {
    const machine = definition.spawn();
    const BoundMount: MountOf<typeof definition> = createMount(machine);
    const BoundWhen: WhenOf<typeof definition> = createWhen(machine);
    const BoundWhenAny: WhenAnyOf<typeof definition> = createWhenAny(machine);

    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(
      h(
        "div",
        null,
        BoundMount({
          render: (snapshot) => {
            expectTypeOf(snapshot.state).toEqualTypeOf<"idle" | "active">();
            expectTypeOf(snapshot.value).toEqualTypeOf<number>();
            return h("p", null, snapshot.state);
          },
        }),
        BoundWhen({
          state: "active",
          children: (initial, signal) => {
            expectTypeOf(initial.state).toEqualTypeOf<"active">();
            expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
            return (value, actions) => {
              expectTypeOf(value).toEqualTypeOf<number>();
              expectTypeOf(actions.setValue).parameter(0).toEqualTypeOf<number>();
              return h("p", null, String(value));
            };
          },
        }),
        BoundWhenAny({
          states: ["idle", "active"],
          render: (snapshot) => h("p", null, snapshot.state),
        }),
      ),
      container,
    );

    expect(container.textContent).toContain("idle");
  });

  it("derives mount types from a machine", () => {
    const machine = definition.spawn();
    const combined = combine({ machine, other: definition.spawn() });
    const BoundMount: MountOf<typeof machine> = createMount(machine);
    const CombinedMount: MountOf<typeof combined> = createMount(combined);
    const BoundWhen: WhenOf<typeof machine> = createWhen(machine);
    const BoundWhenAny: WhenAnyOf<typeof machine> = createWhenAny(machine);

    expectTypeOf(BoundMount).toEqualTypeOf<MountOf<typeof definition>>();
    expectTypeOf(BoundWhen).toEqualTypeOf<WhenOf<typeof definition>>();
    expectTypeOf(BoundWhenAny).toEqualTypeOf<WhenAnyOf<typeof definition>>();
    expectTypeOf(CombinedMount).not.toBeAny();
  });

  it("types props that receive a bound mount", () => {
    function Panel(props: { Mount: MountOf<typeof definition>; label: string }): VNode {
      return props.Mount({
        render: ({ state, value }) => h("p", null, `${props.label}:${state}:${value}`),
      });
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(Panel({ Mount: createMount(definition.spawn()), label: "panel" }), container);

    expect(container.textContent).toBe("panel:idle:0");
  });

  it("derives render snapshot types from a definition or machine", () => {
    const machine = definition.spawn();
    const combined = combine({ machine, other: definition.spawn() });

    function Panel(props: SnapshotOf<typeof definition>): VNode {
      expectTypeOf(props.state).toEqualTypeOf<"idle" | "active">();
      expectTypeOf(props.value).toEqualTypeOf<number>();
      return h("p", null, props.state);
    }
    const RenderPanel: RenderOf<typeof definition> = (props) => {
      expectTypeOf(props.state).toEqualTypeOf<"idle" | "active">();
      return h("p", null, props.state);
    };
    const MachineRender: RenderOf<typeof machine> = (props) => h("p", null, props.state);
    expectTypeOf<SnapshotOf<typeof combined>["state"]["machine"]>().toEqualTypeOf<
      "idle" | "active"
    >();
    expectTypeOf<SnapshotOf<typeof combined>["machine"]["state"]>().toEqualTypeOf<
      "idle" | "active"
    >();
    expectTypeOf<SnapshotOf<typeof combined>["other"]["value"]>().toEqualTypeOf<number>();

    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(createMount(machine)({ render: Panel }), container);
    expect(container.textContent).toBe("idle");
    expectTypeOf(MachineRender).not.toBeAny();
    expectTypeOf(RenderPanel).not.toBeAny();
  });
  it("keeps snapshot extra fields through mount type utilities", () => {
    type ExtraValues = { editing: { text: string }; saved: { text: string } };
    type Extra = { readonly revision: number };
    const extraDefinition = defineMachine<ExtraValues, Extra>()({
      initial: { state: "editing", value: { text: "" }, revision: 0 },
      states: {
        editing: {
          transitions: {
            save: (curr): Snapshot<ExtraValues, Extra> => ({
              ...curr,
              state: "saved",
              value: curr.value,
            }),
          },
        },
        saved: { transitions: {} },
      },
    });
    const machine = extraDefinition.spawn();
    const DefinitionMount: MountOf<typeof extraDefinition> = createMount(machine);
    const MachineMount: MountOf<typeof machine> = createMount(machine);
    const DefinitionWhen: WhenOf<typeof extraDefinition> = createWhen(machine);
    const MachineWhenAny: WhenAnyOf<typeof machine> = createWhenAny(machine);

    expectTypeOf<SnapshotOf<typeof extraDefinition>["revision"]>().toEqualTypeOf<number>();
    expectTypeOf<SnapshotOf<typeof machine>["revision"]>().toEqualTypeOf<number>();
    expectTypeOf(DefinitionMount).toEqualTypeOf<MountOf<typeof machine>>();
    expectTypeOf(MachineMount).toEqualTypeOf<MountOf<typeof extraDefinition>>();

    const RenderPanel: RenderOf<typeof extraDefinition> = (props) => {
      expectTypeOf(props.revision).toEqualTypeOf<number>();
      return h("p", null, `${props.state}:${props.revision}`);
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    mount(
      h(
        "div",
        null,
        DefinitionMount({
          render: (snapshot) => {
            expectTypeOf(snapshot.revision).toEqualTypeOf<number>();
            return RenderPanel(snapshot);
          },
        }),
        DefinitionWhen({
          state: "editing",
          children: (initial) => {
            expectTypeOf(initial.revision).toEqualTypeOf<number>();
            return (value) => h("p", null, value.text);
          },
        }),
        MachineWhenAny({
          states: ["editing", "saved"],
          render: (snapshot) => {
            expectTypeOf(snapshot.revision).toEqualTypeOf<number>();
            return h("p", null, snapshot.state);
          },
        }),
      ),
      container,
    );

    expect(container.textContent).toContain("editing:0");
  });

  it("rejects types that are neither a definition nor a machine", () => {
    type SpawnOnly = { spawn: () => { state: "idle"; value: number } };
    type Unrelated = { label: string };

    expectTypeOf<MountOf<SpawnOnly>>().toEqualTypeOf<never>();
    expectTypeOf<WhenOf<SpawnOnly>>().toEqualTypeOf<never>();
    expectTypeOf<WhenAnyOf<SpawnOnly>>().toEqualTypeOf<never>();
    expectTypeOf<SnapshotOf<SpawnOnly>>().toEqualTypeOf<never>();
    expectTypeOf<RenderOf<SpawnOnly>>().toEqualTypeOf<never>();

    expectTypeOf<MountOf<Unrelated>>().toEqualTypeOf<never>();
    expectTypeOf<WhenOf<Unrelated>>().toEqualTypeOf<never>();
    expectTypeOf<WhenAnyOf<Unrelated>>().toEqualTypeOf<never>();
    expectTypeOf<SnapshotOf<Unrelated>>().toEqualTypeOf<never>();
    expectTypeOf<RenderOf<Unrelated>>().toEqualTypeOf<never>();

    expectTypeOf<MountOf<number>>().toEqualTypeOf<never>();
    expectTypeOf<SnapshotOf<string>>().toEqualTypeOf<never>();
    expectTypeOf<RenderOf<null>>().toEqualTypeOf<never>();
    expectTypeOf<WhenOf<undefined>>().toEqualTypeOf<never>();
    expectTypeOf<WhenAnyOf<unknown>>().toEqualTypeOf<never>();
    expectTypeOf<SnapshotOf<never>>().toEqualTypeOf<never>();
  });
});
