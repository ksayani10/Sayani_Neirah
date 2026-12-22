import { z } from 'zod';

const moneyString = (label: string) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => (typeof v === 'number' ? String(v) : v.trim()))
    .refine((v) => !v.startsWith('-'), `${label} cannot be negative`)
    .refine((v) => /^\d{1,9}(\.\d{1,2})?$/.test(v), `${label} must be a number with at most 2 decimals`);

const quantityString = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim()))
  .refine((v) => !v.startsWith('-'), 'Quantity cannot be negative')
  .refine((v) => /^\d{1,6}(\.\d{1,2})?$/.test(v), 'Quantity must be a number with at most 2 decimals')
  .refine((v) => Number(v) > 0, 'Quantity must be greater than zero');

export const ROLES = ['SALES', 'APPROVER', 'FINANCE', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const INVOICE_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'PAID'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const quoteLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  description: z.string().trim().min(1, 'Description is required').max(500),
  quantity: quantityString,
  unitPrice: moneyString('Unit price'),
  discount: moneyString('Line discount').optional().default('0'),
});

export const quoteInputSchema = z.object({
  customerId: z.string().uuid('Select a customer'),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  discount: moneyString('Discount').optional().default('0'),
  notes: z.string().max(2000).optional().nullable(),
  lines: z.array(quoteLineSchema).min(1, 'At least one line item is required').max(100),
});

export const quoteUpdateSchema = quoteInputSchema.extend({
  version: z.number().int().nonnegative(),
});

export const rejectQuoteSchema = z.object({
  reason: z.string().trim().min(3, 'A rejection reason is required').max(500),
});

export const paymentInputSchema = z.object({
  amount: moneyString('Payment amount').refine((v) => Number(v) > 0, 'Payment amount must be greater than zero'),
  reference: z.string().trim().min(1, 'Payment reference is required').max(100),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Payment date must be YYYY-MM-DD'),
});

export const customerInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().email().optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
});

export const productPriceSchema = z.object({
  unitPrice: moneyString('Unit price'),
});

export type QuoteInput = z.infer<typeof quoteInputSchema>;
export type QuoteUpdateInput = z.infer<typeof quoteUpdateSchema>;
export type PaymentInput = z.infer<typeof paymentInputSchema>;
