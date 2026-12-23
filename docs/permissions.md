# Permission matrix

Enforced on the **API** by the Express middleware `authenticate` + `requireRole([...])` ([`apps/api/src/middleware/auth.ts`](../apps/api/src/middleware/auth.ts)), applied per route in [`apps/api/src/routes/`](../apps/api/src/routes/).
The middleware reads the user's role from the database on every request, so a changed role applies immediately.
The UI hides actions a role cannot perform, but the API is the source of truth. The UI can also deliberately show those actions
so the server's refusal can be demonstrated: the "show all actions" toggle on quotes, and the payment form for non-finance users.

| Capability | Endpoint | SALES | APPROVER | FINANCE | ADMIN |
|---|---|:-:|:-:|:-:|:-:|
| Sign in, view quotes/invoices/catalogue | `GET /…` | ✅ | ✅ | ✅ | ✅ |
| Create customer | `POST /customers` | ✅ | — | — | — |
| Create / edit draft quote | `POST /quotes`, `PATCH /quotes/{id}` | ✅ | — | — | — |
| Send / revise quote | `POST /quotes/{id}/send`, `/revise` | ✅ | — | — | — |
| Record acceptance / rejection | `POST /quotes/{id}/accept`, `/reject` | — | ✅ | — | — |
| Convert accepted quote to invoice | `POST /quotes/{id}/invoice` | — | — | ✅ | — |
| Record payment | `POST /invoices/{id}/payments` | — | — | ✅ | — |
| Change catalogue price | `PATCH /products/{id}` | — | — | — | ✅ |
| Reset demo data (only when `DEMO_MODE=true`) | `POST /admin/reset` | — | — | — | ✅ |

- UI pages: **Customers** is shown to SALES only; **Catalogue** and **Demo scenarios** to ADMIN only (nav link hidden, direct URL redirects to `/quotes`).
  `GET /products` and `GET /customers` stay open to every role because the quote editor needs them.
- ADMIN is **not** a superuser. It cannot convert quotes or take payments, so duties stay separated.
- Without a token, or with an invalid or expired one: **401 `UNAUTHENTICATED`**. Wrong role: **403 `FORBIDDEN_ROLE`**, with a message naming the required role.
- A 403 on a quote action is also recorded in that quote's history.
- Tests: AC-04 (API, every non-finance role plus anonymous) and UI-03 (browser).
