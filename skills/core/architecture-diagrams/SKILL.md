---
name: architecture-diagrams
description: Use when designing a system, starting a project, explaining data flow, or planning architecture — always renders clear Dark-Mode-safe Mermaid diagrams or visual blueprints.
---

# Visual Architecture & System Diagramming

Whenever designing a new project, feature (`>= 3` files), database schema, or multi-service flow, produce a clear visual diagram before coding so the human immediately sees the whole system.

## Diagram Selection
- **System / Service Architecture**: `flowchart LR` or `flowchart TD` with clear subgraphs (Client, API, Queue/Workers, DB, External Services).
- **Request / Auth / Payment / Webhook Flows**: `sequenceDiagram` showing Happy Path + `alt/else` failure, retry, and lock branches.
- **Database Schema**: `erDiagram` showing primary/foreign keys and cardinality.
- **State Machines (Order, Job, Auth)**: `stateDiagram-v2`.

## Dark-Mode & Clarity Rules
- Quote node labels containing parentheses or special characters: `api["API Gateway (Rate Limited)"]`.
- Avoid light `rect rgb(2xx,2xx,2xx)` fills that turn unreadable in Dark Mode; use `alt/else/Note` blocks and semantic borders.
- Save persistent project diagrams into `docs/ARCHITECTURE.md` and keep them synced when modules change.

## Done means
- Architecture diagram accurately matches real files/services, renders cleanly in Dark Mode, and covers failure paths alongside the happy path.
