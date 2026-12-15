import { combine, defineMachine, type Snapshot, type User } from "nase";
import { createRenderUser, h, Mount, type VNode } from "@nase/jsx";

type FetchValues = {
  idle: void;
  pending: { url: string };
  success: { data: unknown };
  failed: { error: unknown };
};

type ThemeValues = { light: null; dark: null };
type LangValues = { js: null; ts: null };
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
    value: undefined,
  },
  transitions: {
    fetch: (_curr, url: string): Snapshot<FetchValues> => ({
      state: "pending",
      value: { url },
    }),
    succeed: (_curr, data: unknown): Snapshot<FetchValues> => ({
      state: "success",
      value: { data },
    }),
    fail: (_curr, error: unknown): Snapshot<FetchValues> => ({
      state: "failed",
      value: { error },
    }),
    reset: (_curr): Snapshot<FetchValues> => ({
      state: "idle",
      value: undefined,
    }),
  },
});

const themeDefinition = defineMachine<ThemeValues>()({
  initial: { state: "light", value: null },
  transitions: {
    toggle: (curr) => ({
      state: curr.state === "light" ? "dark" : "light",
      value: null,
    }),
  },
});

const langDefinition = defineMachine<LangValues>()({
  initial: { state: "js", value: null },
  transitions: {
    setLang: (_curr, lang: keyof LangValues) => ({
      state: lang,
      value: null,
    }),
    toggle: (curr) => ({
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

const articleDefinition = defineMachine<ArticleValues>()({
  initial: { state: "ready", value: articleValue },
  transitions: {},
});

export const fetchMachine = fetchDefinition.spawn();
export const themeMachine = themeDefinition.spawn();
export const langMachine = langDefinition.spawn();
export const articleMachine = articleDefinition.spawn();
export const statusMachine = combine(fetchMachine, langMachine);

export const userForFetch: User<Snapshot<FetchValues>, typeof fetchMachine.actions> = (
  _initial,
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
  return (snapshot) => {
    if (snapshot.state !== "pending") {
      return;
    }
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
  _actions,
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
  props: Snapshot<FetchValues> & { actions: typeof fetchMachine.actions },
): VNode {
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

function StatusPanel(props: ReturnType<typeof statusMachine.getSnapshot>): VNode {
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
          <Mount machine={fetchMachine} render={(snapshot) => <FetchPanel {...snapshot} />} />
          <Mount machine={statusMachine} render={(snapshot) => <StatusPanel {...snapshot} />} />
        </aside>
      </main>
    </div>
  );
}

export function mountDemo(container: HTMLElement): void {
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
