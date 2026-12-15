import { combine, defineMachine, type Snapshot, type User } from "nase";
import { createRenderUser, h, Mount, type VNode } from "@nase/jsx";

type FetchState = "idle" | "pending" | "success" | "failed";

type FetchValue = {
  url: string | null;
  data: unknown;
  error: unknown;
};

type ThemeState = "light" | "dark";

type LangState = "js" | "ts";

type ArticleState = "ready";

type ArticleValue = {
  title: string;
  paragraphs: string[];
  snippets: Array<{ title: string; js: string; ts: string }>;
};

const fetchDefinition = defineMachine<FetchState, FetchValue>()({
  initial: {
    state: "idle",
    value: { url: null, data: null, error: null },
  },
  transitions: {
    fetch: (curr, url: string): Snapshot<FetchState, FetchValue> => ({
      state: "pending",
      value: { ...curr.value, url, error: null },
    }),
    succeed: (curr, data: unknown): Snapshot<FetchState, FetchValue> => ({
      state: "success",
      value: { ...curr.value, data, error: null },
    }),
    fail: (curr, error: unknown): Snapshot<FetchState, FetchValue> => ({
      state: "failed",
      value: { ...curr.value, error },
    }),
    reset: (_curr): Snapshot<FetchState, FetchValue> => ({
      state: "idle",
      value: { url: null, data: null, error: null },
    }),
  },
});

const themeDefinition = defineMachine<ThemeState, null>()({
  initial: { state: "light", value: null },
  transitions: {
    toggle: (curr): Snapshot<ThemeState, null> => ({
      state: curr.state === "light" ? "dark" : "light",
      value: null,
    }),
  },
});

const langDefinition = defineMachine<LangState, null>()({
  initial: { state: "js", value: null },
  transitions: {
    setLang: (_curr, lang: LangState): Snapshot<LangState, null> => ({
      state: lang,
      value: null,
    }),
    toggle: (curr): Snapshot<LangState, null> => ({
      state: curr.state === "js" ? "ts" : "js",
      value: null,
    }),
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
      js: "machine.actions.increment();\nmachine.actions.increment();",
      ts: "machine.actions.increment();\nmachine.actions.increment();",
    },
    {
      title: "Mount",
      js: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
      ts: "return h('div', { onMount: (el, signal) => machine.attach(user, signal) });",
    },
  ],
};

const articleDefinition = defineMachine<ArticleState, ArticleValue>()({
  initial: { state: "ready", value: articleValue },
  transitions: {},
});

export const fetchMachine = fetchDefinition.spawn();
export const themeMachine = themeDefinition.spawn();
export const langMachine = langDefinition.spawn();
export const articleMachine = articleDefinition.spawn();
export const statusMachine = combine(fetchMachine, langMachine);

export const userForFetch: User<FetchState, FetchValue, typeof fetchMachine.actions> = (
  _initialState,
  _initialValue,
  actions,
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
  return (state, value) => {
    if (state !== "pending" || !value.url) {
      return;
    }
    controller?.abort();
    controller = new AbortController();
    const current = controller;
    fetch(value.url, { signal: current.signal })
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

export const userForDom: User<ThemeState, null, typeof themeMachine.actions> = (
  _initialState,
  _initialValue,
  _actions,
  signal,
) => {
  const clear = () => {
    delete document.documentElement.dataset.theme;
  };
  signal.addEventListener("abort", clear, { once: true });
  return (state) => {
    document.documentElement.dataset.theme = state;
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

function FetchPanel(props: {
  state: FetchState;
  value: FetchValue;
  actions: typeof fetchMachine.actions;
}): VNode {
  return (
    <section class="panel" data-panel="fetch">
      <h2>fetchMachine</h2>
      <p data-fetch-state={props.state}>{props.state}</p>
      <button
        type="button"
        data-action="fetch"
        disabled={props.state === "pending"}
        onClick={() => props.actions.fetch("/demo-data.json")}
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

function StatusPanel(props: {
  state: readonly [FetchState, LangState];
  value: readonly [FetchValue, null];
}): VNode {
  return (
    <section class="panel" data-panel="status">
      <h2>combine</h2>
      <p data-status>{`fetch=${props.state[0]} lang=${props.state[1]}`}</p>
      <p data-status-url>{`url=${props.value[0].url ?? "none"}`}</p>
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
          <button type="button" data-action="theme" onClick={() => themeMachine.actions.toggle()}>
            Toggle theme
          </button>
          <Mount
            machine={themeMachine}
            render={({ state }) => <span data-theme-label>{state}</span>}
          />
          <button type="button" data-action="lang" onClick={() => langMachine.actions.toggle()}>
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
          <Mount
            machine={fetchMachine}
            render={({ state, value, actions }) => (
              <FetchPanel state={state} value={value} actions={actions} />
            )}
          />
          <Mount
            machine={statusMachine}
            render={({ state, value }) => <StatusPanel state={state} value={value} />}
          />
        </aside>
      </main>
    </div>
  );
}

export function mountDemo(container: HTMLElement): void {
  themeMachine.attach(userForDom);
  fetchMachine.attach(userForFetch);
  const articleUser = createRenderUser<ArticleState, ArticleValue, typeof articleMachine.actions>(
    container,
    App,
  );
  articleMachine.attach(articleUser);
}

const root = document.querySelector<HTMLElement>("#app");
if (root) {
  mountDemo(root);
}
