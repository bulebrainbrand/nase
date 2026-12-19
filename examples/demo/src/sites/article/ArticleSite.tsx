import { combine, defineMachine, when } from "nase";
import {
  createMount,
  createWhen,
  createWhenAny,
  h,
  type MountOf,
  type SnapshotOf,
  type VNode,
} from "@nase/jsx";

type FetchValues = {
  idle: void;
  pending: { url: string };
  success: { data: unknown };
  failed: { error: unknown };
};

type LangValues = { js: void; ts: void };

const fetchDefinition = defineMachine<FetchValues>()({
  initial: { state: "idle" },
  states: {
    idle: {
      transitions: {
        fetch: (_curr, url: string) => ({ state: "pending", value: { url } }),
      },
    },
    pending: {
      transitions: {
        succeed: (_curr, data: unknown) => ({ state: "success", value: { data } }),
        fail: (_curr, error: unknown) => ({ state: "failed", value: { error } }),
      },
    },
    success: {
      transitions: {
        reset: () => ({ state: "idle" }),
      },
    },
    failed: {
      transitions: {
        reset: () => ({ state: "idle" }),
      },
    },
  },
});

const langDefinition = defineMachine<LangValues>()({
  initial: { state: "js" },
  states: {
    js: {
      transitions: {
        toggle: () => ({ state: "ts" }),
      },
    },
    ts: {
      transitions: {
        toggle: () => ({ state: "js" }),
      },
    },
  },
});

const snippets = [
  {
    title: "defineMachine",
    js: "const counter = defineMachine({ initial, states });\nconst machine = counter.spawn();",
    ts: "const counter = defineMachine<CounterValues>()({ initial, states });\nconst machine = counter.spawn();",
  },
  {
    title: "actions",
    js: "const state = machine.getSnapshot().state;\nmachine.actions[state].increment();",
    ts: "const state = machine.getSnapshot().state;\nmachine.actions[state].increment();",
  },
  {
    title: "Mount",
    js: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
    ts: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
  },
];

function attachFetchUser(
  fetchMachine: ReturnType<typeof fetchDefinition.spawn>,
  signal: AbortSignal,
): void {
  fetchMachine.attach(
    when("pending", (value, actions, fetchSignal) => {
      fetch(value.url, { signal: fetchSignal })
        .then((response) => {
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          return response.json();
        })
        .then((data) => {
          if (!fetchSignal.aborted) {
            actions.succeed(data);
          }
        })
        .catch((error: unknown) => {
          if (!fetchSignal.aborted) {
            actions.fail(error);
          }
        });
    }),
    signal,
  );
}

function CodeBlock(props: {
  LangMount: MountOf<typeof langDefinition>;
  title: string;
  js: string;
  ts: string;
}): VNode {
  return (
    <div class="code-block">
      <div class="code-title">{props.title}</div>
      <props.LangMount
        render={({ state }) => (
          <pre data-lang={state}>
            <code>{state === "js" ? props.js : props.ts}</code>
          </pre>
        )}
      />
    </div>
  );
}

function FetchPanel(props: SnapshotOf<typeof fetchDefinition>): VNode {
  return (
    <section class="panel" data-panel="fetch">
      <h2>fetchMachine</h2>
      <p data-fetch-state={props.state}>{props.state}</p>
      <button
        type="button"
        data-action="fetch"
        disabled={props.state !== "idle"}
        onClick={() => {
          if (props.state === "idle") {
            props.actions.fetch("/demo-data.json");
          }
        }}
      >
        Fetch data
      </button>
      {props.state === "success" ? (
        <pre data-fetch-data>{JSON.stringify(props.value.data, null, 2)}</pre>
      ) : null}
      {props.state === "failed" ? <pre data-fetch-error>{String(props.value.error)}</pre> : null}
    </section>
  );
}

type StatusMachine = ReturnType<
  typeof combine<ReturnType<typeof fetchDefinition.spawn>, ReturnType<typeof langDefinition.spawn>>
>;

function StatusPanel(props: SnapshotOf<StatusMachine>): VNode {
  const fetchValue = props.value[0];
  const url =
    props.state[0] === "pending" && fetchValue && "url" in fetchValue ? fetchValue.url : "none";
  return (
    <section class="panel" data-panel="status">
      <h2>combine</h2>
      <p data-status>{`fetch=${props.state[0]} lang=${props.state[1]}`}</p>
      <p data-status-url>{`url=${url}`}</p>
    </section>
  );
}

export function articleSite(signal: AbortSignal): () => VNode {
  const fetchMachine = fetchDefinition.spawn();
  const langMachine = langDefinition.spawn();
  const statusMachine = combine(fetchMachine, langMachine);
  const LangMount = createMount(langMachine);
  const FetchMount = createMount(fetchMachine);
  const FetchWhen = createWhen(fetchMachine);
  const FetchWhenAny = createWhenAny(fetchMachine);
  const StatusMount = createMount(statusMachine);
  attachFetchUser(fetchMachine, signal);

  return () => (
    <section class="site" data-site="article">
      <div class="site-body">
        <p class="eyebrow">Site: article</p>
        <h1>Machine-Driven UI</h1>
        <p class="lede">
          State transitions live in small machines, while users adapt those machines to rendering,
          fetching, and raw DOM work. Every code block below is an independent Mount. Toggling the
          language updates only the mounted code blocks. Leave this site and come back: the fetch
          and language machines start over, while the shell theme stays.
        </p>
        <div class="controls">
          <button
            type="button"
            data-action="lang"
            onClick={() => langMachine.actions[langMachine.getSnapshot().state].toggle()}
          >
            Toggle language
          </button>
          <LangMount render={({ state }) => <span data-lang-label>{state}</span>} />
        </div>
        <div class="layout">
          <section class="article">
            {snippets.map((snippet) => (
              <CodeBlock
                LangMount={LangMount}
                title={snippet.title}
                js={snippet.js}
                ts={snippet.ts}
              />
            ))}
          </section>
          <aside class="sidebar">
            <FetchMount render={FetchPanel} />
            <section class="panel" data-panel="quick-fetch">
              <h2>state-scoped actions</h2>
              <FetchMount render={({ state }) => <p data-quick-state>{state}</p>} />
              <FetchWhen
                state="idle"
                render={(_value, actions) => (
                  <button type="button" onClick={() => actions.fetch("/demo-data.json")}>
                    Quick fetch
                  </button>
                )}
              />
              <FetchWhen state="pending" render={(value) => <p>{`Loading ${value.url}...`}</p>} />
              <FetchWhenAny
                states={["success", "failed"]}
                render={(snapshot) => (
                  <button type="button" onClick={() => snapshot.actions.reset()}>
                    Reset
                  </button>
                )}
              />
            </section>
            <StatusMount render={StatusPanel} />
          </aside>
        </div>
      </div>
    </section>
  );
}
