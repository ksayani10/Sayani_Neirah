/** Quote lifecycle, validation and immutability rules (brief sections 2.1, 2.2, 4). */
import { auth, bootstrap, Ctx, shutdown, dbState, quoteByNumber, resetAndLogin } from './helpers';

let ctx: Ctx;
let customerId: string;

const lines = [
  { description: 'Consulting hour', quantity: '2', unitPrice: '100.00' },
  { description: 'Setup fee', quantity: '1', unitPrice: '50.00' },
];

beforeAll(async () => {
  ctx = await bootstrap();
});
afterAll(async () => {
  await shutdown(ctx);
});
beforeEach(async () => {
  await resetAndLogin(ctx);
  customerId = (await ctx.prisma.customer.findFirstOrThrow()).id;
});

describe('happy path: Draft -> Sent -> Accepted -> Invoice', () => {
  it('records timestamps, snapshot and history at each step', async () => {
    const created = await ctx.http().post('/quotes').set(auth(ctx, 'sales')).send({ customerId, discount: '10', lines }).expect(201);
    const id = created.body.id;

    const edited = await ctx
      .http()
      .patch(`/quotes/${id}`)
      .set(auth(ctx, 'sales'))
      .send({ customerId, discount: '0', lines, version: created.body.version })
      .expect(200);
    expect(edited.body.total).toBe('275.00');

    const sent = await ctx.http().post(`/quotes/${id}/send`).set(auth(ctx, 'sales')).expect(200);
    expect(sent.body.status).toBe('SENT');
    expect(sent.body.sentAt).toBeTruthy();

    const accepted = await ctx.http().post(`/quotes/${id}/accept`).set(auth(ctx, 'approver')).expect(200);
    expect(accepted.body.status).toBe('ACCEPTED');
    expect(accepted.body.acceptedSnapshot.totalCents).toBe('27500');
    expect(accepted.body.acceptedSnapshot.lines).toHaveLength(2);

    const invoice = await ctx.http().post(`/quotes/${id}/invoice`).set(auth(ctx, 'finance')).expect(201);
    expect(invoice.body).toMatchObject({ status: 'ISSUED', total: '275.00', paid: '0.00', outstanding: '275.00' });

    const detail = await ctx.http().get(`/quotes/${id}`).set(auth(ctx, 'sales')).expect(200);
    expect(detail.body.history.map((h: { type: string }) => h.type)).toEqual(['CREATED', 'UPDATED', 'SENT', 'ACCEPTED', 'CONVERTED']);
    expect(detail.body.invoice.number).toBe(invoice.body.number);
  });

  it('a sent quote can be revised (returned to draft) in a controlled, logged way', async () => {
    const q = await quoteByNumber(ctx, 'Q-000005'); // SENT
    const res = await ctx.http().post(`/quotes/${q.id}/revise`).set(auth(ctx, 'sales')).send({ reason: 'Customer asked for extra hours' }).expect(200);
    expect(res.body.status).toBe('DRAFT');
    expect(res.body.history.at(-1)).toMatchObject({ type: 'REVISED', actor: 'Sam Sales' });
  });

  it('rejection requires a reason and is final', async () => {
    const q = await quoteByNumber(ctx, 'Q-000005');
    await ctx.http().post(`/quotes/${q.id}/reject`).set(auth(ctx, 'approver')).send({ reason: '' }).expect(400);
    const res = await ctx.http().post(`/quotes/${q.id}/reject`).set(auth(ctx, 'approver')).send({ reason: 'Too expensive' }).expect(200);
    expect(res.body).toMatchObject({ status: 'REJECTED', rejectionReason: 'Too expensive' });
    await ctx.http().post(`/quotes/${q.id}/accept`).set(auth(ctx, 'approver')).expect(409);
  });
});

describe('invalid transitions are refused with a reason, recorded in history, and change nothing', () => {
  it.each([
    ['accept a DRAFT quote', 'Q-000004', 'accept', 'approver', 'Quote is DRAFT; only SENT quotes can be accepted.'],
    ['convert a SENT quote', 'Q-000005', 'invoice', 'finance', 'Quote is SENT; only ACCEPTED quotes can be converted to an invoice.'],
    ['convert a REJECTED quote', 'Q-000006', 'invoice', 'finance', 'Quote is REJECTED; only ACCEPTED quotes can be converted to an invoice.'],
    ['send an ACCEPTED quote', 'Q-000003', 'send', 'sales', 'Quote is ACCEPTED; only DRAFT quotes can be sent.'],
    ['accept an ACCEPTED quote', 'Q-000003', 'accept', 'approver', 'Quote is ACCEPTED; only SENT quotes can be accepted.'],
  ] as const)('%s', async (_label, number, action, role, message) => {
    const q = await quoteByNumber(ctx, number);
    const before = await dbState(ctx);
    const res = await ctx.http().post(`/quotes/${q.id}/${action}`).set(auth(ctx, role)).expect(409);
    expect(res.body.error).toMatchObject({ code: 'INVALID_STATE', message });
    expect(await dbState(ctx)).toEqual(before);
    const detail = await ctx.http().get(`/quotes/${q.id}`).set(auth(ctx, role)).expect(200);
    expect(detail.body.history.at(-1)).toMatchObject({ type: 'ACTION_REJECTED', action, message });
  });

  it.each(['Q-000005', 'Q-000003'])('editing a non-draft quote (%s) is refused', async (number) => {
    const q = await quoteByNumber(ctx, number);
    const before = await dbState(ctx);
    const res = await ctx
      .http()
      .patch(`/quotes/${q.id}`)
      .set(auth(ctx, 'sales'))
      .send({ customerId, lines, version: q.version })
      .expect(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect(await dbState(ctx)).toEqual(before);
  });

  it('a stale version is refused (optimistic concurrency on draft edits)', async () => {
    const q = await quoteByNumber(ctx, 'Q-000004');
    const res = await ctx
      .http()
      .patch(`/quotes/${q.id}`)
      .set(auth(ctx, 'sales'))
      .send({ customerId, lines, version: q.version + 5 })
      .expect(409);
    expect(res.body.error.code).toBe('STALE_VERSION');
  });

  it('only APPROVER can accept; SALES cannot accept its own quote', async () => {
    const q = await quoteByNumber(ctx, 'Q-000005');
    await ctx.http().post(`/quotes/${q.id}/accept`).set(auth(ctx, 'sales')).expect(403);
    expect((await quoteByNumber(ctx, 'Q-000005')).status).toBe('SENT');
  });
});

describe('quote validation', () => {
  it.each([
    ['negative quantity', { lines: [{ description: 'x', quantity: '-1', unitPrice: '10' }] }],
    ['zero quantity', { lines: [{ description: 'x', quantity: '0', unitPrice: '10' }] }],
    ['negative price', { lines: [{ description: 'x', quantity: '1', unitPrice: '-10' }] }],
    ['three decimals', { lines: [{ description: 'x', quantity: '1', unitPrice: '10.001' }] }],
    ['negative discount', { discount: '-1', lines }],
    ['discount above subtotal', { discount: '250.01', lines }],
    ['line discount above line amount', { lines: [{ description: 'x', quantity: '1', unitPrice: '10', discount: '10.01' }] }],
    ['no lines', { lines: [] }],
    ['missing description', { lines: [{ description: ' ', quantity: '1', unitPrice: '10' }] }],
  ])('rejects %s with 400 and writes nothing', async (_label, patch) => {
    const before = await dbState(ctx);
    const res = await ctx.http().post('/quotes').set(auth(ctx, 'sales')).send({ customerId, ...patch }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBeTruthy();
    expect(await dbState(ctx)).toEqual(before);
  });

  it('only SALES can create quotes', async () => {
    await ctx.http().post('/quotes').set(auth(ctx, 'finance')).send({ customerId, lines }).expect(403);
  });
});

describe('database-level immutability (defence in depth)', () => {
  it('issued invoice lines cannot be updated directly', async () => {
    const line = await ctx.prisma.invoiceLine.findFirstOrThrow();
    await expect(ctx.prisma.invoiceLine.update({ where: { id: line.id }, data: { unitPriceCents: 1n } })).rejects.toThrow(/IMMUTABLE/);
  });

  it('invoice amounts cannot be updated directly', async () => {
    const inv = await ctx.prisma.invoice.findFirstOrThrow();
    await expect(ctx.prisma.invoice.update({ where: { id: inv.id }, data: { totalCents: 1n } })).rejects.toThrow(/IMMUTABLE/);
  });

  it('payments cannot be edited or deleted', async () => {
    const p = await ctx.prisma.payment.findFirstOrThrow();
    await expect(ctx.prisma.payment.update({ where: { id: p.id }, data: { amountCents: 1n } })).rejects.toThrow(/IMMUTABLE/);
    await expect(ctx.prisma.payment.delete({ where: { id: p.id } })).rejects.toThrow(/IMMUTABLE/);
  });

  it('accepted quotes and their lines cannot be changed', async () => {
    const q = await quoteByNumber(ctx, 'Q-000003');
    await expect(ctx.prisma.quote.update({ where: { id: q.id }, data: { totalCents: 1n } })).rejects.toThrow(/IMMUTABLE/);
    const line = await ctx.prisma.quoteLine.findFirstOrThrow({ where: { quoteId: q.id } });
    await expect(ctx.prisma.quoteLine.update({ where: { id: line.id }, data: { unitPriceCents: 1n } })).rejects.toThrow(/IMMUTABLE/);
  });
});

describe('search', () => {
  it('filters quotes and invoices by customer name and status', async () => {
    const q = await ctx.http().get('/quotes?search=initech&status=ACCEPTED').set(auth(ctx, 'sales')).expect(200);
    expect(q.body.map((x: { number: string }) => x.number)).toEqual(['Q-000003']);
    const inv = await ctx.http().get('/invoices?status=PAID').set(auth(ctx, 'finance')).expect(200);
    expect(inv.body).toHaveLength(1);
    expect(inv.body[0]).toMatchObject({ total: '869.00', paid: '869.00', outstanding: '0.00' });
  });
});
