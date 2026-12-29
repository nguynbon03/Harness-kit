# Polyrepo Isolation, `Chung vs Riêng` Zero-Duplication & Pure Headless API Hygiene

> Distilled from real-world Tech Lead / Mentor reviews + Big Tech PHP/Vue full-stack engineering standards.

## 1. The `Chung vs Riêng` Law (Shared Integration vs Private Service Ownership — `0%` Duplication)
Keep domain-private assets strictly inside each service (`backend/`, `frontend/`) and keep cross-boundary integration contracts in ONE shared place at workspace root so anyone immediately sees how Frontend, Backend, and Infrastructure match 1:1 end-to-end:

| Concern | Shared Root (`PHẦN CHUNG`) | Private Backend (`backend/`) | Private Frontend (`frontend/`) |
| :--- | :--- | :--- | :--- |
| **Environment** | *(None — no root `.env`)* | `backend/.env` & `.env.example` | `frontend/.env` & `.env.example` |
| **Containers** | `compose.yaml` (Docker Compose v2.20+ `include:` uniting both on shared bridge net, zero YAML duplication) | `backend/Dockerfile` & `docker-compose.yml` | `frontend/Dockerfile` & `docker-compose.yml` |
| **API Contract** | `docs/API_CONTRACT.md` (**Single Source of Truth + 1:1 FE View/Service <-> HTTP Route <-> BE Controller/Action/Port/DB Matrix**) | Implemented in `routes/api.php` (never copy duplicate `OPENAPI` files into `backend/docs/`) | Consumed in `src/services/*.ts` (never copy duplicate `OPENAPI` files into `frontend/docs/`) |
| **Architecture & Laws** | `docs/ARCHITECTURE.md` (End-to-End FE->BE->DB wiring, cross-stack sequences & Cloud Production Scars) | `backend/docs/{LAW.md, MODULE_MAP.md}` (Pure PHP 4-ring rules, Integer `Money`, `ksort` + `FOR UPDATE`, Outbox/Inbox) | `frontend/docs/DESIGN.md` (60-30-10 SCSS tokens, typography, anti-slop & Vue `src/` folder roles) |
| **WBS & Gates** | `docs/WBS.md` (Full-stack scope & integration gates) | `backend/docs/WBS.md` (`composer lint && composer test`) | `frontend/docs/WBS.md` (`npm run build` & `fe-gate.mjs`) |

## 2. Stack-Aware Guard: Monolith (`Laravel + Inertia`) vs Pure Headless API
- **Full-Stack Monoliths (`Laravel + Inertia/Vue/React`, `Livewire`, `Blade + Vite`, `Next.js`, `Nuxt`)**: Honor project-root `AGENTS.md`/`CLAUDE.md`, **KEEP** root `vite.config.js`/`ts`, `package.json`, and `resources/js/`, and NEVER force-split an existing monolith into `backend/` + `frontend/`.
- **Pure Headless JSON/GraphQL APIs ONLY** (e.g., `backend/` in a Polyrepo or an API-only `laravel/laravel` service with zero server-rendered/Inertia views): Remove unused frontend bundler leftovers (`vite.config.*`, `webpack.mix.js`, `resources/js/`, `welcome.blade.php`), enforce `declare(strict_types=1);`, `final readonly` Actions/ValueObjects, `PDO::ATTR_EMULATE_PREPARES => true` behind PgBouncer `transaction` mode, and `./vendor/bin/pint --test` (`composer lint`).
