# Kent Beck Simple Design & Polyglot Refactoring Recipes

Synthesized from **Kent Beck's 4 Rules of Simple Design**, **Martin Fowler's Refactoring Catalog**, and empirical refactoring patterns from the **8 flagship Clean Architecture repositories** (`Sairyss/domain-driven-hexagon`, `ardalis/CleanArchitecture`, `jasontaylordev/CleanArchitecture`, `kgrzybek/modular-monolith-with-ddd`, `alibaba/COLA`, `bxcodec/go-clean-arch`, `evrone/go-clean-template`, `nalexn/clean-architecture-swiftui`).

---

## 1. Kent Beck's 4 Rules Mapped to Architectural Decisions

| Priority | Kent Beck Rule | Code-Level Application | Architecture-Level Application (3-Gear Law) |
|---:|---|---|---|
| **1** | **Passes the Tests** | Deterministic unit tests with zero flaky timers or live network calls | Inject `Fake<Port>Adapter` at Composition Root; verify domain invariants in `<5ms` memory tests |
| **2** | **Reveals Intent** | Domain vocabulary in class/method names (`DiscountPercent`, `hasPremiumAccess()`) | Folder structure screams business domain (`modules/orders/`, `modules/billing/`), not framework (`controllers/`, `helpers/`) |
| **3** | **No Duplication (DRY)** | Consolidate identical business rules (not accidental structural similarity) | Keep external-authority policies in one place (server or Fake Adapter), never duplicated in Client Domain |
| **4** | **Fewest Elements** | Delete pass-through Middle Man classes and speculative generics | Use **Gear 1** (`Route -> DB`) for simple CRUD; promote to **Gear 2/3** only when ports or invariants earn their keep |

---

## 2. Smell-to-Pattern Refactoring Recipes (Before -> After across TypeScript, Go, Python, PHP, C#)

### Recipe 1: Primitive Obsession + Scattered Guard Clauses -> Self-Validating Value Object (`Sairyss` & `Ardalis`)

**Smell**: Raw `number` / `string` parameters validated repeatedly across controllers, services, and helpers.
**Fix**: Push validation into an immutable Value Object constructor or factory method so an invalid instance cannot exist in memory.

#### TypeScript
```typescript
export class MoneyCents {
  private constructor(
    public readonly amountCents: number,
    public readonly currency: 'USD' | 'VND' | 'EUR'
  ) {}

  static of(amountCents: number, currency: 'USD' | 'VND' | 'EUR'): MoneyCents {
    if (!Number.isInteger(amountCents) || amountCents < 0) {
      throw new RangeError(`MoneyCents must be a non-negative integer, got ${amountCents}`);
    }
    return new MoneyCents(amountCents, currency);
  }

  add(other: MoneyCents): MoneyCents {
    if (this.currency !== other.currency) {
      throw new Error(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
    return new MoneyCents(this.amountCents + other.amountCents, this.currency);
  }
}
```

#### Go
```go
package domain

import "errors"

type DiscountPercent struct {
    value int
}

func NewDiscountPercent(v int) (DiscountPercent, error) {
    if v < 0 || v > 100 {
        return DiscountPercent{}, errors.New("discount percent must be between 0 and 100")
    }
    return DiscountPercent{value: v}, nil
}

func (d DiscountPercent) Value() int { return d.value }
```

---

### Recipe 2: Feature Envy + Anemic Domain Model -> Rich Aggregate Method + Domain Event (`kgrzybek` & `Sairyss`)

**Smell**: `OrderService` reaches into `order.status`, `order.items`, `order.paidAt`, mutates fields directly, and fires side effects inline.
**Fix**: Move state transition and invariant check inside `Order` entity (`Move Method`), and record a Domain Event.

#### Python
```python
from dataclasses import dataclass, field
from datetime import datetime, timezone

class OrderCannotBeShippedError(Exception):
    pass

@dataclass
class Order:
    id: str
    status: str
    items_count: int
    shipped_at: datetime | None = None
    domain_events: list[object] = field(default_factory=list)

    def mark_shipped(self, now: datetime | None = None) -> None:
        if self.status != "PAID" or self.items_count <= 0:
            raise OrderCannotBeShippedError(f"Order {self.id} in status {self.status} cannot ship")
        self.status = "SHIPPED"
        self.shipped_at = now or datetime.now(timezone.utc)
        self.domain_events.append({"type": "OrderShipped", "order_id": self.id})
```

---

### Recipe 3: Open-Ended `switch/if-else` Sprawl -> `COLA BizScenario` Strategy Registry (`alibaba/COLA`)

**Smell**: A 300-line `switch (channel + '_' + tier)` that gets modified every time a new payment provider, scraper target, or tenant rule is added (`Divergent Change` + `Shotgun Surgery`).
**When to Keep `switch`**: If the set of cases is **closed and small** (`circle | rectangle | triangle`), keep the exhaustive `switch` (Rule 4: Fewest Elements).
**When to Refactor**: When new variants arrive from external integrations or business scenarios, extract a Strategy Port + Registry.

#### PHP 8.3
```php
<?php
declare(strict_types=1);

namespace App\Modules\Checkout\Domain;

interface FeePolicyPort {
    public function supports(string $channel, string $tier): bool;
    public function calculateFeeCents(int $subtotalCents): int;
}

final readonly class FeeCalculator {
    /** @param iterable<FeePolicyPort> $policies */
    public function __construct(private iterable $policies) {}

    public function calculate(string $channel, string $tier, int $subtotalCents): int {
        foreach ($this->policies as $policy) {
            if ($policy->supports($channel, $tier)) {
                return $policy->calculateFeeCents($subtotalCents);
            }
        }
        throw new \InvalidArgumentException("Unsupported scenario: {$channel}.{$tier}");
    }
}
```

---

### Recipe 4: Tangled Cross-Cutting Concerns in Long Method -> MediatR Pipeline Decorator (`jasontaylordev`)

**Smell**: Every UseCase method starts with 25 lines of auth check, input validation, structured logging, metrics timer, and retry wrapper before the 5 lines of real domain logic.
**Fix**: Extract cross-cutting concerns into composable Pipeline Decorators / Middlewares wrapping `CommandHandler<TCommand, TResult>`.

#### C# / TypeScript Functional Decorator
```typescript
export type CommandHandler<C, R> = (cmd: C) => Promise<R>;

export function withTimingAndValidation<C, R>(
  validate: (cmd: C) => void,
  handler: CommandHandler<C, R>
): CommandHandler<C, R> {
  return async (cmd: C): Promise<R> => {
    validate(cmd);
    const start = performance.now();
    try {
      return await handler(cmd);
    } finally {
      const elapsedMs = Math.round(performance.now() - start);
      if (elapsedMs > 500) console.warn(`Slow command (${elapsedMs}ms)`);
    }
  };
}
```

---

### Recipe 5: Speculative Pass-Through Layering (`Middle Man`) -> Collapse to Gear 1 Fast-Query

**Smell**: `GetUsersController -> GetUsersUseCase -> UserService -> UserRepository -> UserDao` where every layer just forwards `(page, limit)` untouched.
**Fix**: Apply **Inline Class / Remove Middle Man**. For pure read queries with zero domain invariants, route `QueryController -> ReadModelQuery` directly.

---

## 3. Safe Small-Step Refactoring Checklist (Strangler Fig & Mikado Method)

When refactoring a legacy 1,500-LOC God Service into Clean Architecture without breaking production:

1. **Lock Characterization Tests First**: Write 1 fast test capturing current inputs and outputs before moving a single line.
2. **Extract Pure Calculations First (`Extract Method`)**: Pull pure math/validation/parsing functions out of the async I/O method.
3. **Introduce Self-Validating Value Objects (`Replace Primitive with Object`)**: Replace raw strings/numbers at the boundary.
4. **Extract Consumer-Owned Port (`Extract Interface`)**: Wrap the external DB/HTTP/CDP call behind a minimal interface owned by the caller.
5. **Push Wiring to Composition Root (`Move Creation to Factory`)**: Pass the port implementation via constructor parameter, keeping a default parameter temporarily if backward compatibility is required, then remove the default once callers are migrated.
6. **Run Test & Commit on Every Green Step**: Never mix behavior changes with structural refactoring in the same step.
