import { h, type VNode } from "@nase/jsx";
import { Link, RouterMount, type SiteName } from "../router";
import { ThemeMount, toggleTheme } from "../machines/theme";

const navItems: Array<{ site: SiteName; href: string; label: string }> = [
  { site: "home", href: "/", label: "Home" },
  { site: "article", href: "/article", label: "Article" },
  { site: "playground", href: "/playground", label: "Playground" },
  { site: "routerIndex", href: "/router", label: "Router" },
];

function isActive(current: SiteName, item: SiteName): boolean {
  if (item === "routerIndex") {
    return current === "routerIndex" || current === "routerDetail";
  }
  return current === item;
}

export function Header(): VNode {
  return (
    <header class="shell-header">
      <Link href="/" class="brand">
        nase
      </Link>
      <RouterMount>
        {({ state }) => (
          <nav class="shell-nav" aria-label="Sites">
            {navItems.map((item) => (
              <Link
                href={item.href}
                class={isActive(state, item.site) ? "nav-link is-active" : "nav-link"}
                aria-current={isActive(state, item.site) ? "page" : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </RouterMount>
      <div class="shell-controls">
        <ThemeMount>{({ state }) => <span data-theme-label>{state}</span>}</ThemeMount>
        <button type="button" data-action="theme" onClick={toggleTheme}>
          Toggle theme
        </button>
      </div>
    </header>
  );
}
