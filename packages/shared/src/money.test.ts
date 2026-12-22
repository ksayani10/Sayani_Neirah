import {
  calculateTotals,
  divRoundHalfUp,
  estimateFromStrings,
  formatMoney,
  parseMoney,
  parseQuantity,
  TAX_RATE_BPS,
} from './money';
import { canPerform, transitionError } from './lifecycle';
import { paymentInputSchema, quoteInputSchema } from './schemas';

const line = (q: string, p: string, d = '0') => ({
  quantityHundredths: parseQuantity(q),
  unitPriceCents: parseMoney(p),
  discountCents: parseMoney(d),
});

describe('money parsing and formatting', () => {
  it('parses to integer cents', () => {
    expect(parseMoney('100')).toBe(10000n);
    expect(parseMoney('100.5')).toBe(10050n);
    expect(parseMoney('0.07')).toBe(7n);
    expect(parseQuantity('2.25')).toBe(225n);
  });
  it.each(['-1', '1.234', 'abc', '1e3', '', ' '])('rejects %p', (v) => {
    expect(() => parseMoney(v)).toThrow();
  });
  it('formats with two decimals', () => {
    expect(formatMoney(26400n)).toBe('264.00');
    expect(formatMoney(5n)).toBe('0.05');
    expect(formatMoney(-150n)).toBe('-1.50');
  });
  it('rounds half up', () => {
    expect(divRoundHalfUp(5n, 10n)).toBe(1n);
    expect(divRoundHalfUp(4n, 10n)).toBe(0n);
    expect(divRoundHalfUp(15n, 10n)).toBe(2n);
  });
});

describe('calculateTotals', () => {
  it('matches the brief example: 2x100 + 1x50, discount 10 => 240 / 24 / 264', () => {
    const t = calculateTotals([line('2', '100.00'), line('1', '50.00')], parseMoney('10.00'));
    expect(t.taxRateBps).toBe(TAX_RATE_BPS);
    expect(formatMoney(t.subtotalCents)).toBe('250.00');
    expect(formatMoney(t.discountCents)).toBe('10.00');
    expect(formatMoney(t.taxableCents)).toBe('240.00');
    expect(formatMoney(t.taxCents)).toBe('24.00');
    expect(formatMoney(t.totalCents)).toBe('264.00');
  });

  it('applies discount before tax and rounds tax half up', () => {
    // 3 x 33.33 = 99.99, discount 0.04 => taxable 99.95, tax 9.995 -> 10.00 (half up)
    const t = calculateTotals([line('3', '33.33')], parseMoney('0.04'));
    expect(formatMoney(t.taxableCents)).toBe('99.95');
    expect(formatMoney(t.taxCents)).toBe('10.00');
    expect(formatMoney(t.totalCents)).toBe('109.95');
  });

  it('rounds fractional-quantity lines half up to cents', () => {
    // 1.5 x 0.15 = 0.225 -> 0.23
    const t = calculateTotals([line('1.5', '0.15')], 0n);
    expect(formatMoney(t.lines[0].grossCents)).toBe('0.23');
  });

  it('applies line discounts before the quote discount', () => {
    const t = calculateTotals([line('2', '100', '20'), line('1', '50')], parseMoney('10'));
    expect(formatMoney(t.subtotalCents)).toBe('230.00');
    expect(formatMoney(t.taxableCents)).toBe('220.00');
  });

  it('rejects zero quantity, over-discount and empty quotes', () => {
    expect(() => calculateTotals([line('0', '10')], 0n)).toThrow('Quantity must be greater than zero');
    expect(() => calculateTotals([line('1', '10', '11')], 0n)).toThrow('Line discount cannot exceed');
    expect(() => calculateTotals([line('1', '10')], 1001n)).toThrow('Discount cannot exceed the subtotal');
    expect(() => calculateTotals([], 0n)).toThrow('At least one line item');
  });

  it('is exact for large values (no floating point drift)', () => {
    // 999999.99 x 999999999.99 = 999999989990000.0001 -> rounds to ...000.00
    const t = calculateTotals([line('999999.99', '999999999.99')], 0n);
    expect(formatMoney(t.lines[0].grossCents)).toBe('999999989990000.00');
  });
});

describe('estimateFromStrings', () => {
  it('returns a user-facing error instead of throwing', () => {
    const r = estimateFromStrings([{ quantity: '-1', unitPrice: '10' }], '0');
    expect(r.ok).toBe(false);
  });
});

describe('lifecycle', () => {
  it('allows only the defined transitions', () => {
    expect(canPerform('send', 'DRAFT')).toBe(true);
    expect(canPerform('accept', 'DRAFT')).toBe(false);
    expect(canPerform('invoice', 'SENT')).toBe(false);
    expect(canPerform('edit', 'ACCEPTED')).toBe(false);
    expect(transitionError('accept', 'DRAFT')).toBe('Quote is DRAFT; only SENT quotes can be accepted.');
  });
});

describe('schemas', () => {
  const base = {
    customerId: '6f1c1b1e-1111-4111-8111-111111111111',
    lines: [{ description: 'x', quantity: '1', unitPrice: '1' }],
  };
  it('rejects negative values and zero quantity', () => {
    expect(quoteInputSchema.safeParse({ ...base, discount: '-1' }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...base, lines: [{ description: 'x', quantity: '0', unitPrice: '1' }] }).success).toBe(false);
    expect(quoteInputSchema.safeParse({ ...base, lines: [{ description: 'x', quantity: '1', unitPrice: '-5' }] }).success).toBe(false);
    expect(quoteInputSchema.safeParse(base).success).toBe(true);
  });
  it('rejects non-positive payments', () => {
    expect(paymentInputSchema.safeParse({ amount: '0', reference: 'r', paidOn: '2026-01-01' }).success).toBe(false);
    expect(paymentInputSchema.safeParse({ amount: '-5', reference: 'r', paidOn: '2026-01-01' }).success).toBe(false);
  });
});
