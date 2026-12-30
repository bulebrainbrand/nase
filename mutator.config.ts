// mutator.config.ts (Node strips the types; no build step)
import { defineConfig } from "@mizchi/mutator";

export default defineConfig({
  include: ["packages/*/src/**/*.ts", "packages/jsx-adapter/*/src/**/*.ts"],
  exclude: [],
  scope: "node",
  concurrency: 4,
  runner: "auto",
  arid: true,
  experimentalCallgraph: false,
  fullDryRun: true,
  reporters: ["text", "html", "agent"],
  reportDir: ".mutator/report",
  thresholds: { high: 80, low: 60, break: 80 },
  failOnSurvived: false,
  typecheck: false,
  minimalRelational: true,
  skipHangs: true,
  skipSubsumed: true,
  timeBudget: 900,
  critical: ["packages/nase/src/**"],
  killMatrix: false,
});
