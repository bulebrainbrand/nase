import { h, type VNode } from "@nase/jsx";
import type { RouteValueFor } from "@nase/router";
import { Link, routes } from "../../router";

type RouterSiteValue = RouteValueFor<typeof routes, "routerIndex" | "routerDetail">;

const detailIds = ["alpha", "beta", "gamma"];

export function RouterSite(props: { value: RouterSiteValue }): VNode {
  const { value } = props;
  const id = "id" in value.params ? value.params.id : undefined;
  const queryEntries = [...value.query.entries()];
  return (
    <section class="site" data-site="router">
      <div class="site-body">
        <p class="eyebrow">Site: router</p>
        <h1>The URL is a snapshot</h1>
        <p class="lede">
          The router is a machine whose state is the matched route. Links dispatch navigate actions,
          history sync is a user, and back/forward arrive as sync actions.
        </p>
        <section class="panel" data-panel="route-value">
          <h2>Current route value</h2>
          <dl class="route-value">
            <dt>url</dt>
            <dd data-route-url>{value.url}</dd>
            <dt>path</dt>
            <dd data-route-path>{value.path}</dd>
            <dt>params.id</dt>
            <dd data-route-id>{id ?? "(none)"}</dd>
            <dt>query</dt>
            <dd data-route-query>
              {queryEntries.length > 0
                ? queryEntries.map(([key, entry]) => `${key}=${entry}`).join("&")
                : "(empty)"}
            </dd>
            <dt>hash</dt>
            <dd data-route-hash>{value.hash || "(none)"}</dd>
            <dt>replace</dt>
            <dd data-route-replace>{String(value.replace)}</dd>
          </dl>
        </section>
        <section class="panel">
          <h2>Try it</h2>
          <div class="controls">
            {detailIds.map((detailId) => (
              <Link href={`/router/${detailId}`} class="nav-link">
                {`/router/${detailId}`}
              </Link>
            ))}
            <Link href="/router/alpha?tab=query&sort=asc#details" class="nav-link">
              params + query + hash
            </Link>
            <Link href="/router/beta" replace class="nav-link">
              replace to /router/beta
            </Link>
            <Link href="/nowhere" class="nav-link">
              /nowhere (notFound)
            </Link>
          </div>
          <div class="controls">
            <button type="button" onClick={() => window.history.back()}>
              history.back()
            </button>
            <button type="button" onClick={() => window.history.forward()}>
              history.forward()
            </button>
          </div>
          <p>
            Modifier-clicks, middle-clicks, downloads, and cross-origin links are left to the
            browser. Only plain same-origin clicks become navigate actions.
          </p>
        </section>
      </div>
    </section>
  );
}
