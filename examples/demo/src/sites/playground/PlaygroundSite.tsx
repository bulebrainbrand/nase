import { defineMachine, type Snapshot, type SnapshotWithActions } from "nase";
import { createMount, h, type VNode } from "@nase/jsx";
import { siteRoot } from "../site";

type CounterValues = {
  counting: { count: number };
};

const counterDefinition = defineMachine<CounterValues>()({
  initial: { state: "counting", value: { count: 0 } },
  transitions: {
    counting: {
      increment: (curr) => ({
        state: "counting",
        value: { count: curr.value.count + 1 },
      }),
      decrement: (curr) => ({
        state: "counting",
        value: { count: curr.value.count - 1 },
      }),
      reset: () => ({ state: "counting", value: { count: 0 } }),
    },
  },
});

type Plan = "starter" | "pro" | "team";

type WizardValues = {
  name: { name: string };
  plan: { name: string; plan: Plan };
  confirm: { name: string; plan: Plan };
  done: { name: string; plan: Plan };
};

const wizardDefinition = defineMachine<WizardValues>()({
  initial: { state: "name", value: { name: "" } },
  transitions: {
    name: {
      setName: (_curr, name: string) => ({ state: "name", value: { name } }),
      next: (curr) =>
        curr.value.name.trim().length > 0
          ? { state: "plan", value: { name: curr.value.name.trim(), plan: "starter" } }
          : curr,
    },
    plan: {
      choosePlan: (curr, plan: Plan) => ({
        state: "plan",
        value: { name: curr.value.name, plan },
      }),
      back: (curr) => ({ state: "name", value: { name: curr.value.name } }),
      next: (curr) => ({ state: "confirm", value: curr.value }),
    },
    confirm: {
      back: (curr) => ({ state: "plan", value: curr.value }),
      submit: (curr) => ({ state: "done", value: curr.value }),
    },
    done: {
      restart: () => ({ state: "name", value: { name: "" } }),
    },
  },
});

const plans: Array<{ id: Plan; label: string }> = [
  { id: "starter", label: "Starter" },
  { id: "pro", label: "Pro" },
  { id: "team", label: "Team" },
];

export function PlaygroundSite(): VNode {
  return siteRoot("playground", () => {
    const counterMachine = counterDefinition.spawn();
    const wizardMachine = wizardDefinition.spawn();
    const CounterMount = createMount(counterMachine);
    const WizardMount = createMount(wizardMachine);

    function CounterPanel(
      props: SnapshotWithActions<Snapshot<CounterValues>, typeof counterMachine.actions>,
    ): VNode {
      return (
        <section class="panel" data-panel="counter">
          <h2>Counter</h2>
          <p class="counter-value" data-count>
            {props.value.count}
          </p>
          <div class="controls">
            <button type="button" onClick={() => props.actions.decrement()}>
              -1
            </button>
            <button type="button" onClick={() => props.actions.increment()}>
              +1
            </button>
            <button type="button" onClick={() => props.actions.reset()}>
              Reset
            </button>
          </div>
        </section>
      );
    }

    function WizardPanel(
      props: SnapshotWithActions<Snapshot<WizardValues>, typeof wizardMachine.actions>,
    ): VNode {
      return (
        <section class="panel" data-panel="wizard">
          <h2>Form wizard</h2>
          <p data-wizard-state>{`step: ${props.state}`}</p>
          {props.state === "name" ? (
            <div class="wizard-step">
              <label>
                Name
                <input
                  type="text"
                  value={props.value.name}
                  placeholder="Ada"
                  onInput={(event: Event) =>
                    props.actions.setName((event.target as HTMLInputElement).value)
                  }
                />
              </label>
              <div class="controls">
                <button
                  type="button"
                  disabled={props.value.name.trim().length === 0}
                  onClick={() => props.actions.next()}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
          {props.state === "plan" ? (
            <div class="wizard-step">
              <p>{`Hi ${props.value.name}, pick a plan.`}</p>
              <div class="controls">
                {plans.map((plan) => (
                  <button
                    type="button"
                    class={props.value.plan === plan.id ? "is-selected" : undefined}
                    aria-pressed={props.value.plan === plan.id}
                    onClick={() => props.actions.choosePlan(plan.id)}
                  >
                    {plan.label}
                  </button>
                ))}
              </div>
              <div class="controls">
                <button type="button" onClick={() => props.actions.back()}>
                  Back
                </button>
                <button type="button" onClick={() => props.actions.next()}>
                  Next
                </button>
              </div>
            </div>
          ) : null}
          {props.state === "confirm" ? (
            <div class="wizard-step">
              <p data-wizard-summary>{`${props.value.name} / ${props.value.plan}`}</p>
              <div class="controls">
                <button type="button" onClick={() => props.actions.back()}>
                  Back
                </button>
                <button type="button" onClick={() => props.actions.submit()}>
                  Submit
                </button>
              </div>
            </div>
          ) : null}
          {props.state === "done" ? (
            <div class="wizard-step">
              <p
                data-wizard-done
              >{`Done: ${props.value.name} is on the ${props.value.plan} plan.`}</p>
              <div class="controls">
                <button type="button" onClick={() => props.actions.restart()}>
                  Restart
                </button>
              </div>
            </div>
          ) : null}
        </section>
      );
    }

    return (
      <div class="site-body">
        <p class="eyebrow">Site: playground</p>
        <h1>Transitions you can poke</h1>
        <p class="lede">
          Both machines below are spawned when this site mounts. Navigate away and back and they
          reset, because nothing outside the site holds them. The wizard only exposes the actions
          that are valid in the current step.
        </p>
        <div class="panel-grid">
          <CounterMount render={CounterPanel} />
          <WizardMount render={WizardPanel} />
        </div>
      </div>
    );
  });
}
