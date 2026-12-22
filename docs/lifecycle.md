# Quote and invoice lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT: POST /quotes (SALES)
    DRAFT --> DRAFT: PATCH /quotes/{id} (SALES, version check)
    DRAFT --> SENT: POST /quotes/{id}/send (SALES)\nrecords sentAt, locks lines
    SENT --> DRAFT: POST /quotes/{id}/revise (SALES)\ncontrolled edit, logged
    SENT --> ACCEPTED: POST /quotes/{id}/accept (APPROVER)\ncaptures immutable snapshot
    SENT --> REJECTED: POST /quotes/{id}/reject (APPROVER)\nreason required
    ACCEPTED --> INVOICED: POST /quotes/{id}/invoice (FINANCE)\nexactly once
    REJECTED --> [*]
    state INVOICED {
        [*] --> ISSUED
        ISSUED --> PARTIALLY_PAID: payment < outstanding
        ISSUED --> PAID: payment = outstanding
        PARTIALLY_PAID --> PARTIALLY_PAID: payment < outstanding
        PARTIALLY_PAID --> PAID: payment = outstanding
    }
```

`INVOICED` is not a quote status. The quote stays `ACCEPTED` and gains a link to its single invoice.
The nested states are the invoice's own `status`.

## Allowed actions

The table comes from [`packages/shared/src/lifecycle.ts`](../packages/shared/src/lifecycle.ts), which both the API and the UI use.

| Action | Required status | Otherwise |
|---|---|---|
| edit | DRAFT | 409 `INVALID_STATE` "Quote is SENT; only DRAFT quotes can be edited." |
| send | DRAFT | 409 `INVALID_STATE` |
| revise | SENT | 409 `INVALID_STATE` |
| accept | SENT | 409 `INVALID_STATE` "Quote is DRAFT; only SENT quotes can be accepted." |
| reject | SENT | 409 `INVALID_STATE` |
| invoice | ACCEPTED, with no existing invoice | 409 `INVALID_STATE`, or 409 `ALREADY_INVOICED` (with the existing invoice number) |

Every refused action is written to the quote history as an `ACTION_REJECTED` event with the reason.
That covers wrong state, wrong role, duplicate conversion and stale version. The history is shown on the quote detail screen.
The event is written in a separate transaction because the refused operation's own transaction rolls back.

## Immutability guarantees

| Object | Application rule | Database guard (migration `integrity_constraints`) |
|---|---|---|
| Quote lines | editable only in DRAFT | trigger `quoteline_draft_only` |
| Accepted / rejected quote | read-only | trigger `quote_final` |
| Accepted snapshot | written once at acceptance | covered by `quote_final`; CHECK requires a snapshot when ACCEPTED |
| Invoice amounts | never updated; only `status` changes | trigger `invoice_immutable` |
| Invoice lines | append-only | trigger `invoiceline_immutable` |
| Payments | append-only | trigger `payment_immutable`; CHECK amount > 0 |
| One invoice per quote | row lock + existence check | `UNIQUE("Invoice"."quoteId")` |
