/**
 * Mandatory acceptance criteria (brief section 6) and the end-to-end demonstration (section 7).
 * Every mutation test asserts the HTTP response AND the persisted database state before/after.
 */
import { auth, bootstrap, Ctx, shutdown, dbState, quoteByNumber, resetAndLogin, today } from './helpers';

let ctx: Ctx;

beforeAll(async () => {
  ctx = await bootstrap();
});
afterAll(async () => {
  await shutdown(ctx);
});
beforeEach(async () => {
  delete process.env.CONVERSION_DELAY_MS;
  await resetAndLogin(ctx);
});

describe('AC-01 catalogue price change after acceptance does not change the invoice snapshot', () => {
  it('converts using the accepted snapshot, not the current catalogue price', async () => {
    const quote = await quoteByNumber(ctx, 'Q-000003'); // ACCEPTED, 2 x 100.00 + 1 x 50.00, discount 10.00
    const consulting = await ctx.prisma.product.findUniqueOrThrow({ where: { sku: 'CONS-HR' } });
    const existingInvoice = await ctx.prisma.invoice.findFirstOrThrow({ where: { number: { endsWith: '0001' } } });
    const existingBefore = await ctx.http().get(`/invoices/${existingInvoice.id}`).set(auth(ctx, 'finance')).expect(200);

    // Admin raises the catalogue price 100.00 -> 120.00 AFTER acceptance
    const priced = await ctx
      .http()
      .patch(`/products/${consulting.id}`)
      .set(auth(ctx, 'admin'))
      .send({ unitPrice: '120.00' })
      .expect(200);
    expect(priced.body.unitPrice).toBe('120.00');
    expect((await ctx.prisma.product.findUniqueOrThrow({ where: { id: consulting.id } })).unitPriceCents).toBe(12000n);

    const res = await ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'finance')).expect(201);
    expect(res.body.lines.map((l: { unitPrice: string }) => l.unitPrice)).toEqual(['100.00', '50.00']);
    expect(res.body).toMatchObject({ subtotal: '250.00', discount: '10.00', taxable: '240.00', tax: '24.00', total: '264.00' });

    // Persisted invoice lines hold the snapshot prices
    const lines = await ctx.prisma.invoiceLine.findMany({ where: { invoiceId: res.body.id }, orderBy: { position: 'asc' } });
    expect(lines.map((l) => l.unitPriceCents)).toEqual([10000n, 5000n]);

    // A further price change does not alter the new invoice or the previously issued one
    await ctx.http().patch(`/products/${consulting.id}`).set(auth(ctx, 'admin')).send({ unitPrice: '150.00' }).expect(200);
    const after = await ctx.http().get(`/invoices/${res.body.id}`).set(auth(ctx, 'finance')).expect(200);
    expect(after.body.total).toBe('264.00');
    const existingAfter = await ctx.http().get(`/invoices/${existingInvoice.id}`).set(auth(ctx, 'finance')).expect(200);
    expect(existingAfter.body).toEqual(existingBefore.body);
  });
});

describe('AC-02 two simultaneous conversion requests produce one invoice', () => {
  async function convertTwiceConcurrently(delayMs?: number) {
    if (delayMs) process.env.CONVERSION_DELAY_MS = String(delayMs);
    const quote = await quoteByNumber(ctx, 'Q-000003');
    const before = await dbState(ctx);

    // Two independent HTTP requests in flight at the same time
    const [a, b] = await Promise.all([
      ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'finance')),
      ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'finance')),
    ]);
    return { quote, before, responses: [a, b] };
  }

  it.each([
    ['with a 400 ms hold on the quote lock (deterministic overlap)', 400],
    ['without artificial delay', 0],
  ])('%s', async (_label, delay) => {
    const { quote, before, responses } = await convertTwiceConcurrently(delay);
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);

    const winner = responses.find((r) => r.status === 201)!;
    const loser = responses.find((r) => r.status === 409)!;
    expect(loser.body.error.code).toBe('ALREADY_INVOICED');
    expect(loser.body.error.details.invoiceNumber).toBe(winner.body.number);

    // Exactly one invoice for the quote; the refused request left no partial rows
    const invoices = await ctx.prisma.invoice.findMany({ where: { quoteId: quote.id } });
    expect(invoices).toHaveLength(1);
    const after = await dbState(ctx);
    expect(after.invoices).toHaveLength(before.invoices.length + 1);
    expect(after.invoiceLines).toHaveLength(before.invoiceLines.length + 2);
    expect(after.payments).toEqual(before.payments);
    // Counter advanced by exactly one (gapless numbering)
    const year = new Date().getUTCFullYear();
    const counterBefore = before.counters.find((c: { year: number }) => c.year === year).lastValue;
    const counterAfter = after.counters.find((c: { year: number }) => c.year === year).lastValue;
    expect(counterAfter).toBe(counterBefore + 1);
    expect(winner.body.number).toBe(`INV-${year}-${String(counterAfter).padStart(4, '0')}`);

    // The refusal is visible in the quote history with its reason
    const detail = await ctx.http().get(`/quotes/${quote.id}`).set(auth(ctx, 'finance')).expect(200);
    const rejected = detail.body.history.filter((h: { type: string }) => h.type === 'ACTION_REJECTED');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].message).toContain('already been converted');
  });

  it('a repeated (sequential) conversion is also refused and changes nothing', async () => {
    const quote = await quoteByNumber(ctx, 'Q-000003');
    const first = await ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'finance')).expect(201);
    const before = await dbState(ctx);
    const second = await ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'finance')).expect(409);
    expect(second.body.error).toMatchObject({ code: 'ALREADY_INVOICED', details: { invoiceId: first.body.id } });
    expect(await dbState(ctx)).toEqual(before);
  });

  it('the database unique index rejects a second invoice even if application checks were bypassed', async () => {
    const existing = await ctx.prisma.invoice.findFirstOrThrow();
    await expect(
      ctx.prisma.invoice.create({
        data: {
          ...existing,
          id: undefined,
          number: 'INV-MANUAL-1',
        },
      }),
    ).rejects.toThrow(/Unique constraint/);
  });
});

describe('AC-03 calculation matches documented example; overpayment is rejected', () => {
  it('computes 240.00 taxable, 24.00 tax, 264.00 total on the server, ignoring client totals', async () => {
    const customer = await ctx.prisma.customer.findFirstOrThrow({ where: { name: 'Acme Fictional Ltd' } });
    const res = await ctx
      .http()
      .post('/quotes')
      .set(auth(ctx, 'sales'))
      .send({
        customerId: customer.id,
        discount: '10.00',
        total: '1.00', // ignored: server recomputes
        lines: [
          { description: 'Consulting hour', quantity: '2', unitPrice: '100.00' },
          { description: 'Setup fee', quantity: '1', unitPrice: '50.00' },
        ],
      })
      .expect(201);
    expect(res.body).toMatchObject({
      status: 'DRAFT',
      subtotal: '250.00',
      discount: '10.00',
      taxable: '240.00',
      taxRatePercent: 10,
      tax: '24.00',
      total: '264.00',
    });
    const row = await ctx.prisma.quote.findUniqueOrThrow({ where: { id: res.body.id } });
    expect([row.taxableCents, row.taxCents, row.totalCents]).toEqual([24000n, 2400n, 26400n]);
  });

  it('rounds half up after discount: 3 x 33.33, discount 0.04 => tax 10.00, total 109.95', async () => {
    const customer = await ctx.prisma.customer.findFirstOrThrow();
    const res = await ctx
      .http()
      .post('/quotes')
      .set(auth(ctx, 'sales'))
      .send({ customerId: customer.id, discount: '0.04', lines: [{ description: 'x', quantity: '3', unitPrice: '33.33' }] })
      .expect(201);
    expect(res.body).toMatchObject({ subtotal: '99.99', taxable: '99.95', tax: '10.00', total: '109.95' });
  });

  it('seeded partial invoice: 264.00 total, 100.00 paid, 164.00 outstanding; 165.00 is rejected with no change', async () => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow({ where: { status: 'PARTIALLY_PAID' } });
    const detail = await ctx.http().get(`/invoices/${inv.id}`).set(auth(ctx, 'finance')).expect(200);
    expect(detail.body).toMatchObject({ total: '264.00', paid: '100.00', outstanding: '164.00', status: 'PARTIALLY_PAID' });

    const before = await dbState(ctx);
    const res = await ctx
      .http()
      .post(`/invoices/${inv.id}/payments`)
      .set(auth(ctx, 'finance'))
      .send({ amount: '165.00', reference: 'OVER-1', paidOn: today() })
      .expect(409);
    expect(res.body.error).toMatchObject({ code: 'OVERPAYMENT', details: { attempted: '165.00', outstanding: '164.00' } });
    expect(await dbState(ctx)).toEqual(before);
  });

  it('exact outstanding payment 164.00 marks the invoice PAID; any further payment is rejected', async () => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow({ where: { status: 'PARTIALLY_PAID' } });
    const res = await ctx
      .http()
      .post(`/invoices/${inv.id}/payments`)
      .set(auth(ctx, 'finance'))
      .send({ amount: '164.00', reference: 'FINAL-1', paidOn: today() })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'PAID', paid: '264.00', outstanding: '0.00' });
    expect(res.body.payments.map((p: { reference: string }) => p.reference)).toEqual(['BANK-TRF-1001', 'FINAL-1']);
    await ctx
      .http()
      .post(`/invoices/${inv.id}/payments`)
      .set(auth(ctx, 'finance'))
      .send({ amount: '0.01', reference: 'EXTRA', paidOn: today() })
      .expect(409);
  });

  it('two concurrent payments that together exceed the balance: one succeeds, one is rejected', async () => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow({ where: { status: 'PARTIALLY_PAID' } });
    const pay = (ref: string) =>
      ctx.http().post(`/invoices/${inv.id}/payments`).set(auth(ctx, 'finance')).send({ amount: '100.00', reference: ref, paidOn: today() });
    const [a, b] = await Promise.all([pay('CONC-A'), pay('CONC-B')]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const sum = await ctx.prisma.payment.aggregate({ where: { invoiceId: inv.id }, _sum: { amountCents: true } });
    expect(sum._sum.amountCents).toBe(20000n);
  });

  it.each([
    [{ amount: '0', reference: 'Z', paidOn: today() }, 400],
    [{ amount: '-5.00', reference: 'N', paidOn: today() }, 400],
    [{ amount: '1.001', reference: 'D', paidOn: today() }, 400],
    [{ amount: '10.00', reference: '', paidOn: today() }, 400],
    [{ amount: '10.00', reference: 'BAD-DATE', paidOn: '2026-02-30' }, 400],
    [{ amount: '10.00', reference: 'BANK-TRF-1001', paidOn: today() }, 409], // duplicate reference
  ])('rejects invalid payment %j with %i and writes nothing', async (body, status) => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow({ where: { status: 'PARTIALLY_PAID' } });
    const before = await dbState(ctx);
    await ctx.http().post(`/invoices/${inv.id}/payments`).set(auth(ctx, 'finance')).send(body).expect(status);
    expect(await dbState(ctx)).toEqual(before);
  });
});

describe('AC-04 a user without finance permission cannot record a payment', () => {
  it.each(['sales', 'approver', 'admin'] as const)('%s receives 403 and no payment is written', async (role) => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow({ where: { status: 'PARTIALLY_PAID' } });
    const before = await dbState(ctx);
    const res = await ctx
      .http()
      .post(`/invoices/${inv.id}/payments`)
      .set(auth(ctx, role))
      .send({ amount: '10.00', reference: `ROLE-${role}`, paidOn: today() })
      .expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ROLE');
    expect(await dbState(ctx)).toEqual(before);
  });

  it('an unauthenticated or forged-token request receives 401', async () => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow();
    const body = { amount: '10.00', reference: 'ANON', paidOn: today() };
    await ctx.http().post(`/invoices/${inv.id}/payments`).send(body).expect(401);
    await ctx.http().post(`/invoices/${inv.id}/payments`).set('Authorization', 'Bearer not-a-real-token').send(body).expect(401);
  });

  it('non-finance roles cannot convert quotes either; the denied attempt is recorded in history', async () => {
    const quote = await quoteByNumber(ctx, 'Q-000003');
    const before = await dbState(ctx);
    await ctx.http().post(`/quotes/${quote.id}/invoice`).set(auth(ctx, 'sales')).expect(403);
    expect(await dbState(ctx)).toEqual(before);
    const events = await ctx.prisma.quoteEvent.findMany({ where: { quoteId: quote.id, type: 'ACTION_REJECTED' } });
    expect(events[0].message).toContain('requires FINANCE');
  });
});
