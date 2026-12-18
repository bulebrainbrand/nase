import { h, mount } from "@nase/jsx";
import { attachHistory } from "@nase/router";
import { router } from "./router";
import { themeDomUser, themeMachine } from "./machines/theme";
import { Shell } from "./shell";

export function mountDemo(container: HTMLElement): void {
  themeMachine.attach(themeDomUser);
  attachHistory(router);
  mount(<Shell />, container);
}

const root = document.querySelector<HTMLElement>("#app");
if (root) {
  mountDemo(root);
}
