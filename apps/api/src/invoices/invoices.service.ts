import { Injectable } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';
import { calculateTotals, formatMoney, parseMoney, PaymentInput } from '@qi/shared';
import type { AuthUser } from '../auth/auth';
import { AppError, isUniqueViolation } from '../common/errors';
import { invoiceSummaryDto, paymentDto, quoteLineDto } from '../common/serialize';
import { PrismaService, Tx } from '../prisma.service';
import { AcceptedSnapshot, QuotesService } from '../quotes/quotes.service';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly quotes: QuotesService,
  ) {}

  async list(search?: string, status?: string) {
    const where: Prisma.InvoiceWhereInput = {};
    if (status && (Object.values(InvoiceStatus) as string[]).includes(status)) where.status = status as InvoiceStatus;
    if (search) {
      where.OR = [
        { number: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { quote: { number: { contains: search, mode: 'insensitive' } } },
      ];
    }
    const invoices = await this.prisma.invoice.findMany({ where, orderBy: { issuedAt: 'desc' } });
    const sums = await this.prisma.payment.groupBy({
      by: ['invoiceId'],
      where: { invoiceId: { in: invoices.map((i) => i.id) } },
      _sum: { amountCents: true },
    });
    const paid = new Map(sums.map((s) => [s.invoiceId, s._sum.amountCents ?? 0n]));
    return invoices.map((i) => invoiceSummaryDto(i, paid.get(i.id) ?? 0n));
  }

  async get(id: string) {
    const inv = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        lines: { orderBy: { position: 'asc' } },
        payments: { orderBy: [{ paidOn: 'asc' }, { createdAt: 'asc' }] },
        quote: { select: { id: true, number: true, acceptedAt: true } },
        customer: true,
      },
    });
    if (!inv) throw AppError.notFound('Invoice');
    const paidCents = inv.payments.reduce((s, p) => s + p.amountCents, 0n);
    return {
      ...invoiceSummaryDto(inv, paidCents),
      quote: inv.quote,
      customer: { id: inv.customer.id, name: inv.customerName, email: inv.customer.email, address: inv.customer.address },
      lines: inv.lines.map(quoteLineDto),
      payments: inv.payments.map(paymentDto),
    };
  }

  /**
   * Converts an ACCEPTED quote into exactly one invoice.
   *
   * Concurrency: the quote row is locked with SELECT ... FOR UPDATE, so a second concurrent request
   * waits, then sees the committed invoice and is refused with ALREADY_INVOICED. The unique index on
   * Invoice.quoteId is a second, independent guard. A refused request commits nothing (no invoice,
   * no lines, no counter increment) because its transaction rolls back.
   */
  async convertQuote(quoteId: string, user: AuthUser) {
    try {
      const invoiceId = await this.quotes.guarded(quoteId, 'invoice', user, async (tx) => {
        await this.lockAcceptedQuote(tx, quoteId);
        await this.demoDelay();

        const quote = await tx.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { customer: true } });
        const snap = quote.acceptedSnapshot as unknown as AcceptedSnapshot | null;
        if (!snap) throw new AppError(409, 'INVALID_STATE', 'Accepted quote has no pricing snapshot');
        this.verifySnapshot(snap);

        const issuedAt = new Date();
        const number = await this.nextInvoiceNumber(tx, issuedAt.getUTCFullYear());
        // Lines and totals are copied from the immutable acceptance snapshot, never from the product catalogue.
        const invoice = await tx.invoice.create({
          data: {
            number,
            quoteId,
            customerId: quote.customerId,
            customerName: snap.customer.name,
            currency: snap.currency,
            taxRateBps: snap.taxRateBps,
            subtotalCents: BigInt(snap.subtotalCents),
            discountCents: BigInt(snap.discountCents),
            taxableCents: BigInt(snap.taxableCents),
            taxCents: BigInt(snap.taxCents),
            totalCents: BigInt(snap.totalCents),
            issuedAt,
            issuedById: user.id,
            lines: {
              create: snap.lines.map((l) => ({
                position: l.position,
                description: l.description,
                quantityHundredths: BigInt(l.quantityHundredths),
                unitPriceCents: BigInt(l.unitPriceCents),
                discountCents: BigInt(l.discountCents),
                lineTotalCents: BigInt(l.lineTotalCents),
              })),
            },
          },
        });
        await this.quotes.event(tx, quoteId, 'CONVERTED', user, `Converted to invoice ${number}`);
        return invoice.id;
      });
      return this.get(invoiceId);
    } catch (e) {
      // Backstop: if two transactions ever got past the lock, the unique index rejects the second insert.
      if (isUniqueViolation(e, 'quoteId')) throw await this.alreadyInvoiced(quoteId);
      throw e;
    }
  }

  async recordPayment(invoiceId: string, input: PaymentInput, user: AuthUser) {
    const amountCents = parseMoney(input.amount);
    const paidOn = parseDate(input.paidOn);
    try {
      await this.prisma.$transaction(async (tx) => {
        // Lock the invoice so concurrent payments are serialised and the balance check is exact.
        const rows = await tx.$queryRaw<{ id: string; totalCents: bigint; issuedAt: Date }[]>`
          SELECT "id", "totalCents", "issuedAt" FROM "Invoice" WHERE "id" = ${invoiceId}::uuid FOR UPDATE`;
        const inv = rows[0];
        if (!inv) throw AppError.notFound('Invoice');

        const agg = await tx.payment.aggregate({ where: { invoiceId }, _sum: { amountCents: true } });
        const paidCents = agg._sum.amountCents ?? 0n;
        const outstanding = inv.totalCents - paidCents;
        if (outstanding === 0n) {
          throw new AppError(409, 'OVERPAYMENT', 'Invoice is already fully paid; no further payments can be recorded.', {
            outstanding: formatMoney(outstanding),
          });
        }
        if (amountCents > outstanding) {
          throw new AppError(
            409,
            'OVERPAYMENT',
            `Payment of ${formatMoney(amountCents)} exceeds the outstanding balance of ${formatMoney(outstanding)}.`,
            { attempted: formatMoney(amountCents), outstanding: formatMoney(outstanding) },
          );
        }
        const issuedDay = new Date(Date.UTC(inv.issuedAt.getUTCFullYear(), inv.issuedAt.getUTCMonth(), inv.issuedAt.getUTCDate()));
        if (paidOn < issuedDay) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Payment date cannot be before the invoice issue date', [
            { field: 'paidOn', message: 'Payment date cannot be before the invoice issue date' },
          ]);
        }
        const dup = await tx.payment.findUnique({ where: { invoiceId_reference: { invoiceId, reference: input.reference } } });
        if (dup) throw duplicateReference(input.reference);

        await tx.payment.create({
          data: { invoiceId, amountCents, reference: input.reference, paidOn, recordedById: user.id },
        });
        const newPaid = paidCents + amountCents;
        await tx.invoice.update({
          where: { id: invoiceId },
          data: { status: newPaid === inv.totalCents ? 'PAID' : 'PARTIALLY_PAID' },
        });
      });
    } catch (e) {
      if (isUniqueViolation(e, 'reference')) throw duplicateReference(input.reference);
      throw e;
    }
    return this.get(invoiceId);
  }

  // ------------------------------------------------------------------ helpers

  private async lockAcceptedQuote(tx: Tx, quoteId: string) {
    await this.quotes.lock(tx, quoteId, 'invoice'); // 404 / INVALID_STATE
    const existing = await tx.invoice.findUnique({ where: { quoteId }, select: { id: true, number: true } });
    if (existing) {
      throw new AppError(409, 'ALREADY_INVOICED', `Quote has already been converted to invoice ${existing.number}.`, {
        invoiceId: existing.id,
        invoiceNumber: existing.number,
      });
    }
  }

  private async alreadyInvoiced(quoteId: string) {
    const existing = await this.prisma.invoice.findUnique({ where: { quoteId } });
    return new AppError(409, 'ALREADY_INVOICED', `Quote has already been converted to invoice ${existing?.number}.`, {
      invoiceId: existing?.id,
      invoiceNumber: existing?.number,
    });
  }

  /** Gapless yearly numbering: INV-2026-0001. The counter row is locked by the upsert until commit. */
  private async nextInvoiceNumber(tx: Tx, year: number) {
    const rows = await tx.$queryRaw<{ lastValue: number }[]>`
      INSERT INTO "InvoiceCounter" ("year", "lastValue") VALUES (${year}, 1)
      ON CONFLICT ("year") DO UPDATE SET "lastValue" = "InvoiceCounter"."lastValue" + 1
      RETURNING "lastValue"`;
    return `INV-${year}-${String(rows[0].lastValue).padStart(4, '0')}`;
  }

  private verifySnapshot(snap: AcceptedSnapshot) {
    const totals = calculateTotals(
      snap.lines.map((l) => ({
        quantityHundredths: BigInt(l.quantityHundredths),
        unitPriceCents: BigInt(l.unitPriceCents),
        discountCents: BigInt(l.discountCents),
      })),
      BigInt(snap.discountCents),
      snap.taxRateBps,
    );
    if (totals.totalCents !== BigInt(snap.totalCents) || totals.taxCents !== BigInt(snap.taxCents)) {
      throw new AppError(409, 'CONFLICT', 'Accepted snapshot is inconsistent; conversion refused.');
    }
  }

  /**
   * Demo/test hook: holds the quote lock for CONVERSION_DELAY_MS so that two concurrent conversion
   * requests deterministically overlap (the brief requires failure conditions to be reproducible).
   */
  private async demoDelay() {
    const ms = Number(process.env.CONVERSION_DELAY_MS ?? 0);
    if (ms > 0) await new Promise((r) => setTimeout(r, Math.min(ms, 5000)));
  }
}

function duplicateReference(reference: string) {
  return new AppError(409, 'DUPLICATE_REFERENCE', `A payment with reference "${reference}" is already recorded on this invoice.`);
}

function parseDate(s: string): Date {
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Payment date is not a valid calendar date', [{ field: 'paidOn', message: 'Invalid date' }]);
  }
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (d.getTime() > todayUtc + 24 * 3600 * 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Payment date cannot be in the future', [{ field: 'paidOn', message: 'Future date' }]);
  }
  return d;
}
