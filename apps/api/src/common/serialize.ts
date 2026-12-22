import { formatMoney, formatQuantity } from '@qi/shared';
import type { Customer, Invoice, InvoiceLine, Payment, Product, Quote, QuoteEvent, QuoteLine } from '@prisma/client';

/** API responses carry money as fixed two-decimal strings ("264.00"); never as floats. */
export const money = (cents: bigint) => formatMoney(cents);

export function customerDto(c: Customer) {
  return { id: c.id, name: c.name, email: c.email, address: c.address, currency: c.currency };
}

export function productDto(p: Product) {
  return { id: p.id, sku: p.sku, name: p.name, unitPrice: money(p.unitPriceCents), updatedAt: p.updatedAt };
}

export function quoteLineDto(l: QuoteLine | InvoiceLine) {
  return {
    position: l.position,
    productId: 'productId' in l ? l.productId : undefined,
    description: l.description,
    quantity: formatQuantity(l.quantityHundredths),
    unitPrice: money(l.unitPriceCents),
    discount: money(l.discountCents),
    lineTotal: money(l.lineTotalCents),
  };
}

export function quoteSummaryDto(q: Quote & { customer: Customer; invoice?: { id: string; number: string } | null }) {
  return {
    id: q.id,
    number: q.number,
    status: q.status,
    customer: { id: q.customer.id, name: q.customer.name },
    currency: q.currency,
    createdAt: q.createdAt,
    sentAt: q.sentAt,
    acceptedAt: q.acceptedAt,
    rejectedAt: q.rejectedAt,
    subtotal: money(q.subtotalCents),
    discount: money(q.quoteDiscountCents),
    taxable: money(q.taxableCents),
    taxRatePercent: q.taxRateBps / 100,
    tax: money(q.taxCents),
    total: money(q.totalCents),
    invoice: q.invoice ? { id: q.invoice.id, number: q.invoice.number } : null,
  };
}

export function quoteDetailDto(
  q: Quote & {
    customer: Customer;
    lines: QuoteLine[];
    events: QuoteEvent[];
    invoice?: { id: string; number: string } | null;
  },
) {
  return {
    ...quoteSummaryDto(q),
    notes: q.notes,
    version: q.version,
    rejectionReason: q.rejectionReason,
    lines: q.lines.sort((a, b) => a.position - b.position).map(quoteLineDto),
    acceptedSnapshot: q.acceptedSnapshot,
    history: q.events
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((e) => ({ type: e.type, action: e.action, actor: e.actorName, message: e.message, at: e.createdAt })),
  };
}

export function invoiceSummaryDto(i: Invoice, paidCents: bigint) {
  return {
    id: i.id,
    number: i.number,
    quoteId: i.quoteId,
    status: i.status,
    customer: { id: i.customerId, name: i.customerName },
    currency: i.currency,
    issuedAt: i.issuedAt,
    subtotal: money(i.subtotalCents),
    discount: money(i.discountCents),
    taxable: money(i.taxableCents),
    taxRatePercent: i.taxRateBps / 100,
    taxLabel: `Tax ${i.taxRateBps / 100}% (fictional assessment rate)`,
    tax: money(i.taxCents),
    total: money(i.totalCents),
    paid: money(paidCents),
    outstanding: money(i.totalCents - paidCents),
  };
}

export function paymentDto(p: Payment) {
  return {
    id: p.id,
    amount: money(p.amountCents),
    reference: p.reference,
    paidOn: p.paidOn.toISOString().slice(0, 10),
    recordedAt: p.createdAt,
  };
}
