# TypeScript Deep Module Entry-Point Boundaries

> Attribution: Adapted from `mattpocock/skills` (`setup-ts-deep-modules`, MIT).

## 1. Package Shape

Every package under `src/packages/<name>/` (or `packages/<name>/`) exposes a small **public surface** via its root files (`index.ts`, `client.ts`, `server.ts`) and hides internals in subfolders (`lib/`, `tests/`):

```text
src/packages/<name>/
  index.ts        # Public entry point
  client.ts       # Optional secondary entry point (avoid giant barrels)
  lib/            # Private implementation (never imported from outside)
  tests/          # Tests import entry points only, never lib/ internals
```

## 2. Four Mechanical Rules (`dependency-cruiser` / `R6d`)

1. **Entry-point boundary from app**: code outside `packages/` may import root entry points only, never `packages/<pkg>/<subfolder>/`.
2. **Entry-point boundary across packages**: files inside `pkgA` may import each other freely, but may reach `pkgB` only through `pkgB`'s root entry points.
3. **Tests through entry points**: files under `<pkg>/tests/` may import package root entry points and test fixtures, never `<pkg>/lib/`.
4. **No cycles**: zero circular dependencies across modules.

In MyKit, `deep-module-hints.cjs` flags external deep imports into `packages/<pkg>/(lib|internal|internals)/` with `R6d_DEEP_MODULE_INTERNAL_IMPORT`.
