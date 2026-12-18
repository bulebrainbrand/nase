import { defineMachine, type Snapshot, type User } from "nase";
import { createMount } from "@nase/jsx";

export type ThemeValues = { light: void; dark: void };

const themeDefinition = defineMachine<ThemeValues>()({
  initial: { state: "light" },
  transitions: {
    light: {
      toggle: () => ({ state: "dark" }),
    },
    dark: {
      toggle: () => ({ state: "light" }),
    },
  },
});

export const themeMachine = themeDefinition.spawn();
export const ThemeMount = createMount(themeMachine);

export const themeDomUser: User<Snapshot<ThemeValues>, typeof themeMachine.actions> = (
  _initial,
  signal,
) => {
  signal.addEventListener(
    "abort",
    () => {
      delete document.documentElement.dataset.theme;
    },
    { once: true },
  );
  return (snapshot) => {
    document.documentElement.dataset.theme = snapshot.state;
  };
};

export function toggleTheme(): void {
  themeMachine.actions[themeMachine.getSnapshot().state].toggle();
}
