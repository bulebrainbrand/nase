import { defineMachine } from "nase/dev";
import { createDefineRevisionMachineFrom } from "./defineRevisionMachineFrom";

export type {
  RevisionExtra,
  RevisionMachineFactory,
  RevisionSnapshot,
  RevisionStates,
} from "./defineRevisionMachineFrom";
export const defineRevisionMachineFrom = createDefineRevisionMachineFrom(defineMachine);
