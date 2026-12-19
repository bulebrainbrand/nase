import { h, type VNode } from "@nase/jsx";
import { Code } from "@nase/jsx-adapter-shiki";
import { Link } from "../../router";
import { ThemeMount } from "../../machines/theme";

const machineSnippet = [
  "const counter = defineMachine<CounterValues>()({",
  '  initial: { state: "counting", value: { count: 0 } },',
  "  states: {",
  "    counting: {",
  "      transitions: {",
  "        increment: (curr) => ({",
  '          state: "counting",',
  "          value: { count: curr.value.count + 1 },",
  "        }),",
  "      },",
  "    },",
  "  },",
  "});",
  "",
  "const machine = counter.spawn();",
].join("\n");

const userSnippet = [
  "machine.attach((initial, signal) => (snapshot) => {",
  "  render(snapshot);",
  "});",
].join("\n");

function Snippet(props: { title: string; code: string }): VNode {
  return (
    <div class="code-block">
      <div class="code-title">{props.title}</div>
      <ThemeMount
        render={({ state }) => (
          <Code
            code={props.code}
            lang="ts"
            theme={state === "dark" ? "github-dark" : "github-light"}
          />
        )}
      />
    </div>
  );
}

const sites = [
  {
    href: "/article",
    name: "Article",
    description:
      "Fetching, language switching, and combine(). Its machines are spawned when the site mounts and dropped when you leave.",
  },
  {
    href: "/playground",
    name: "Playground",
    description:
      "A counter and a form wizard. State-scoped actions make invalid steps unrepresentable.",
  },
  {
    href: "/router",
    name: "Router",
    description: "Params, query strings, hash, replace navigation, and the notFound state.",
  },
];

export function homeSite(): () => VNode {
  return () => (
    <section class="site" data-site="home">
      <div class="site-body">
        <p class="eyebrow">Machine-driven UI framework</p>
        <h1>State lives in machines. Everything else is a user.</h1>
        <p class="lede">
          nase splits an app into small state machines and the users that adapt them to rendering,
          fetching, history, and raw DOM work. This demo is one SPA shell hosting several sites,
          each with its own machines and lifetime.
        </p>
        <section class="panel-grid" aria-label="Architecture">
          <article class="panel">
            <h2>Machine</h2>
            <p>
              A definition plus spawn(). Transitions are pure functions of the current snapshot and
              action arguments, and actions are scoped by the current state.
            </p>
          </article>
          <article class="panel">
            <h2>User</h2>
            <p>
              An adapter attached to a machine with an AbortSignal. Rendering, fetch effects, the
              theme DOM sync, and history sync are all users.
            </p>
          </article>
          <article class="panel">
            <h2>Lifetime</h2>
            <p>
              The theme machine belongs to the shell and survives navigation. Site machines are
              spawned on mount and discarded on leave, so returning to a site starts fresh.
            </p>
          </article>
        </section>
        <Snippet title="defineMachine + spawn" code={machineSnippet} />
        <Snippet title="attach a user" code={userSnippet} />
        <section aria-label="Sites">
          <h2>Sites in this demo</h2>
          <div class="panel-grid">
            {sites.map((site) => (
              <article class="panel">
                <h3>
                  <Link href={site.href}>{site.name}</Link>
                </h3>
                <p>{site.description}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
