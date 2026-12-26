import {
  combine,
  createMachine,
  defineMachine,
  when,
  type Snapshot,
  type SnapshotWithActions,
  type User,
} from "nase";
import { createMount, createRenderUser, createWhen, createWhenAny, h, type VNode } from "@nase/jsx";

type FetchValues = {
  idle: void;
  pending: { url: string };
  success: { data: unknown };
  failed: { error: unknown };
};

type ThemeValues = { light: void; dark: void };
type LangValues = { js: void; ts: void };
type ArticleValues = { ready: ArticleValue };
type ArticleState = keyof ArticleValues;

type ArticleValue = {
  title: string;
  paragraphs: string[];
  snippets: Array<{ title: string; js: string; ts: string }>;
};

const fetchDefinition = defineMachine<FetchValues>()({
  initial: {
    state: "idle",
  },
  states: {
    idle: {
      transitions: {
        fetch: (_curr, url: string) => ({
          state: "pending",
          value: { url },
        }),
      },
    },
    pending: {
      transitions: {
        succeed: (_curr, data: unknown) => ({
          state: "success",
          value: { data },
        }),
        fail: (_curr, error: unknown) => ({
          state: "failed",
          value: { error },
        }),
      },
    },
    success: {
      transitions: {
        reset: () => ({
          state: "idle",
        }),
      },
    },
    failed: {
      transitions: {
        reset: () => ({
          state: "idle",
        }),
      },
    },
  },
});

export const themeMachine = createMachine<ThemeValues>()({
  initial: { state: "light" },
  states: {
    light: {
      transitions: {
        toggle: () => ({
          state: "dark",
        }),
      },
    },
    dark: {
      transitions: {
        toggle: () => ({
          state: "light",
        }),
      },
    },
  },
});

const langDefinition = defineMachine<LangValues>()({
  initial: { state: "js" },
  states: {
    js: {
      transitions: {
        setLang: (_curr, lang: "js" | "ts") => ({
          state: lang,
        }),
        toggle: () => ({
          state: "ts",
        }),
      },
    },
    ts: {
      transitions: {
        setLang: (_curr, lang: "js" | "ts") => ({
          state: lang,
        }),
        toggle: () => ({
          state: "js",
        }),
      },
    },
  },
});

const articleValue: ArticleValue = {
  title: "Machine-Driven UI",
  paragraphs: [
    "State transitions live in small machines, while users adapt those machines to rendering, fetching, and raw DOM work.",
    "Every code block below is an independent Mount. Toggling the language updates only the mounted code blocks, not the article machine.",
  ],
  snippets: [
    {
      title: "defineMachine",
      js: "const counter = defineMachine({ initial, states });\nconst machine = counter.spawn();",
      ts: "const counter = defineMachine<CounterValues>()({ initial, states });\nconst machine = counter.spawn();",
    },
    {
      title: "actions",
      js: "const state = machine.getSnapshot().state;\nmachine.actions[state].increment();\nmachine.actions[state].increment();",
      ts: "const state = machine.getSnapshot().state;\nmachine.actions[state].increment();\nmachine.actions[state].increment();",
    },
    {
      title: "Mount",
      js: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
      ts: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
    },
  ],
};

const articleDefinition = defineMachine<ArticleValues>()({
  initial: { state: "ready", value: articleValue },
  states: {
    ready: {
      transitions: {},
    },
  },
});

const fetchMachine = fetchDefinition.spawn();
export const langMachine = langDefinition.spawn();
export const articleMachine = articleDefinition.spawn();
export const statusMachine = combine({ fetch: fetchMachine, lang: langMachine });
const ThemeMount = createMount(themeMachine);
const LangMount = createMount(langMachine);
const FetchMount = createMount(fetchMachine);
const FetchWhen = createWhen(fetchMachine);
const FetchWhenAny = createWhenAny(fetchMachine);
const StatusMount = createMount(statusMachine);

export const userForDom: User<Snapshot<ThemeValues>, typeof themeMachine.actions> = (
  _initial,
  signal,
) => {
  const clear = () => {
    delete document.documentElement.dataset.theme;
  };
  signal.addEventListener("abort", clear, { once: true });
  return (snapshot) => {
    document.documentElement.dataset.theme = snapshot.state;
  };
};

function CodeBlock(props: { title: string; js: string; ts: string }): VNode {
  return (
    <div class="code-block">
      <div class="code-title">{props.title}</div>
      <LangMount
        render={({ state }) => (
          <pre data-lang={state}>
            <code>{state === "js" ? props.js : props.ts}</code>
          </pre>
        )}
      />
    </div>
  );
}

function FetchPanel(
  props: SnapshotWithActions<Snapshot<FetchValues>, typeof fetchMachine.actions>,
): VNode {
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

function StatusPanel(
  props: SnapshotWithActions<
    ReturnType<typeof statusMachine.getSnapshot>,
    typeof statusMachine.actions
  >,
): VNode {
  const fetchSnapshot = fetchMachine.getSnapshot();
  const url = fetchSnapshot.state === "pending" ? fetchSnapshot.value.url : "none";
  return (
    <section class="panel" data-panel="status">
      <h2>combine</h2>
      <p data-status>{`fetch=${props.fetch.state} lang=${props.lang.state}`}</p>
      <p data-status-url>{`url=${url}`}</p>
    </section>
  );
}

function App(props: { state: ArticleState; value: ArticleValue }): VNode {
  return (
    <div class="app" data-article-state={props.state}>
      <header class="hero">
        <div>
          <p class="eyebrow">Machine-driven UI framework</p>
          <h1>{props.value.title}</h1>
          {props.value.paragraphs.map((paragraph) => (
            <p>{paragraph}</p>
          ))}
        </div>
        <div class="controls">
          <button
            type="button"
            data-action="theme"
            onClick={() => themeMachine.actions[themeMachine.getSnapshot().state].toggle()}
          >
            Toggle theme
          </button>
          <ThemeMount render={({ state }) => <span data-theme-label>{state}</span>} />
          <button
            type="button"
            data-action="lang"
            onClick={() => langMachine.actions[langMachine.getSnapshot().state].toggle()}
          >
            Toggle language
          </button>
          <LangMount render={({ state }) => <span data-lang-label>{state}</span>} />
        </div>
      </header>
      <main class="layout">
        <section class="article">
          {props.value.snippets.map((snippet) => (
            <CodeBlock title={snippet.title} js={snippet.js} ts={snippet.ts} />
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
      </main>
    </div>
  );
}

export function mountDemo(container: HTMLElement) {
  themeMachine.attach(userForDom);
  fetchMachine.attach(
    when("pending", (value, actions, signal) => {
      fetch(value.url, { signal: signal })
        .then((response) => {
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          return response.json();
        })
        .then((data) => {
          if (!signal.aborted) {
            actions.succeed(data);
          }
        })
        .catch((error: unknown) => {
          if (!signal.aborted) {
            actions.fail(error);
          }
        });
    }),
  );
  const articleUser = createRenderUser<Snapshot<ArticleValues>, typeof articleMachine.actions>(
    container,
    App,
  );
  articleMachine.attach(articleUser);
}

const root = document.querySelector<HTMLElement>("#app");
if (root) {
  mountDemo(root);
}
