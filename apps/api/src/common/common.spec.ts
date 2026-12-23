import { Prisma } from '@prisma/client';
import { paymentInputSchema } from '@qi/shared';
import { AppError, isUniqueViolation, toErrorResponse } from '../errors';
import { validateBody } from '../middleware/validate';

describe('toErrorResponse', () => {
  it('serialises business errors with their code', () => {
    expect(toErrorResponse(new AppError(409, 'OVERPAYMENT', 'too much', { outstanding: '164.00' }))).toEqual({
      status: 409,
      body: { code: 'OVERPAYMENT', message: 'too much', details: { outstanding: '164.00' } },
    });
  });
  it('maps database immutability trigger errors to 409 IMMUTABLE', () => {
    const r = toErrorResponse(new Error('IMMUTABLE: InvoiceLine rows cannot be updated'));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('IMMUTABLE');
  });
  it('hides internal error details', () => {
    expect(toErrorResponse(new Error('connection string postgres://secret'))).toEqual({
      status: 500,
      body: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' },
    });
  });
  it('detects unique violations by field', () => {
    const e = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x', meta: { target: ['quoteId'] } });
    expect(isUniqueViolation(e, 'quoteId')).toBe(true);
    expect(isUniqueViolation(e, 'reference')).toBe(false);
    expect(toErrorResponse(e).status).toBe(409);
  });
});

describe('validateBody middleware', () => {
  const run = (body: unknown) => {
    const req = { body } as { body: unknown };
    let passed: unknown = 'not called';
    validateBody(paymentInputSchema)(req as never, {} as never, (err?: unknown) => (passed = err));
    return { req, err: passed };
  };

  it('replaces the body with parsed data and calls next()', () => {
    const { req, err } = run({ amount: 10, reference: 'r', paidOn: '2026-01-01' });
    expect(err).toBeUndefined();
    expect(req.body).toEqual({ amount: '10', reference: 'r', paidOn: '2026-01-01' });
  });

  it('passes a 400 VALIDATION_ERROR with field details to next()', () => {
    const { err } = run({ amount: '-1', reference: '', paidOn: 'x' });
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).status).toBe(400);
    expect(((err as AppError).details as { field: string }[]).map((d) => d.field)).toEqual(
      expect.arrayContaining(['amount', 'reference', 'paidOn']),
    );
  });
});
