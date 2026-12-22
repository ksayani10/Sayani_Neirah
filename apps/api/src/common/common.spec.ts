import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { paymentInputSchema } from '@qi/shared';
import { AllExceptionsFilter, AppError, isUniqueViolation } from './errors';
import { ZodPipe } from './zod.pipe';

function run(e: unknown) {
  let status = 0;
  let body: unknown;
  const res = { status: (s: number) => ((status = s), { json: (b: unknown) => (body = b) }) };
  const host = { switchToHttp: () => ({ getResponse: () => res }) };
  new AllExceptionsFilter().catch(e, host as never);
  return { status, body: body as { error: { code: string; message: string } } };
}

describe('AllExceptionsFilter', () => {
  it('serialises business errors with their code', () => {
    const r = run(new AppError(409, 'OVERPAYMENT', 'too much', { outstanding: '164.00' }));
    expect(r).toEqual({ status: 409, body: { error: { code: 'OVERPAYMENT', message: 'too much', details: { outstanding: '164.00' } } } });
  });
  it('maps framework HTTP errors to stable codes', () => {
    expect(run(new ForbiddenException()).body.error.code).toBe('FORBIDDEN_ROLE');
  });
  it('maps database immutability trigger errors to 409 IMMUTABLE', () => {
    const r = run(new Error('IMMUTABLE: InvoiceLine rows cannot be updated'));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('IMMUTABLE');
  });
  it('hides internal error details', () => {
    const r = run(new Error('connection string postgres://secret'));
    expect(r).toEqual({ status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } } });
  });
  it('detects unique violations by field', () => {
    const e = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x', meta: { target: ['quoteId'] } });
    expect(isUniqueViolation(e, 'quoteId')).toBe(true);
    expect(isUniqueViolation(e, 'reference')).toBe(false);
  });
});

describe('ZodPipe', () => {
  const pipe = new ZodPipe(paymentInputSchema);
  it('returns parsed data', () => {
    expect(pipe.transform({ amount: 10, reference: 'r', paidOn: '2026-01-01' })).toEqual({ amount: '10', reference: 'r', paidOn: '2026-01-01' });
  });
  it('throws a 400 VALIDATION_ERROR with field details', () => {
    try {
      pipe.transform({ amount: '-1', reference: '', paidOn: 'x' });
      fail('expected error');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).status).toBe(400);
      expect(((e as AppError).details as { field: string }[]).map((d) => d.field)).toEqual(
        expect.arrayContaining(['amount', 'reference', 'paidOn']),
      );
    }
  });
});
