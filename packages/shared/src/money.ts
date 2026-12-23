/**
 * Monetary arithmetic in integer minor units (cents).
 *
 * Calculation order (see docs/calculation.md):
 *   1. lineGross  = round_half_up(quantity x unitPrice)
 *   2. lineNet    = lineGross - lineDiscount
 *   3. subtotal   = sum(lineNet)
 *   4. taxable    = subtotal - quoteDiscount
 *   5. tax        = round_half_up(taxable x taxRate)
 *   6. total      = taxable + tax
 *
 * Quantities carry at most 2 decimals and are handled as integer hundredths,
 * so every intermediate value is an exact integer (BigInt) until the single
 * rounding step on lines 1 and 5.
 */

/** FICTIONAL assessment tax rate: 10% expressed in basis points. Not a real tax rule. */
export const TAX_RATE_BPS = 1000;
export const DEFAULT_CURRENCY = 'USD';

const MONEY_RE = /^\d{1,9}(\.\d{1,2})?$/;
const QTY_RE = /^\d{1,6}(\.\d{1,2})?$/;

export class MoneyFormatError extends Error {}

function toScaled(value: string | number, re: RegExp, label: string): bigint {
  const s = typeof value === 'number' ? String(value) : value.trim();
  if (!re.test(s)) throw new MoneyFormatError(`${label} must be a non-negative number with at most 2 decimals`);
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
}

/** "100.5" -> 10050n. Rejects negatives, exponent notation and more than 2 decimals. */
export function parseMoney(value: string | number, label = 'Amount'): bigint {
  return toScaled(value, MONEY_RE, label);
}

/** "2.5" -> 250n (hundredths of a unit). */
export function parseQuantity(value: string | number, label = 'Quantity'): bigint {
  return toScaled(value, QTY_RE, label);
}

/** Integer division rounding half away from zero (inputs are non-negative here). */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error('denominator must be positive');
  const sign = numerator < 0n ? -1n : 1n;
  const n = numerator < 0n ? -numerator : numerator;
  return sign * ((n * 2n + denominator) / (denominator * 2n));
}

/** 26400n -> "264.00" */
export function formatMoney(cents: bigint | number): string {
  const c = BigInt(cents);
  const neg = c < 0n;
  const abs = neg ? -c : c;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole.toString()}.${frac}`;
}

/** 250n hundredths -> "2.50" */
export const formatQuantity = formatMoney;

export interface LineInput {
  quantityHundredths: bigint;
  unitPriceCents: bigint;
  discountCents: bigint;
}

export interface LineResult extends LineInput {
  grossCents: bigint;
  totalCents: bigint;
}

export interface QuoteTotals {
  lines: LineResult[];
  subtotalCents: bigint;
  discountCents: bigint;
  taxableCents: bigint;
  taxRateBps: number;
  taxCents: bigint;
  totalCents: bigint;
}

export class CalculationError extends Error {
  constructor(message: string, public readonly field?: string) {
    super(message);
  }
}

export function calculateLine(line: LineInput, index = 0): LineResult {
  if (line.quantityHundredths <= 0n) throw new CalculationError('Quantity must be greater than zero', `lines.${index}.quantity`);
  if (line.unitPriceCents < 0n) throw new CalculationError('Unit price cannot be negative', `lines.${index}.unitPrice`);
  if (line.discountCents < 0n) throw new CalculationError('Discount cannot be negative', `lines.${index}.discount`);
  const grossCents = divRoundHalfUp(line.quantityHundredths * line.unitPriceCents, 100n);
  if (line.discountCents > grossCents) {
    throw new CalculationError('Line discount cannot exceed the line amount', `lines.${index}.discount`);
  }
  return { ...line, grossCents, totalCents: grossCents - line.discountCents };
}

export function calculateTotals(lines: LineInput[], quoteDiscountCents: bigint, taxRateBps = TAX_RATE_BPS): QuoteTotals {
  if (lines.length === 0) throw new CalculationError('At least one line item is required', 'lines');
  if (quoteDiscountCents < 0n) throw new CalculationError('Discount cannot be negative', 'discount');
  const results = lines.map((l, i) => calculateLine(l, i));
  const subtotalCents = results.reduce((sum, l) => sum + l.totalCents, 0n);
  if (quoteDiscountCents > subtotalCents) {
    throw new CalculationError('Discount cannot exceed the subtotal', 'discount');
  }
  const taxableCents = subtotalCents - quoteDiscountCents;
  const taxCents = divRoundHalfUp(taxableCents * BigInt(taxRateBps), 10000n);
  return {
    lines: results,
    subtotalCents,
    discountCents: quoteDiscountCents,
    taxableCents,
    taxRateBps,
    taxCents,
    totalCents: taxableCents + taxCents,
  };
}

/** Convenience for UIs: calculate from the string form fields; never throws. */
export function estimateFromStrings(
  lines: { quantity: string; unitPrice: string; discount?: string }[],
  discount: string,
): { ok: true; totals: QuoteTotals } | { ok: false; error: string; field?: string } {
  // Parse errors are reported against the field path the form uses (e.g. "lines.0.quantity").
  const field = <T>(path: string, fn: () => T): T => {
    try {
      return fn();
    } catch (e) {
      throw new CalculationError((e as Error).message, path);
    }
  };
  try {
    const parsed = lines.map((l, i) => ({
      quantityHundredths: field(`lines.${i}.quantity`, () => parseQuantity(l.quantity || '0', 'Quantity')),
      unitPriceCents: field(`lines.${i}.unitPrice`, () => parseMoney(l.unitPrice || '0', 'Unit price')),
      discountCents: field(`lines.${i}.discount`, () => parseMoney(l.discount || '0', 'Line discount')),
    }));
    return { ok: true, totals: calculateTotals(parsed, field('discount', () => parseMoney(discount || '0', 'Discount'))) };
  } catch (e) {
    return { ok: false, error: (e as Error).message, field: (e as CalculationError).field };
  }
}
