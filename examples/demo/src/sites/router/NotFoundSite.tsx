import { h, type VNode } from "@nase/jsx";
import type { NotFoundValue } from "@nase/router";
import { Link } from "../../router";

export function NotFoundSite(props: { value: NotFoundValue }): VNode {
  return (
    <section class="site" data-site="notFound">
      <div class="site-body">
        <p class="eyebrow">notFound</p>
        <h1>No route matches {props.value.path}</h1>
        <p class="lede">
          Unmatched URLs land in the router machine&apos;s notFound state with the parsed URL as its
          value, so this page is just another renderer.
        </p>
        <div class="controls">
          <Link href="/" class="nav-link">
            Back home
          </Link>
          <Link href="/router" class="nav-link">
            Router site
          </Link>
        </div>
      </div>
    </section>
  );
}
