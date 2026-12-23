# QuoteFlow: Quotation & Invoice Workflow (SE-06)

A locally runnable prototype for a service business. It can:

- create quotes with multiple line items
- send quotes and record their acceptance or rejection
- convert each accepted quote into **exactly one** numbered invoice
- record partial payments

The design goals are that historic prices never change, duplicate invoices are impossible, and refused operations leave no partial changes.

> All data, companies, people and the **10% tax rate are fictional**, for assessment purposes only.

| | |
|---|---|
| Frontend | React 19 + TypeScript, Vite 6, React Router 6 |
| Backend | Node.js 22 + TypeScript, Express 4, Prisma 6.19, jsonwebtoken, zod |
| Database | PostgreSQL 16 (Docker) |
| Shared | `packages/shared`: money arithmetic, zod schemas and lifecycle rules, used by both API and UI |
| Tests | Jest 29 + Supertest 7 (unit and API e2e on a real Postgres), Playwright 1.49 (UI) |

## Contents
- [Quick start](#quick-start)
- [Demo accounts](#demo-accounts)
- [Seed data and reset](#seed-data-and-reset)
- [Running tests](#running-tests)
- [Demo script (screen recording)](#demo-script-screen-recording)
- [Architecture](#architecture)
- [Key design decisions](#key-design-decisions)
- [Assumptions](#assumptions)
- [Known limitations](#known-limitations)
- [AI assistance disclosure](#ai-assistance-disclosure)
- Documentation: [ERD](docs/erd.md) · [Lifecycle diagram](docs/lifecycle.md) · [Permission matrix](docs/permissions.md) · [API reference](docs/api.md) · [Worked calculation](docs/calculation.md) · [Test evidence and requirement mapping](docs/test-evidence.md) · [Print sample (PDF)](docs/print-sample.pdf)

## Quick start

Prerequisites: **Node.js ≥ 22** (tested 22.17.1), **npm ≥ 10**, **Docker Desktop**.

```bash
git clone https://github.com/ksayani10/Sayani_Neirah.git && cd Sayani_Neirah
cp .env.example apps/api/.env        # fictional local-only settings; no real secrets
docker compose up -d                 # Postgres 16: dev on :55432, test on :55433
npm install
npm run db:reset                     # build shared pkg, apply migrations, load seed data
npm run dev                          # API http://localhost:4000 + web http://localhost:3000
```

Open <http://localhost:3000> and use one of the one-click demo sign-ins.

To start each part separately instead, in this order (one terminal each):

```bash
docker compose up -d     # 1. database (PostgreSQL in Docker)
npm run dev:api          # 2. backend  -> http://localhost:4000 (shows {"status":"ok"})
npm run dev:web          # 3. frontend -> http://localhost:3000
```

> The containers use host ports **55432/55433** to avoid clashing with a locally installed PostgreSQL on 5432.
> To change them, edit `docker-compose.yml`, `apps/api/.env` and `apps/api/.env.test`.

## Demo accounts

All accounts are fictional and share the password **`Passw0rd!`**.

| Email | Role | Can |
|---|---|---|
| `sales@demo.test` | SALES | create customers; create, edit, send and revise quotes |
| `approver@demo.test` | APPROVER | record acceptance or rejection |
| `finance@demo.test` | FINANCE | convert accepted quotes; record payments |
| `admin@demo.test` | ADMIN | change catalogue prices; reset the demo |

Full matrix: [docs/permissions.md](docs/permissions.md).

## Seed data and reset

`npm run db:reset` applies migrations (`prisma migrate deploy`) and runs the seed ([`apps/api/src/seed/seed.ts`](apps/api/src/seed/seed.ts)).
The seed **truncates all tables** in the dev database and recreates this deterministic data set:

| Record | State | Purpose |
|---|---|---|
| Q-000001 → **INV-2026-0001** | 264.00, paid 100.00, **outstanding 164.00** | partially paid invoice (brief example) |
| Q-000002 → **INV-2026-0002** | 869.00, paid 500.00 + 369.00 | fully paid invoice |
| **Q-000003** | ACCEPTED, not converted (2×100.00 + 1×50.00, discount 10.00) | live demo of concurrent conversion and price change |
| Q-000004 / Q-000005 / Q-000006 | DRAFT / SENT / REJECTED | lifecycle and invalid-transition demos |
| Products | CONS-HR 100.00, SETUP 50.00, SUPPORT-MO 75.00, TRAIN-DAY 640.00 | catalogue |

The seed uses the real services, so totals, snapshots and history are produced exactly as in normal use.
While the app is running, ADMIN can also reset from the **Demo scenarios** page (`POST /admin/reset`). That endpoint exists only when `DEMO_MODE=true`.

## Running tests

```bash
docker compose up -d     # needs the db_test container
npm test                 # unit tests: shared money/validation/lifecycle + API error mapping
npm run test:e2e         # API e2e against the isolated test DB (applies migrations, reseeds per test)
npm run test:ui          # Playwright UI tests; starts or reuses the dev servers, resets the dev DB per test
```

First UI run only: `npx playwright install chromium` (from `apps/web`).
The results and the requirement-to-test mapping are in [docs/test-evidence.md](docs/test-evidence.md).

## Demo script (screen recording)

1. Sign in as **SALES** → *New quote* → Acme, CONS-HR ×2, SETUP ×1, discount 10.00. The live estimate shows 250.00 / 24.00 / **264.00**.
   Type `-1` as a quantity to show the inline error, then fix it. Create the quote, then *Send*.
2. Sign in as **APPROVER** → open the quote → *Record acceptance*. The immutable snapshot appears.
3. Sign in as **ADMIN** → open **Demo scenarios** (only ADMIN sees this page):
   - *Reset*
   - **1. Convert twice concurrently**: one 201, one 409 `ALREADY_INVOICED`, one invoice
   - **2. Change catalogue price**: CONS-HR becomes 120.00, but the invoice still shows 100.00 and **264.00**
   - **3. Pay 100.00, then 165.00**: outstanding 164.00, and **165.00 is rejected** (`OVERPAYMENT`)
   - **4. Payment as SALES**: **403**
4. Open the invoice → *Printable invoice* → the totals match the detail page.
5. Open quote Q-000003 → the history shows the refused duplicate conversion with its reason.

## Architecture

```
apps/web  (React + Vite SPA)  ──HTTP/JSON + JWT──►  apps/api (Express)
                     │                                  │  helmet → cors → express.json
                     │                                  │  authenticate (JWT + role from DB)
                     │                                  │  requireRole → validateBody (zod)
                     └── packages/shared (calc, ◄───────┤  routers → QuotesService / InvoicesService
                         schemas, lifecycle)            │  errorHandler (one JSON error format)
                                                                   │  Prisma interactive transactions
                                                                   ▼
                                                     PostgreSQL 16: constraints + immutability triggers
```

```
apps/api/prisma/            schema, migrations (init + integrity_constraints), seed entry
apps/api/src/app.ts         Express app: middleware order, routers, error handler
apps/api/src/server.ts      starts the HTTP server (loads .env)
apps/api/src/routes/        Express routers: auth, customers/products, quotes, invoices
apps/api/src/middleware/    authenticate, requireRole (+ denied-action auditing), validateBody, asyncHandler
apps/api/src/quotes/        quote CRUD, lifecycle transitions, acceptance snapshot, history
apps/api/src/invoices/      idempotent conversion, payments, invoice queries
apps/api/src/errors.ts      AppError, error-handling middleware, Prisma error mapping
apps/api/src/common/        response serialisers
apps/api/test/              API e2e tests (acceptance criteria, lifecycle)
apps/web/src/pages/         pages: login, quotes, quote editor/detail, invoices, print, customers, catalogue, demo
apps/web/src/App.tsx        React Router routes
apps/web/e2e/               Playwright tests
packages/shared/src/        money.ts, schemas.ts, lifecycle.ts (+ unit tests)
```

## Key design decisions

- **Integer minor units everywhere.** Money is stored and calculated as BigInt cents, and quantities as hundredths. Only two rounding steps exist, both half up
  (line amount and tax). See [docs/calculation.md](docs/calculation.md).
- **One calculation, two callers.** The browser's live estimate and the server's authoritative recalculation use the same `calculateTotals`.
  The server ignores client totals.
- **Snapshot at acceptance.** Acceptance freezes the lines and totals into `Quote.acceptedSnapshot`. Conversion copies from the snapshot,
  never from `Product`. This is what makes AC-01 hold.
- **Duplicate-proof conversion, with three layers:**
  1. `SELECT … FOR UPDATE` on the quote row serialises concurrent requests. The loser waits, then sees the committed invoice.
  2. An explicit existence check returns 409 `ALREADY_INVOICED` with the existing invoice number.
  3. `UNIQUE(Invoice.quoteId)` is a database backstop.

  The invoice counter is incremented inside the same transaction, so refused attempts consume no number.
- **Payments under lock.** The invoice row is locked, the balance is computed from committed payments, and anything that exceeds the outstanding balance is rejected.
  The status changes in the same transaction.
- **Defence in depth.** PostgreSQL CHECK constraints and triggers make issued invoices, invoice lines, payments and accepted quotes immutable,
  even for direct SQL access. They are tested directly.
- **Refusals are visible.** Every refused quote action is written to the quote history with its reason: wrong state, wrong role, duplicate or stale version.
- **Reproducible failure conditions.** `CONVERSION_DELAY_MS` (dev and tests only) holds the conversion lock briefly, so concurrent requests always overlap.
  The API e2e test also runs the concurrency case without any delay.
- **Why Express + React (Vite):** small, explicit layers. Each route lists its middleware in order (auth → role → validation → handler), so the security rules are visible where the endpoint is defined. Business rules live in plain service classes that don't depend on Express, so they are tested through the HTTP API and reused by the seed.
- **Why Prisma + Postgres:** typed queries, versioned SQL migrations, and real row locks and constraints. Raw SQL is used where precision matters
  (locks, counter upsert, triggers).

## Assumptions

- Discounts are **fixed amounts**, not percentages. They are allowed per line and per quote, and applied before tax.
- Tax is a single fictional 10% rate on the taxable amount, rounded half up once at document level. The rate is stored per document.
- One currency per quote (default USD). There is no currency conversion.
- Quantities allow up to 2 decimals (for example 1.5 hours). Money allows up to 2 decimals and is non-negative.
- "Authorized staff" for acceptance and rejection is the APPROVER role. Acceptance and rejection are recorded on the customer's behalf.
  There is no customer portal.
- A SENT quote can be returned to DRAFT by SALES ("controlled edit"). The revision is logged and `sentAt` is cleared until it is re-sent.
- Payments cannot be dated in the future or before the invoice issue date. Payment references are unique per invoice.
- Invoices are issued immediately on conversion. Credit notes and refunds are out of scope.

## Known limitations

- Sessions are a JWT stored in `localStorage`, with an 8 h expiry and no refresh or revocation. A production build would use httpOnly cookies and CSRF protection.
- There is no login rate limiting, password reset or user management UI. Users come from the seed only.
- Payments cannot be reversed or refunded, because they are append-only by design. A correction would need a credit-note feature.
- Search uses `ILIKE` substring matching with no pagination. That is fine at prototype scale.
- The seed sets all documents to the current date, so there is no historic spread.
- The UI is desktop-first. It works at narrow widths, but phone layout was not a focus.
- The UI tests run against the dev servers and reset the **dev** database before each test.
- The 3–5 minute screen recording is produced separately and is not part of this repository.

## AI assistance disclosure

This project was built with the help of an AI coding assistant (Claude Code). I reviewed all generated code, ran it locally,
and verified it with the automated test suites listed above. I can explain and modify any part of it.

## Security notes

- No real secrets are committed. `.env.example` and `apps/api/.env.test` contain only local, fictional values. `apps/api/.env` is git-ignored.
- Passwords are hashed with bcrypt. The role is re-read from the database on every request.
- Helmet headers are on, and CORS is restricted to `WEB_ORIGIN`.
- 500 errors never leak internal details.
