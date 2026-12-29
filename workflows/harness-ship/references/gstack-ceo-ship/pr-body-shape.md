# PR Body Shape & Merge-Danger Contract

> Attribution: Adapted from `mattpocock/skills` (`pr`, MIT), Dex Horthy (`show-me`), and Granola's `p44v9n` PR design-evidence workflow (`sneakpeek.design`).

Skip preambles and use the project's domain language from `GLOSSARY.md` (when present).

## Canonical PR Template

```markdown
## Summary

<smallest view that makes the change clear: Mermaid sequence/flow, call tree, shallow file tree, or focused diff>
- **Prototype:** <optional clickable Quick Site / prototype preview URL or local HTML path when UI changed>

## Evidence

- **Before:** <screenshot path/description, failing test output, or baseline behavior>
- **After:** <screenshot path/description, passing test/gate command + exit 0 result>

| Before | After |
|---|---|
| <optional concise baseline behavior or screenshot> | <concise fixed/verified behavior or screenshot> |

<details><summary>AI Run & Gate Receipts</summary>

<move verbose hook/CI logs, test traces, and benchmark tables inside details so humans scan Summary + Before/After cleanly first>

</details>

## Merge Danger

**Door:** <one-way or two-way>

<optional: rollback steps if two-way, or migration/irreversibility caveat if one-way>

**Blast Radius:** <one-word scope: localized | module | service | database | fleet>

<optional: callers or downstream harnesses affected>
```

## Validation Gate

Run `node "$HOME/.mykit/skills/gstack-ceo-ship/scripts/ship-check.mjs" --pr-body <pr.md>` before publishing:
- Requires `## Summary` and `## Evidence` with either `**Before:**`/`**After:**` OR a `| Before | After |` comparison table.
- Supports optional `**Prototype:**` links and collapsible `<details>` blocks for verbose AI/CI output.
- Requires `**Door:** one-way` or `**Door:** two-way` and `**Blast Radius:** <word>`.
