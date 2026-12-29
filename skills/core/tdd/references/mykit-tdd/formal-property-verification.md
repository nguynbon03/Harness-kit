# Formal Property Verification & Mutation Probing (`100x-engineer-skill` Cherry-Pick)

> Cherry-picked from `DeadInternetStudios/100x-engineer-skill` (MIT License) via `/mykit:learn --repo`.
> Use this for high-stakes state machines (payments, billing, order lifecycles, auth sessions, quota ledgers, locks) where example-based unit tests miss corner cases.

## 1. The 6 Formal Properties (Must Be Falsifiable)
| Property | What You Define | Example (Order/Payment) |
| :--- | :--- | :--- |
| **State** | Plain JSON data shape (`init()`) | `{ total, status, paid, refunded }` |
| **Transitions** | Pure `actions[]` calling real project functions | `pay`, `ship`, `deliver`, `cancel`, `refund` |
| **Preconditions** | `action.pre(state, param)` + `refuses: 'throw'` | `pay` allowed only when `open` & integer `1..remaining` |
| **Postconditions** | `action.post(before, after, param)` (1 clause per changed field) | `after.paid === before.paid + param` |
| **Invariants** | `invariants[]` checked on every reachable state | `paid >= 0 && paid <= total`; `shipped => paid === total` |
| **Liveness** | `liveness[]` under strong fairness | Every started order eventually settles |

## 2. Explicit-State Model Checker (`property-checker.mjs`)
- Location: `$HOME/.mykit/skills/tdd-red-green/scripts/vendor/property-checker.mjs` (zero dependencies).
- Automatically catches:
  - **`values:<step>`**: Missing boundary inputs (`0`, negative, fractional values like `1.5`, out-of-bounds).
  - **`pinned:<step>`**: Postconditions too weak to constrain a mutated field.
  - **`guard:<step>`**: Silent no-ops or missing validation guards where code accepts what spec forbids.
  - **`deadlock` & `coverage`**: Unreachable actions or stuck non-terminal states.
- Run baseline smoke check:
  ```bash
  node "$HOME/.mykit/skills/tdd-red-green/scripts/vendor/property-checker.mjs"
  ```

## 3. Single-Edit Mutation Probe (`mutation-probe.mjs`)
A green test suite proves nothing until it fails on broken code. Run `mutation-probe.mjs` on critical logic to verify that single-line operator/guard defects are caught (`100%` kill rate):
```bash
node "$HOME/.mykit/skills/tdd-red-green/scripts/mutation-probe.mjs" \
  --file "$HOME/.mykit/skills/tdd-red-green/scripts/vendor/property-checker.mjs" \
  --lines 54-76 \
  --cmd "node {file}"
```
