// mutator.config.ts (Node strips the types; no build step)
import { defineConfig } from '@mizchi/mutator';

export default defineConfig({
  include: ['packages/*/src/**/*.ts'],
  exclude: [],
  scope: 'node',                          // 'node' | 'scope'
  concurrency: 4,
  runner: 'auto',
  arid: { callees: ['metrics.*'] },
  experimentalCallgraph: false,
  fullDryRun: false,
  reporters: ['text', 'html','agent'],
  reportDir: '.mutator/report',
  thresholds: { high: 80, low: 60, break: 50 },
  failOnSurvived: false,
  typecheck: 'auto',
  timeBudget: 600, 
  critical: ['packages/nase/src/**'], 
  killMatrix: false,
});