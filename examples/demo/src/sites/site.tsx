import { h, mount, unmount, type VNode } from "@nase/jsx";

export function siteRoot(siteName: string, render: (signal: AbortSignal) => VNode): VNode {
  return h("section", {
    key: siteName,
    class: "site",
    "data-site": siteName,
    onMount: (el: HTMLElement, signal: AbortSignal) => {
      const view = render(signal);
      mount(view, el);
      signal.addEventListener(
        "abort",
        () => {
          unmount(view);
        },
        { once: true },
      );
    },
  });
}
