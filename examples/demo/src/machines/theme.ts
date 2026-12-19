import { createMachine, type Snapshot, type User } from "nase";
import { createMount } from "@nase/jsx";

export type ThemeValues = { light: void; dark: void };

export const themeMachine = createMachine<ThemeValues>()({
  initial: { state: "light" },
  states: {
    light: {
      transitions: {
        toggle: () => ({ state: "dark" }),
      },
    },
    dark: {
      transitions: {
        toggle: () => ({ state: "light" }),
      },
    },
  },
});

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
