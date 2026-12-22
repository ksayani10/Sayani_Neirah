# Monetary calculation

All money is handled as **integer minor units (cents)** end to end: `BIGINT` columns in PostgreSQL, `bigint` in TypeScript.
Quantities allow at most 2 decimals and are stored as integer **hundredths** (`2.50` → `250`).
No floating-point number is used for money. The API accepts and returns amounts as decimal strings such as `"264.00"`.

The calculation lives in one function, [`calculateTotals`](../packages/shared/src/money.ts). Both the API (authoritative, on every save)
and the browser (live estimate while editing) use it. The server ignores any totals the client sends.

## Calculation order

| Step | Formula | Rounding |
|---|---|---|
| 1 | `lineGross = quantity × unitPrice` | round **half up** to the cent |
| 2 | `lineNet = lineGross − lineDiscount` (0 ≤ lineDiscount ≤ lineGross) | exact |
| 3 | `subtotal = Σ lineNet` | exact |
| 4 | `taxable = subtotal − quoteDiscount` (0 ≤ quoteDiscount ≤ subtotal) | exact |
| 5 | `tax = taxable × 10%` (**fictional assessment rate**, stored as `taxRateBps = 1000`) | round **half up** to the cent |
| 6 | `total = taxable + tax` | exact |

- The discount is applied **before** tax, as the brief requires.
- Discounts are fixed amounts, not percentages. A line discount and a quote-level discount are both supported.
- Rounding happens only in steps 1 and 5. Integer arithmetic makes every other step exact.
- Half-up is implemented with integers: `round(n / d) = (2n + d) div 2d`.
- The tax rate is stored on each quote and invoice, so a future rate change would not alter historic documents.

## Worked example (brief section 5)

| Line | Qty | Unit price | Line discount | Line total |
|---|---|---|---|---|
| Consulting hour | 2 | 100.00 | 0.00 | 200.00 |
| Setup fee | 1 | 50.00 | 0.00 | 50.00 |

```
subtotal            = 200.00 + 50.00     = 250.00
quote discount      =                      10.00
taxable             = 250.00 − 10.00     = 240.00
tax (10%, fictional)= 240.00 × 0.10      =  24.00
total               = 240.00 + 24.00     = 264.00
payment                                  = 100.00
outstanding         = 264.00 − 100.00    = 164.00
attempted payment 165.00 > 164.00        → rejected (409 OVERPAYMENT)
```

In cents: `20000 + 5000 = 25000; 25000 − 1000 = 24000; (2·24000·1000 + 10000) div 20000 = 2400; 24000 + 2400 = 26400`.

## Rounding examples (covered by unit tests)

| Case | Working | Result |
|---|---|---|
| 3 × 33.33, discount 0.04 | 99.99 − 0.04 = 99.95; tax 9.995 → **10.00** (half up) | total 109.95 |
| 1.5 × 0.15 | 0.225 → **0.23** | line total 0.23 |
| 999,999.99 × 999,999,999.99 | 999,999,989,990,000.0001 → …000.00 | exact, no float drift |

## Outstanding balance

`outstanding = invoice.total − SUM(committed payments)`. It is always computed from the `Payment` rows and never stored as an
editable figure. A new payment is checked inside a transaction that holds a row lock on the invoice
(`SELECT … FOR UPDATE`), so concurrent payments cannot both pass the balance check.
