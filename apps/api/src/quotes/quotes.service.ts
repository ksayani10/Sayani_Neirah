import { Injectable } from '@nestjs/common';
import { Prisma, QuoteEventType, QuoteStatus } from '@prisma/client';
import {
  calculateTotals,
  CalculationError,
  DEFAULT_CURRENCY,
  formatMoney as fmt,
  parseMoney,
  parseQuantity,
  QuoteAction,
  QuoteInput,
  QuoteUpdateInput,
  TAX_RATE_BPS,
  transitionError,
} from '@qi/shared';
import type { AuthUser } from '../auth/auth';
import { AppError } from '../common/errors';
import { quoteDetailDto, quoteSummaryDto } from '../common/serialize';
import { PrismaService, Tx } from '../prisma.service';

/** Shape of Quote.acceptedSnapshot. Amounts are cent strings so JSON round-trips exactly. */
export interface AcceptedSnapshot {
  capturedAt: string;
  currency: string;
  customer: { id: string; name: string };
  taxRateBps: number;
  lines: {
    position: number;
    productId: string | null;
    description: string;
    quantityHundredths: string;
    unitPriceCents: string;
    discountCents: string;
    lineTotalCents: string;
  }[];
  subtotalCents: string;
  discountCents: string;
  taxableCents: string;
  taxCents: string;
  totalCents: string;
}

const DETAIL_INCLUDE = {
  customer: true,
  lines: true,
  events: true,
  invoice: { select: { id: true, number: true } },
} satisfies Prisma.QuoteInclude;

@Injectable()
export class QuotesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(search?: string, status?: string) {
    const where: Prisma.QuoteWhereInput = {};
    if (status && (Object.values(QuoteStatus) as string[]).includes(status)) where.status = status as QuoteStatus;
    if (search) {
      where.OR = [
        { number: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }
    const quotes = await this.prisma.quote.findMany({
      where,
      include: { customer: true, invoice: { select: { id: true, number: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return quotes.map(quoteSummaryDto);
  }

  async get(id: string) {
    const q = await this.prisma.quote.findUnique({ where: { id }, include: DETAIL_INCLUDE });
    if (!q) throw AppError.notFound('Quote');
    return quoteDetailDto(q);
  }

  async create(input: QuoteInput, user: AuthUser) {
    const id = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!customer) throw new AppError(400, 'VALIDATION_ERROR', 'Customer not found', [{ field: 'customerId', message: 'Customer not found' }]);
      const { totals, lines } = await this.price(tx, input);
      const counter = await tx.quoteCounter.upsert({
        where: { id: 1 },
        create: { id: 1, lastValue: 1 },
        update: { lastValue: { increment: 1 } },
      });
      const quote = await tx.quote.create({
        data: {
          number: `Q-${String(counter.lastValue).padStart(6, '0')}`,
          customerId: customer.id,
          currency: input.currency ?? customer.currency ?? DEFAULT_CURRENCY,
          notes: input.notes ?? null,
          createdById: user.id,
          ...totals,
          lines: { create: lines },
        },
      });
      await this.event(tx, quote.id, 'CREATED', user, `Draft created, total ${quote.currency} ${fmt(quote.totalCents)}`);
      return quote.id;
    });
    return this.get(id);
  }

  async update(id: string, input: QuoteUpdateInput, user: AuthUser) {
    await this.guarded(id, 'edit', user, async (tx) => {
      const q = await this.lock(tx, id, 'edit');
      if (q.version !== input.version) {
        throw new AppError(409, 'STALE_VERSION', 'This quote was changed by someone else; reload and try again.', {
          currentVersion: q.version,
        });
      }
      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!customer) throw new AppError(400, 'VALIDATION_ERROR', 'Customer not found');
      const { totals, lines } = await this.price(tx, input);
      await tx.quoteLine.deleteMany({ where: { quoteId: id } });
      await tx.quote.update({
        where: { id },
        data: {
          customerId: customer.id,
          currency: input.currency ?? q.currency,
          notes: input.notes ?? null,
          ...totals,
          version: { increment: 1 },
          lines: { create: lines },
        },
      });
      await this.event(tx, id, 'UPDATED', user, `Draft updated, total ${q.currency} ${fmt(totals.totalCents)}`);
    });
    return this.get(id);
  }

  async send(id: string, user: AuthUser) {
    await this.guarded(id, 'send', user, async (tx) => {
      await this.lock(tx, id, 'send');
      const sentAt = new Date();
      await tx.quote.update({ where: { id }, data: { status: 'SENT', sentAt, version: { increment: 1 } } });
      await this.event(tx, id, 'SENT', user, `Sent to customer at ${sentAt.toISOString()}; lines locked`);
    });
    return this.get(id);
  }

  /** Controlled edit of a sent quote: returns it to DRAFT and records who did it and why. */
  async revise(id: string, user: AuthUser, reason?: string) {
    await this.guarded(id, 'revise', user, async (tx) => {
      await this.lock(tx, id, 'revise');
      await tx.quote.update({ where: { id }, data: { status: 'DRAFT', sentAt: null, version: { increment: 1 } } });
      await this.event(tx, id, 'REVISED', user, `Returned to draft for revision${reason ? `: ${reason}` : ''}`);
    });
    return this.get(id);
  }

  async accept(id: string, user: AuthUser) {
    await this.guarded(id, 'accept', user, async (tx) => {
      await this.lock(tx, id, 'accept');
      const q = await tx.quote.findUniqueOrThrow({ where: { id }, include: { lines: true, customer: true } });
      const lines = [...q.lines].sort((a, b) => a.position - b.position);

      // Re-derive totals from the stored lines; the snapshot must be internally consistent.
      const totals = calculateTotals(
        lines.map((l) => ({
          quantityHundredths: l.quantityHundredths,
          unitPriceCents: l.unitPriceCents,
          discountCents: l.discountCents,
        })),
        q.quoteDiscountCents,
        q.taxRateBps,
      );
      if (totals.totalCents !== q.totalCents) {
        throw new AppError(409, 'CONFLICT', 'Stored totals do not match the lines; edit and resave the quote.');
      }
      const acceptedAt = new Date();
      const snapshot: AcceptedSnapshot = {
        capturedAt: acceptedAt.toISOString(),
        currency: q.currency,
        customer: { id: q.customer.id, name: q.customer.name },
        taxRateBps: q.taxRateBps,
        lines: lines.map((l, i) => ({
          position: l.position,
          productId: l.productId,
          description: l.description,
          quantityHundredths: l.quantityHundredths.toString(),
          unitPriceCents: l.unitPriceCents.toString(),
          discountCents: l.discountCents.toString(),
          lineTotalCents: totals.lines[i].totalCents.toString(),
        })),
        subtotalCents: totals.subtotalCents.toString(),
        discountCents: totals.discountCents.toString(),
        taxableCents: totals.taxableCents.toString(),
        taxCents: totals.taxCents.toString(),
        totalCents: totals.totalCents.toString(),
      };
      await tx.quote.update({
        where: { id },
        data: {
          status: 'ACCEPTED',
          acceptedAt,
          acceptedSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      await this.event(tx, id, 'ACCEPTED', user, `Accepted; pricing snapshot captured (total ${q.currency} ${fmt(totals.totalCents)})`);
    });
    return this.get(id);
  }

  async reject(id: string, reason: string, user: AuthUser) {
    await this.guarded(id, 'reject', user, async (tx) => {
      await this.lock(tx, id, 'reject');
      await tx.quote.update({
        where: { id },
        data: { status: 'REJECTED', rejectedAt: new Date(), rejectionReason: reason, version: { increment: 1 } },
      });
      await this.event(tx, id, 'REJECTED', user, `Rejected by customer: ${reason}`);
    });
    return this.get(id);
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Runs a state-changing operation in a transaction. If it is refused with a 409 business error,
   * the refusal is written to the quote history in a separate transaction (the main one rolled back),
   * so users can see why an action was rejected.
   */
  async guarded<T>(id: string, action: QuoteAction, user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(fn, { timeout: 15000 });
    } catch (e) {
      if (e instanceof AppError && e.status === 409) await this.recordRejected(id, action, user, e.message);
      throw e;
    }
  }

  async recordRejected(quoteId: string, action: string, user: AuthUser, message: string) {
    await this.prisma.quoteEvent
      .create({ data: { quoteId, type: 'ACTION_REJECTED', action, actorId: user.id, actorName: user.name, message } })
      .catch(() => undefined);
  }

  /** Row-locks the quote (SELECT ... FOR UPDATE) and checks the action is allowed in its current state. */
  async lock(tx: Tx, id: string, action: QuoteAction) {
    const rows = await tx.$queryRaw<{ id: string; status: QuoteStatus; version: number; currency: string }[]>`
      SELECT "id", "status", "version", "currency" FROM "Quote" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const q = rows[0];
    if (!q) throw AppError.notFound('Quote');
    const err = transitionError(action, q.status);
    if (err) throw new AppError(409, 'INVALID_STATE', err, { status: q.status, action });
    return q;
  }

  async event(tx: Tx, quoteId: string, type: QuoteEventType, user: AuthUser, message: string) {
    await tx.quoteEvent.create({ data: { quoteId, type, actorId: user.id, actorName: user.name, message } });
  }

  /** Server-side pricing: client-supplied totals are never trusted. */
  private async price(tx: Tx, input: QuoteInput) {
    const productIds = input.lines.map((l) => l.productId).filter((x): x is string => !!x);
    if (productIds.length) {
      const found = await tx.product.count({ where: { id: { in: productIds } } });
      if (found !== new Set(productIds).size) throw new AppError(400, 'VALIDATION_ERROR', 'Unknown product on a line');
    }
    const parsed = input.lines.map((l) => ({
      quantityHundredths: parseQuantity(l.quantity),
      unitPriceCents: parseMoney(l.unitPrice),
      discountCents: parseMoney(l.discount ?? '0'),
    }));
    let totals;
    try {
      totals = calculateTotals(parsed, parseMoney(input.discount ?? '0'), TAX_RATE_BPS);
    } catch (e) {
      if (e instanceof CalculationError) {
        throw new AppError(400, 'VALIDATION_ERROR', e.message, [{ field: e.field, message: e.message }]);
      }
      throw e;
    }
    return {
      totals: {
        quoteDiscountCents: totals.discountCents,
        taxRateBps: totals.taxRateBps,
        subtotalCents: totals.subtotalCents,
        taxableCents: totals.taxableCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
      },
      lines: input.lines.map((l, i) => ({
        position: i + 1,
        productId: l.productId ?? null,
        description: l.description,
        quantityHundredths: totals.lines[i].quantityHundredths,
        unitPriceCents: totals.lines[i].unitPriceCents,
        discountCents: totals.lines[i].discountCents,
        lineTotalCents: totals.lines[i].totalCents,
      })),
    };
  }
}
