import { combine, defineMachine, type Snapshot, type SnapshotWithActions, type User } from "nase";
import { createRenderUser, h, Mount, type VNode } from "@nase/jsx";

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
  transitions: {
    idle: {
      fetch: (_curr, url: string) => ({
        state: "pending",
        value: { url },
      }),
    },
    pending: {
      succeed: (_curr, data: unknown) => ({
        state: "success",
        value: { data },
      }),
      fail: (_curr, error: unknown) => ({
        state: "failed",
        value: { error },
      }),
    },
    success: {
      reset: () => ({
        state: "idle",
      }),
    },
    failed: {
      reset: () => ({
        state: "idle",
      }),
    },
  },
});

const themeDefinition = defineMachine<ThemeValues>()({
  initial: { state: "light" },
  transitions: {
    light: {
      toggle: () => ({
        state: "dark",
      }),
    },
    dark: {
      toggle: () => ({
        state: "light",
      }),
    },
  },
});

const langDefinition = defineMachine<LangValues>()({
  initial: { state: "js" },
  transitions: {
    js: {
      setLang: (_curr, lang: "js" | "ts") => ({
        state: lang,
      }),
      toggle: () => ({
        state: "ts",
      }),
    },
    ts: {
      setLang: (_curr, lang: "js" | "ts") => ({
        state: lang,
      }),
      toggle: () => ({
        state: "js",
      }),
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
      js: "const counter = defineMachine({ initial, transitions });\nconst machine = counter.spawn();",
      ts: "const counter = defineMachine<State, number>()({ initial, transitions });\nconst machine = counter.spawn();",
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
  transitions: {
    ready: {},
  },
});

const fetchMachine = fetchDefinition.spawn();
export const themeMachine = themeDefinition.spawn();
export const langMachine = langDefinition.spawn();
export const articleMachine = articleDefinition.spawn();
export const statusMachine = combine(fetchMachine, langMachine);

export const userForFetch: User<Snapshot<FetchValues>, typeof fetchMachine.actions> = (
  _initial,
  signal,
) => {
  let controller: AbortController | null = null;
  signal.addEventListener(
    "abort",
    () => {
      controller?.abort();
    },
    { once: true },
  );
  return (snapshot) => {
    if (snapshot.state !== "pending") {
      return;
    }
    const actions = snapshot.actions;
    controller?.abort();
    controller = new AbortController();
    const current = controller;
    fetch(snapshot.value.url, { signal: current.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.json();
      })
      .then((data) => {
        if (!current.signal.aborted) {
          actions.succeed(data);
        }
      })
      .catch((error: unknown) => {
        if (!current.signal.aborted) {
          actions.fail(error);
        }
      });
  };
};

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
      <Mount
        machine={langMachine}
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
      <p data-status>{`fetch=${props.state[0]} lang=${props.state[1]}`}</p>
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
          <Mount
            machine={themeMachine}
            render={({ state }) => <span data-theme-label>{state}</span>}
          />
          <button
            type="button"
            data-action="lang"
            onClick={() => langMachine.actions[langMachine.getSnapshot().state].toggle()}
          >
            Toggle language
          </button>
          <Mount
            machine={langMachine}
            render={({ state }) => <span data-lang-label>{state}</span>}
          />
        </div>
      </header>
      <main class="layout">
        <section class="article">
          {props.value.snippets.map((snippet) => (
            <CodeBlock title={snippet.title} js={snippet.js} ts={snippet.ts} />
          ))}
        </section>
        <aside class="sidebar">
          <Mount machine={fetchMachine} render={(snapshot) => <FetchPanel {...snapshot} />} />
          <Mount
            machine={fetchMachine}
            render={({ state, actions }) => (
              <section class="panel" data-panel="quick-fetch">
                <h2>state-scoped actions</h2>
                <p data-quick-state>{state}</p>
                {state === "idle" ? (
                  <button type="button" onClick={() => actions.fetch("/demo-data.json")}>
                    Quick fetch
                  </button>
                ) : null}
                {state === "pending" ? <p>Loading...</p> : null}
                {state === "success" || state === "failed" ? (
                  <button type="button" onClick={() => actions.reset()}>
                    Reset
                  </button>
                ) : null}
              </section>
            )}
          />
          <Mount machine={statusMachine} render={(snapshot) => <StatusPanel {...snapshot} />} />
        </aside>
      </main>
    </div>
  );
}

export function mountDemo(container: HTMLElement) {
  themeMachine.attach(userForDom);
  fetchMachine.attach(userForFetch);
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
