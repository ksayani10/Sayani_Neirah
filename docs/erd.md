# Entity relationship diagram

Source of truth: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma). All `*Cents` columns are `BIGINT` minor units,
and `quantityHundredths` is quantity × 100.

```mermaid
erDiagram
    User {
        uuid id PK
        string email UK
        string name
        string passwordHash "bcrypt"
        enum role "SALES | APPROVER | FINANCE | ADMIN"
    }
    Customer {
        uuid id PK
        string name
        string email
        string address
        char3 currency
    }
    Product {
        uuid id PK
        string sku UK
        string name
        bigint unitPriceCents "current catalogue price"
    }
    Quote {
        uuid id PK
        string number UK "Q-000001"
        uuid customerId FK
        enum status "DRAFT | SENT | ACCEPTED | REJECTED"
        char3 currency
        bigint quoteDiscountCents
        int taxRateBps "1000 = 10% fictional"
        bigint subtotalCents
        bigint taxableCents
        bigint taxCents
        bigint totalCents
        int version "optimistic locking"
        timestamp sentAt
        timestamp acceptedAt
        timestamp rejectedAt
        string rejectionReason
        json acceptedSnapshot "immutable lines + totals"
    }
    QuoteLine {
        uuid id PK
        uuid quoteId FK
        int position
        uuid productId FK "nullable"
        string description
        bigint quantityHundredths
        bigint unitPriceCents "copied when line is added"
        bigint discountCents
        bigint lineTotalCents
    }
    QuoteEvent {
        uuid id PK
        uuid quoteId FK
        enum type "CREATED ... CONVERTED | ACTION_REJECTED"
        string action
        string actorName
        string message "reason for refusals"
        timestamp createdAt
    }
    Invoice {
        uuid id PK
        string number UK "INV-2026-0001"
        uuid quoteId FK,UK "one invoice per quote"
        uuid customerId FK
        string customerName "snapshot"
        char3 currency
        int taxRateBps
        bigint subtotalCents
        bigint discountCents
        bigint taxableCents
        bigint taxCents
        bigint totalCents
        enum status "ISSUED | PARTIALLY_PAID | PAID"
        timestamp issuedAt
    }
    InvoiceLine {
        uuid id PK
        uuid invoiceId FK
        int position
        string description
        bigint quantityHundredths
        bigint unitPriceCents
        bigint discountCents
        bigint lineTotalCents
    }
    Payment {
        uuid id PK
        uuid invoiceId FK
        bigint amountCents "> 0"
        string reference "UK per invoice"
        date paidOn
        uuid recordedById
    }
    InvoiceCounter {
        int year PK
        int lastValue "gapless numbering"
    }

    Customer ||--o{ Quote : "is quoted"
    Customer ||--o{ Invoice : "is billed"
    Quote ||--|{ QuoteLine : contains
    Quote ||--o{ QuoteEvent : "history"
    Product |o--o{ QuoteLine : "price source (copied)"
    Quote ||--o| Invoice : "converted once"
    Invoice ||--|{ InvoiceLine : contains
    Invoice ||--o{ Payment : "paid by"
```

## Design notes

- **Snapshots, not references.** `QuoteLine.unitPriceCents` copies the catalogue price when the line is added.
  At acceptance, `Quote.acceptedSnapshot` freezes the lines and totals. `InvoiceLine` rows are copied from that snapshot,
  and the invoice also stores `customerName`. Nothing on an invoice reads from `Product`, so a later catalogue change cannot alter it.
- **Derived payment state.** "Paid" and "outstanding" are computed from `Payment` rows. `Invoice.status` is updated in the same
  transaction that inserts a payment.
- **Numbering.** Quote numbers use the `QuoteCounter` table. Invoice numbers use a per-year `InvoiceCounter` row that is
  incremented inside the conversion transaction, so a refused or rolled-back conversion never consumes a number (gapless).
