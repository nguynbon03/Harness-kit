# Polyglot 8-Star Repositories Clean Architecture & Hexagonal DDD Playbook

Synthesized from the **8 highest-starred Clean Architecture, Hexagonal, DDD, Modular Monolith, and Vertical Slice repositories** on GitHub (`topic:clean-architecture`, 21,500+ repos total):

| # | Repository | Stars | Primary Stack | Core Architectural Signature |
|---|---|---:|---|---|
| 1 | [`jasontaylordev/CleanArchitecture`](https://github.com/jasontaylordev/CleanArchitecture) | ★20.7k | .NET / C# | CQRS via MediatR + Cross-Cutting Pipeline `Behaviours` (Validation, Logging, Performance, UnhandledException) + Vertical Feature folders inside `Application/` |
| 2 | [`ardalis/CleanArchitecture`](https://github.com/ardalis/CleanArchitecture) | ★18.5k | .NET / C# | `Ardalis.Specification` (encapsulating query filters/includes in Domain/UseCases) + `Ardalis.Result` + `Ardalis.GuardClauses` + `MinimalClean` Vertical REPR Slices |
| 3 | [`Sairyss/domain-driven-hexagon`](https://github.com/Sairyss/domain-driven-hexagon) | ★15.0k | TypeScript / NestJS | Vertical Bounded Context `modules/<context>/` × Horizontal Hexagonal Rings (`domain/`, `commands/`, `queries/`, `database/`, `dtos/`, `mappers/`) + `dependency-cruiser` |
| 4 | [`kgrzybek/modular-monolith-with-ddd`](https://github.com/kgrzybek/modular-monolith-with-ddd) | ★14.1k | .NET / DDD | Strict Modular Monolith (`Modules/<Module>/{Domain,Application,Infrastructure,IntegrationEvents}`), Zero Cross-Module DB Joins, Transactional Inbox/Outbox Event Bus, NetArchTest |
| 5 | [`alibaba/COLA`](https://github.com/alibaba/COLA) | ★13.1k | Java / Spring | COLA 4.0 (`adapter -> app -> domain <- infrastructure`) + `DomainGateway` Dependency Inversion + `ExtensionPointI` & `BizScenario(bizId, useCase, scenario)` polymorphism |
| 6 | [`bxcodec/go-clean-arch`](https://github.com/bxcodec/go-clean-arch) | ★10.2k | Go | Pragmatic Go 4-Layer (`domain/`, `article/service.go`, `internal/rest/`, `internal/repository/mysql/`) with consumer-owned interfaces and `errgroup` concurrent orchestration |
| 7 | [`evrone/go-clean-template`](https://github.com/evrone/go-clean-template) | ★7.7k | Go | Multi-Transport `internal/controller/{http,grpc,amqp_rpc}` -> `internal/usecase` -> `internal/repo` + Single Composition Root (`internal/app/app.go`) |
| 8 | [`nalexn/clean-architecture-swiftui`](https://github.com/nalexn/clean-architecture-swiftui) & [`FastEndpoints`](https://github.com/FastEndpoints/FastEndpoints) | ★6.6k / ★6.0k | SwiftUI / .NET REPR | Client Unidirectional `AppState` + `DIContainer` + `Interactor` + `WebRepository/DBRepository` & Server REPR (`Request-Endpoint-Response`) Vertical Slice |

---

## 1. `Sairyss/domain-driven-hexagon` (TypeScript: Vertical Modules × Horizontal Hexagonal Rings)

### Directory Topology
```text
src/
├── libs/
│   ├── ddd/                     # Base classes: Entity, AggregateRoot, ValueObject, Command, DomainEvent
│   ├── ports/                   # RepositoryPort, LoggerPort, EventBusPort
│   └── exceptions/              # ExceptionBase, ArgumentInvalidException, ConflictException
└── modules/
    └── user/                    # Vertical Bounded Context Slice
        ├── domain/
        │   ├── user.entity.ts   # AggregateRoot<UserProps>
        │   ├── value-objects/   # Address, Email (self-validating ValueObject)
        │   └── events/          # UserCreatedDomainEvent
        ├── commands/
        │   └── create-user/
        │       ├── create-user.command.ts
        │       ├── create-user.service.ts        # Command Handler (UseCase)
        │       └── create-user.http.controller.ts
        ├── queries/
        │   └── find-users/
        │       ├── find-users.query-handler.ts   # Fast-path read query (bypasses Aggregate overhead)
        │       └── find-users.http.controller.ts
        ├── database/
        │   ├── user.repository.port.ts           # Consumer-owned Port interface
        │   └── user.repository.ts                # Adapter implementing UserRepositoryPort
        ├── user.mapper.ts                        # Domain Entity <-> DB Record <-> Response DTO
        └── user.module.ts                        # Composition Root wiring tokens to implementations
```

### Core Rule: Separate Domain Entity, Persistence Model, and Response DTO via `Mapper`
Never annotate Domain Entities with ORM decorators (`@Entity()`, `@Column()`) or JSON serialization tags. Keep a dedicated `Mapper<DomainEntity, DbRecord, ResponseDto>`:

```typescript
export interface Mapper<DomainEntity, DbRecord, Response = any> {
  toPersistence(entity: DomainEntity): DbRecord;
  toDomain(record: DbRecord): DomainEntity;
  toResponse(entity: DomainEntity): Response;
}

export abstract class ValueObject<T> {
  protected readonly props: T;
  constructor(props: T) {
    this.validate(props);
    this.props = Object.freeze(props);
  }
  protected abstract validate(props: T): void;
}
```

---

## 2. `jasontaylordev/CleanArchitecture` & `ardalis/CleanArchitecture` (.NET CQRS Pipeline & Specifications)

### MediatR Pipeline `Behaviours` (Cross-Cutting Concerns Without Polluting UseCases)
Instead of repeating try/catch logging, validation, auth checks, and performance timers inside every UseCase, wrap all Commands/Queries in an ordered pipeline:

```text
Request (Command/Query)
  ──► UnhandledExceptionBehaviour
  ──► AuthorizationBehaviour
  ──► ValidationBehaviour (FluentValidation / Zod / Pydantic)
  ──► PerformanceBehaviour (warn if > 500ms)
  ──► UseCase Handler (Pure application orchestration)
```

### C# / TypeScript Cross-Cutting Pipeline Template
```csharp
public class ValidationBehaviour<TRequest, TResponse>(IEnumerable<IValidator<TRequest>> validators)
    : IPipelineBehavior<TRequest, TResponse> where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken ct)
    {
        if (validators.Any())
        {
            var context = new ValidationContext<TRequest>(request);
            var failures = (await Task.WhenAll(validators.Select(v => v.ValidateAsync(context, ct))))
                .SelectMany(r => r.Errors).Where(f => f != null).ToList();
            if (failures.Count != 0) throw new ValidationException(failures);
        }
        return await next();
    }
}
```

### `Ardalis.Specification` Pattern (Keep Query Logic Testable & Out of Repositories)
Instead of bloating `UserRepository` with 30 methods (`FindActiveVipUsersWithOrdersSince...`), define composable **Specifications** in the Domain/Application layer or use CQRS Fast-Queries for read-only views.

---

## 3. `kgrzybek/modular-monolith-with-ddd` (Modular Monolith & Transactional Outbox)

### Module Encapsulation & Communication Rules
```text
src/Modules/
├── Meetings/
│   ├── Domain/                  # Internal only — zero public visibility outside Meetings
│   ├── Application/             # Internal Commands/Queries
│   ├── Infrastructure/          # Internal DbContext + Outbox + Inbox
│   └── IntegrationEvents/       # ONLY public contract shared with other modules
├── Payments/
└── Administration/
```

1. **Zero Cross-Module DB Table Joins**: `Meetings` cannot query or join `Payments` tables directly; each module owns an isolated schema (`meetings.*`, `payments.*`).
2. **Async Integration Events via Transactional Outbox + Inbox**:
   - When `MeetingGroupProposalAcceptedDomainEvent` occurs, save an `OutboxMessage` inside the **same DB transaction** as the aggregate mutation.
   - Background worker publishes `OutboxMessage` to the In-Memory / Broker Event Bus.
   - Receiving module records message ID in `InboxMessages` (idempotency guard) before executing its handler.
3. **Architecture Fitness Tests (`ArchUnit` / `NetArchTest` / `dependency-cruiser`)**:
   - Fail CI automatically if `Domain` imports `Infrastructure` or if `ModuleA` references `ModuleB.Domain`.

---

## 4. `alibaba/COLA` (COLA 4.0: Domain Gateway & `BizScenario` Extension Points)

### COLA 4.0 Refined 4-Layer Topology
```text
┌────────────────────────────────────────────────────────┐
│ adapter/        (Web Controller, Dubbo/gRPC, MQ Consumer)
├────────────────────────────────────────────────────────┤
│ app/            (CommandExecutor, QueryExecutor, EventHandler)
├────────────────────────────────────────────────────────┤
│ domain/         (Entity, Ability, DomainService, Gateway Port)
│                      ▲ Implements
├──────────────────────┴─────────────────────────────────┤
│ infrastructure/ (GatewayImpl, Mapper/DB, External RPC, Config)
└────────────────────────────────────────────────────────┘
```

### `BizScenario` + `ExtensionPointI` (Eliminate Multi-Tenant / Multi-Channel `if/else` Sprawl)
When business rules vary by `(bizId, useCase, scenario)` (e.g., `tmall.checkout.vip` vs `taobao.checkout.normal`), declare an `ExtensionPointI` in Domain/App and register scenario implementations without modifying core executors:

```typescript
export type BizScenario = `${string}.${string}.${string}`; // `${bizId}.${useCase}.${scenario}`

export interface PricingExtensionPort {
  calculatePrice(ctx: OrderContext): Money;
}

export class ExtensionRegistry<T> {
  private readonly map = new Map<BizScenario, T>();
  register(scenario: BizScenario, ext: T): void { this.map.set(scenario, ext); }
  resolve(bizId: string, useCase: string, scenario = 'default'): T {
    return (
      this.map.get(`${bizId}.${useCase}.${scenario}`) ??
      this.map.get(`${bizId}.${useCase}.default`) ??
      this.map.get(`default.${useCase}.default`)!
    );
  }
}
```

---

## 5. `bxcodec/go-clean-arch` & `evrone/go-clean-template` (Go Idiomatic Clean Architecture)

### Directory Topology (`evrone/go-clean-template`)
```text
cmd/app/main.go                  # Entry point: loads config, calls internal/app.Run(cfg)
internal/
├── app/app.go                   # Single Composition Root: wires Postgres, Redis, UseCases, HTTP/gRPC/AMQP
├── entity/                      # Pure Go structs & domain errors (zero tags or JSON-only)
├── usecase/                     # Business logic + interfaces.go (Consumer-Defined Ports!)
│   ├── interfaces.go            # TranslationRepo, TranslationWebAPI interfaces defined where consumed
│   └── translation.go           # UseCase struct holding port interfaces
├── repo/persistent/             # Postgres implementations of UseCase repo interfaces
├── repo/webapi/                 # External API implementations of UseCase webapi interfaces
└── controller/
    ├── http/v1/                 # Fiber/Gin/Echo handlers -> calls UseCase
    ├── grpc/v1/                 # Protobuf gRPC server -> calls UseCase
    └── amqp_rpc/v1/             # RabbitMQ consumer -> calls UseCase
```

### Go Consumer-Owned Port + Composition Root Template
```go
// internal/usecase/interfaces.go — Defined by consumer (UseCase), NOT producer!
package usecase

import (
    "context"
    "myapp/internal/entity"
)

type OrderRepository interface {
    Store(ctx context.Context, order entity.Order) error
    GetByID(ctx context.Context, id string) (entity.Order, error)
}

type PaymentGateway interface {
    Charge(ctx context.Context, orderID string, amountCents int64) (string, error)
}
```

---

## 6. `nalexn/clean-architecture-swiftui` & `FastEndpoints` (Client Clean Arch & REPR Vertical Slice)

### Client Clean Architecture (`SwiftUI` / `React` / `Flutter`)
1. **Single Unidirectional `AppState` Store**: UI components never hold their own `Repository` instances or duplicate server state.
2. **`Interactor` (UseCase) Mutates `AppState` via `Repository` Ports**:
   - `View` triggers `interactor.loadCountries()`
   - `Interactor` sets `appState.countries = .isLoading`, calls `webRepository.loadCountries()`, persists to `dbRepository`, and updates `appState.countries = .loaded(items)`.
3. **`DIContainer` Injects `AppState` + `Interactors` at the Root View**: Preview/Tests swap `RealCountriesWebRepository` with `FakeCountriesWebRepository` in 1 line.

### Server REPR Pattern (`FastEndpoints` — Request-Endpoint-Response for Gear 1 & 2)
Instead of bloated `OrderController` with 25 actions and 12 constructor dependencies, every endpoint is a single cohesive class/file (`CreateOrderEndpoint` accepting `CreateOrderRequest` and returning `CreateOrderResponse`).

---

## 7. Polyglot Templates (Python & PHP/Laravel)

### Python (`typing.Protocol` + Dataclass Value Objects)
```python
from dataclasses import dataclass
from typing import Protocol

@dataclass(frozen=True)
class EmailAddress:
    value: str
    def __post_init__(self) -> None:
        if "@" not in self.value or len(self.value) > 254:
            raise ValueError(f"Invalid email: {self.value}")

class UserRepositoryPort(Protocol):
    async def find_by_email(self, email: EmailAddress) -> "User | None": ...
    async def save(self, user: "User") -> None: ...
```

### PHP 8.3 / Laravel (Action + Readonly DTO + Interface Binding in `AppServiceProvider`)
```php
<?php
declare(strict_types=1);

namespace App\Modules\Orders\Domain\Ports;

use App\Modules\Orders\Domain\Entities\Order;

interface PaymentGatewayPort {
    public function charge(string $idempotencyKey, int $amountCents): PaymentReceipt;
}
// Bound exclusivamente in AppServiceProvider::register() (Composition Root):
// $this->app->bind(PaymentGatewayPort::class, StripePaymentAdapter::class);
```

---

## 8. Master 3-Gear Architectural Decision Matrix

| Signal / Requirement | Select Gear | Primary Repo Pattern | Required Layers | Forbidden Anti-Patterns |
|---|---|---|---|---|
| **Simple CRUD, Admin Table, Read-Only Dashboard** | **Gear 1** (`Fast-Path Slice`) | `FastEndpoints` REPR / `Ardalis` Specification / `Sairyss` QueryHandler | `Endpoint/Route -> DB Query -> DTO` (2 layers) | Pass-through UseCase, 1:1 Service Interface, 3-layer DTO copying |
| **External I/O (CDP Browser, Proxy Pool, Stripe, Queue, LLM, Redis)** | **Gear 2** (`Hexagonal Port`) | `evrone/go-clean-template` / `alibaba/COLA` Gateway / `nalexn` Interactor | `UseCase + Consumer Port + FakeAdapter + LiveAdapter + Composition Root` | Importing SDK inside UseCase, calling `Container.get()` inside Domain/UI |
| **Financial Ledger, Quota/Billing, Multi-Step State Machine, Multi-Module Domain** | **Gear 3** (`Tactical DDD + Outbox`) | `Sairyss/domain-driven-hexagon` / `kgrzybek/modular-monolith-with-ddd` | `AggregateRoot + ValueObject + DomainEvents + CommandHandler + Mapper + Outbox` | Primitive Obsession, ORM decorators on Domain Entity, Cross-Module SQL Joins |
