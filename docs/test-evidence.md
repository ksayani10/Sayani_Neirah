# Test evidence

Last full run: **23 Dec 2026**, final pre-submission run (Express + React/Vite), Windows 11, Node 22.17.1, PostgreSQL 16.16 (Docker).
Each suite was run separately, one command at a time, in the order below.

| Suite | Command | Result | Duration |
|---|---|---|---|
| Unit: money, validation, lifecycle (`packages/shared`) | `npm test` | **19 / 19 passed** (1 suite) | — |
| Unit: API error mapping, validation middleware (`apps/api/src`) | `npm test` | **6 / 6 passed** (1 suite) | — |
| API end-to-end, real PostgreSQL test DB (`apps/api/test`) | `npm run test:e2e` | **48 / 48 passed** (2 suites) | 127.7 s |
| UI end-to-end, Playwright + Chromium (`apps/web/e2e`) | `npm run test:ui` | **4 / 4 passed** | 41.0 s |

**Total: 77 / 77 passed, 0 failed, 0 skipped.** Every command exited with code 0.

> **Earlier reported failure:** in one of three earlier full UI runs, `UI-04` failed in `page.goto('/login')` with Chromium error
> `net::ERR_NETWORK_IO_SUSPENDED`. This is a host network-suspension event, not an application error. An immediate rerun passed 4/4,
> and so did the final run above. Nothing in the code was changed between the failing run and the passing ones.

## How the tests verify state

- **API e2e** tests run against an isolated database (`db_test`, port 55433, tmpfs storage). Before every test the deterministic seed is restored.
  Every mutation test captures a snapshot of all money-bearing tables before and after the call: quotes and lines, invoices, invoice lines, payments, counters
  (`dbState()` in [`test/helpers.ts`](../apps/api/test/helpers.ts)). It asserts the HTTP response **and** that refused requests left the snapshot identical.
- **Concurrency** tests send two independent HTTP requests in flight at once (`Promise.all`). One variant sets `CONVERSION_DELAY_MS=400` so the first
  transaction holds the quote lock while the second arrives, which makes the overlap deterministic rather than chance. A second variant runs with no delay.
- **Authorization** is tested through the API (AC-04: every non-finance role, no token, forged token) **and** through the UI (UI-03).

## Acceptance criteria (brief section 6)

| Test ID | Criterion | Preconditions | Action / input | Expected | Actual | Result |
|---|---|---|---|---|---|---|
| AC-01 | Price change after acceptance does not change the invoice snapshot | Seed; Q-000003 ACCEPTED at 2×100.00 + 1×50.00, discount 10.00 | ADMIN `PATCH /products/{CONS-HR}` to 120.00, then FINANCE `POST /quotes/{id}/invoice`, then change price again to 150.00 | Invoice lines 100.00 / 50.00, total 264.00; DB rows 10000/5000 cents; previously issued INV-0001 response byte-identical | As expected | **PASS** |
| AC-02a | Two simultaneous conversions produce one invoice | Same quote, lock held 400 ms | 2 concurrent `POST /quotes/{id}/invoice` | Statuses {201, 409 `ALREADY_INVOICED`}; 1 invoice for the quote; +1 invoice, +2 lines; payments unchanged; counter +1; number matches counter; one `ACTION_REJECTED` history entry | As expected | **PASS** |
| AC-02b | as above, no artificial delay | Same quote | 2 concurrent requests | Same as AC-02a | As expected | **PASS** |
| AC-02c | Repeated conversion | Quote already converted | Second sequential `POST …/invoice` | 409 with existing invoice id; DB snapshot identical | As expected | **PASS** |
| AC-02d | DB backstop | Existing invoice | Direct insert of a second invoice for the same quote | Unique constraint violation | As expected | **PASS** |
| AC-03a | Calculation matches documented example | Customer exists | `POST /quotes` 2×100.00 + 1×50.00, discount 10.00, bogus client `total` | 250.00 / 10.00 / 240.00 / 24.00 / 264.00; DB 24000/2400/26400 cents | As expected | **PASS** |
| AC-03b | Rounding: discount before tax, half up | — | 3×33.33, discount 0.04 | taxable 99.95, tax 10.00, total 109.95 | As expected | **PASS** |
| AC-03c | Overpayment rejected | Seeded INV-0001: 264.00, paid 100.00 | `POST /invoices/{id}/payments` 165.00 | Detail shows outstanding 164.00; 409 `OVERPAYMENT` (attempted 165.00, outstanding 164.00); DB identical | As expected | **PASS** |
| AC-03d | Exact settlement | INV-0001 | Pay 164.00, then 0.01 | 201, `PAID`, outstanding 0.00; then 409 | As expected | **PASS** |
| AC-03e | Concurrent payments | INV-0001 outstanding 164.00 | 2 concurrent payments of 100.00 | {201, 409}; total paid 200.00 | As expected | **PASS** |
| AC-03f | Payment validation | INV-0001 | amount 0, −5.00, 1.001, empty reference, 2026-02-30, duplicate reference | 400 ×5, 409 ×1; DB identical each time | As expected | **PASS** |
| AC-04a | Non-finance cannot record payment (API) | INV-0001 | `POST …/payments` as SALES, APPROVER, ADMIN | 403 `FORBIDDEN_ROLE`; DB identical | As expected | **PASS** |
| AC-04b | Unauthenticated | INV-0001 | No token; forged token | 401 | As expected | **PASS** |
| AC-04c | Non-finance cannot convert | Q-000003 | `POST …/invoice` as SALES | 403; DB identical; denial recorded in history | As expected | **PASS** |
| UI-03 | Non-finance cannot record payment (UI) | Seed; signed in as SALES | Open partially paid invoice, submit 10.00 | Warning visible; `FORBIDDEN_ROLE` shown; after reload outstanding still 164.00, no SALES-UI row | As expected | **PASS** |

## End-to-end demonstration (brief section 7)

| Test ID | Scenario | Action | Expected | Result |
|---|---|---|---|---|
| UI-01 | Full workflow in the browser | SALES creates the example quote (live estimate 250.00 / 24.00 / 264.00; −1 quantity flagged inline; empty description caught in the browser as "Line 3: Description is required" before any API call, cleared once fixed; no technical codes shown), sends; APPROVER accepts; FINANCE converts, pays 100.00, tries 165.00, opens the print view | Server total 264.00; outstanding 164.00; OVERPAYMENT message; print page shows 264.00 / 100.00 / 164.00 and the fictional-tax label; saves `docs/print-sample.png` and `.pdf` | **PASS** |
| UI-02 | Invalid transition in UI | FINANCE converts SENT Q-000005 via "show all actions" | Reason shown; history entry "Refused: invoice" | **PASS** |
| UI-04 | Demo scenarios page | Run: concurrent conversion → price change → pay 100 then 165 → SALES payment | All "As expected"; includes `ALREADY_INVOICED` and "Invoice total: 264.00 (unchanged)" | **PASS** |

## Other requirements covered by automated tests

| Requirement (brief) | Tests |
|---|---|
| 2.1 invalid quantities, discounts and negative values rejected | `lifecycle.e2e-spec.ts` › quote validation (9 cases, DB unchanged); `money.test.ts` › schemas, calculateTotals |
| 2.1 server recomputes before save | AC-03a (client `total` ignored) |
| 2.2 Draft/Sent/Accepted/Rejected, sentAt recorded, edits blocked | `lifecycle.e2e-spec.ts` › happy path, invalid transitions (5 cases), editing non-draft (2), stale version, revise, reject |
| 2.2 history with reason for every refused action | invalid-transition tests assert the last history entry; AC-02, AC-04c |
| 2.3 / 4 accepted quote and invoice lines immutable | `lifecycle.e2e-spec.ts` › database-level immutability (4 tests: direct SQL updates rejected by triggers) |
| 2.4 / 05 search, list columns | `lifecycle.e2e-spec.ts` › search |
| 2.4 printable invoice matches stored values | UI-01 |
| Rounding and exactness | `money.test.ts` (19 tests) |

## Manual-only checks

| Check | How | Why manual |
|---|---|---|
| Browser print dialog layout | Open `/invoices/{id}/print`, press *Print / Save as PDF* | The OS print dialog cannot be automated. UI-01 instead generates `docs/print-sample.pdf` with Chromium's print media emulation |
| 3–5 minute screen recording | Follow the demo script in the README | Recording is the candidate's deliverable |
| Fresh-machine setup | Follow README *Quick start* on a clean clone | Verified on the development machine only |

## Not implemented / not tested

See README → *Known limitations*. No test is marked as skipped.
