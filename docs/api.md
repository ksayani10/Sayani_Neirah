# API reference

Base URL: `http://localhost:4000`. JSON in and out. Authenticate with `Authorization: Bearer <token>` from `POST /auth/login`.
Money is always a decimal **string** with two decimals (`"264.00"`). Quantities are strings too (`"2.00"`).
The examples below are real responses captured from the running prototype.

## Error format

Every error has the same shape:

```json
{ "error": { "code": "OVERPAYMENT", "message": "Payment of 165.00 exceeds the outstanding balance of 164.00.", "details": { "attempted": "165.00", "outstanding": "164.00" } } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Malformed or invalid input. `details` is a list of `{ field, message }` |
| 401 | `UNAUTHENTICATED` | Missing, invalid or expired token |
| 403 | `FORBIDDEN_ROLE` | Role not allowed for this action |
| 404 | `NOT_FOUND` | Unknown id or route |
| 409 | `INVALID_STATE` | Action not allowed in the quote's current status |
| 409 | `STALE_VERSION` | Draft was edited by someone else (optimistic locking) |
| 409 | `ALREADY_INVOICED` | Quote already converted. `details.invoiceNumber` identifies the existing invoice |
| 409 | `OVERPAYMENT` | Amount above the outstanding balance, or invoice already paid |
| 409 | `DUPLICATE_REFERENCE` | Payment reference already used on this invoice |
| 409 | `IMMUTABLE` | A database immutability trigger fired |

## Endpoints

| Method | Path | Role | Success |
|---|---|---|---|
| GET | `/` | public | 200 `{ name, status: "ok" }` (health check) |
| POST | `/auth/login` | public | 200 `{ token, user }` |
| GET | `/auth/me` | any | 200 user |
| GET | `/customers?search=` | any | 200 list |
| POST | `/customers` | SALES | 201 customer |
| GET | `/products` | any | 200 list |
| PATCH | `/products/{id}` `{ unitPrice }` | ADMIN | 200 product |
| GET | `/quotes?search=&status=` | any | 200 list (search on number or customer name) |
| GET | `/quotes/{id}` | any | 200 quote with lines, snapshot, history |
| POST | `/quotes` | SALES | 201 quote (DRAFT) |
| PATCH | `/quotes/{id}` (body + `version`) | SALES | 200 quote |
| POST | `/quotes/{id}/send` | SALES | 200 quote (SENT) |
| POST | `/quotes/{id}/revise` `{ reason? }` | SALES | 200 quote (DRAFT) |
| POST | `/quotes/{id}/accept` | APPROVER | 200 quote (ACCEPTED, with `acceptedSnapshot`) |
| POST | `/quotes/{id}/reject` `{ reason }` | APPROVER | 200 quote (REJECTED) |
| POST | `/quotes/{id}/invoice` | FINANCE | 201 invoice |
| GET | `/invoices?search=&status=` | any | 200 list with paid / outstanding |
| GET | `/invoices/{id}` | any | 200 invoice with lines and payments |
| POST | `/invoices/{id}/payments` `{ amount, reference, paidOn }` | FINANCE | 201 invoice (updated) |
| POST | `/admin/reset` | ADMIN, `DEMO_MODE=true` only | 200 seed summary |

## Examples

### Login

```bash
curl -s -X POST localhost:4000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"finance@demo.test","password":"Passw0rd!"}'
```
```json
{ "token": "eyJhbGciOiJIUzI1NiIs...", "user": { "id": "c0502d4c-…", "email": "finance@demo.test", "name": "Fran Finance", "role": "FINANCE" } }
```

### POST /quotes (SALES)

The client sends no totals. If it does, they are ignored and the server computes them.

```bash
curl -s -X POST localhost:4000/quotes -H "Authorization: Bearer $SALES" -H 'Content-Type: application/json' -d '{
  "customerId": "e7c88748-7295-4455-9a1d-73d0be9c9ef3",
  "discount": "10.00",
  "lines": [
    { "description": "Consulting hour", "quantity": "2", "unitPrice": "100.00" },
    { "description": "Setup fee", "quantity": "1", "unitPrice": "50.00" }
  ]}'
```
```json
{
  "id": "7a1c3d9a-c1a0-4542-8e05-ad3c13f722e9", "number": "Q-000007", "status": "DRAFT",
  "customer": { "id": "e7c88748-…", "name": "Acme Fictional Ltd" }, "currency": "USD",
  "subtotal": "250.00", "discount": "10.00", "taxable": "240.00", "taxRatePercent": 10, "tax": "24.00", "total": "264.00",
  "version": 0,
  "lines": [
    { "position": 1, "productId": null, "description": "Consulting hour", "quantity": "2.00", "unitPrice": "100.00", "discount": "0.00", "lineTotal": "200.00" },
    { "position": 2, "productId": null, "description": "Setup fee", "quantity": "1.00", "unitPrice": "50.00", "discount": "0.00", "lineTotal": "50.00" }
  ],
  "acceptedSnapshot": null,
  "history": [ { "type": "CREATED", "actor": "Sam Sales", "message": "Draft created, total USD 264.00", "at": "2026-12-22T17:54:03.650Z" } ]
}
```

Validation failure (negative quantity) returns `400`:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Quantity cannot be negative",
  "details": [ { "field": "lines.0.quantity", "message": "Quantity cannot be negative" }, { "field": "lines.0.quantity", "message": "Quantity must be greater than zero" } ] } }
```

### POST /quotes/{id}/send, then /accept

Accepting a DRAFT returns `409`, and the attempt is recorded in history:
```json
{ "error": { "code": "INVALID_STATE", "message": "Quote is DRAFT; only SENT quotes can be accepted.", "details": { "status": "DRAFT", "action": "accept" } } }
```

`send` returns `200` with `"status": "SENT"` and `"sentAt": "2026-12-22T17:54:04.892Z"`.
`accept` (APPROVER) returns `200` with the immutable snapshot:
```json
"acceptedSnapshot": {
  "capturedAt": "2026-12-22T17:54:05.159Z", "currency": "USD", "taxRateBps": 1000,
  "customer": { "id": "e7c88748-…", "name": "Acme Fictional Ltd" },
  "lines": [
    { "position": 1, "productId": null, "description": "Consulting hour", "quantityHundredths": "200", "unitPriceCents": "10000", "discountCents": "0", "lineTotalCents": "20000" },
    { "position": 2, "productId": null, "description": "Setup fee", "quantityHundredths": "100", "unitPriceCents": "5000", "discountCents": "0", "lineTotalCents": "5000" }
  ],
  "subtotalCents": "25000", "discountCents": "1000", "taxableCents": "24000", "taxCents": "2400", "totalCents": "26400"
}
```

### POST /quotes/{id}/invoice (FINANCE)

```json
{
  "id": "a2571eb0-b884-4c08-ba27-fd580406e254", "number": "INV-2026-0003", "quoteId": "7a1c3d9a-…", "status": "ISSUED",
  "customer": { "id": "e7c88748-…", "name": "Acme Fictional Ltd", "email": "accounts@acme.example", "address": "1 Example Street, Demo City" },
  "currency": "USD", "issuedAt": "2026-12-22T17:54:05.822Z",
  "subtotal": "250.00", "discount": "10.00", "taxable": "240.00", "taxRatePercent": 10,
  "taxLabel": "Tax 10% (fictional assessment rate)", "tax": "24.00", "total": "264.00", "paid": "0.00", "outstanding": "264.00",
  "quote": { "id": "7a1c3d9a-…", "number": "Q-000007", "acceptedAt": "2026-12-22T17:54:05.159Z" },
  "lines": [
    { "position": 1, "description": "Consulting hour", "quantity": "2.00", "unitPrice": "100.00", "discount": "0.00", "lineTotal": "200.00" },
    { "position": 2, "description": "Setup fee", "quantity": "1.00", "unitPrice": "50.00", "discount": "0.00", "lineTotal": "50.00" }
  ],
  "payments": []
}
```

Repeated or concurrent conversion returns `409`:
```json
{ "error": { "code": "ALREADY_INVOICED", "message": "Quote has already been converted to invoice INV-2026-0003.",
  "details": { "invoiceId": "a2571eb0-b884-4c08-ba27-fd580406e254", "invoiceNumber": "INV-2026-0003" } } }
```

### POST /invoices/{id}/payments (FINANCE)

```bash
curl -s -X POST localhost:4000/invoices/$INVOICE/payments -H "Authorization: Bearer $FINANCE" -H 'Content-Type: application/json' \
  -d '{"amount":"100.00","reference":"BANK-TRF-1002","paidOn":"2026-12-22"}'
```
Returns `201` with the updated invoice: `"status": "PARTIALLY_PAID", "total": "264.00", "paid": "100.00", "outstanding": "164.00"`,
and `payments: [{ "amount": "100.00", "reference": "BANK-TRF-1002", "paidOn": "2026-12-22", … }]`.

Paying 165.00 next returns `409`, and nothing is written:
```json
{ "error": { "code": "OVERPAYMENT", "message": "Payment of 165.00 exceeds the outstanding balance of 164.00.", "details": { "attempted": "165.00", "outstanding": "164.00" } } }
```

The same request with a SALES token returns `403`:
```json
{ "error": { "code": "FORBIDDEN_ROLE", "message": "Role SALES is not permitted; requires FINANCE." } }
```

Other payment rules:
- amount > 0 with at most 2 decimals (`400`)
- `paidOn` must be a real `YYYY-MM-DD` date, not in the future and not before the issue date (`400`)
- the reference must be unique per invoice (`409 DUPLICATE_REFERENCE`)
