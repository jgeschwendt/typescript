# verax

Minimal, zero-dependency, GraphQL-shaped runtime types (superstruct's successor). Each schema is a
Standard Schema V1; `sdl()` emits SDL. The one package with a build step (tsc on prepack).

## Invariants

- **Modern only.** TypeScript 7+, ESM-only (exports "import" only, no CJS), Node >=24; never add a
  CJS build, node10 types fallback or downlevel target.
- **Never throws.** `validate` (and `~standard.validate`, `is`, and the checks inside `assert` and
  `parse`) turns any exception from a user callback or hostile value into an issue at its path.
  Union members that throw count as failed members, except on stack exhaustion (a RangeError whose
  message names the call stack), which fails the whole check.
- **Tested from outside.** The public API is the contract, so `__tests__/` tests that, never
  in-source; only `bounds.test.ts` and `regressions.test.ts` reach past it, into `src/core.ts`.

## Hazards

- **Def identity.** `refine` and `coerce` must reuse the inner schema's def object; `sdl()` detects
  name collisions and dedupes union members by def identity, so a fresh def breaks sdl naming.
- **Hot path.** Per-run code never calls `Object.entries`/`Object.keys` or iterator helpers, and
  `is` runs check-only paths that allocate nothing (outside `refine`) while `parse`/`validate`
  allocate only the output snapshot. Shapes resolve once into plans; built-in leaves walk lists in
  their own loops. Measured by `bench/run.ts` 2026-11-23: iterator helpers 2.8–28× slower, own loops
  30–81% faster; perf changes keep a before/after run.
- **Type tests.** The `true satisfies Equal<…>` assertions fail only under tsc; bun test strips
  types, so ci.yaml and dandori run `bunx tsc --noEmit` in `packages/verax` (the lockfile compiler).
