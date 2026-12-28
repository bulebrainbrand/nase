reference: 
  - vite-plus(contains vitest,vite,linter,formater,task runner,packer and builder) node_modules\vite-plus\docs\index.md

## Coding style
Do not write any comment in `.ts` or `.tsx` expect `vite.config.ts` and LemmaScript `//@` annotations. if you are sure explain, Write as variable name, function name or logic structure.
You must pass coverage 100% tests.

## Git
You can create commit, branch or worktree. anytime, anyhow, anywhere, anything. but you must not push to origin.

## Packages
Do not add package for runtime.

JSX and VDOM live only in `packages/jsx`. `packages/nase` must not import or depend on them; JSX stays opt-in.
