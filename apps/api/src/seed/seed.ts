import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import type { AuthUser } from '../auth/auth';
import { InvoicesService } from '../invoices/invoices.service';
import type { PrismaService } from '../prisma.service';
import { QuotesService } from '../quotes/quotes.service';

/** FICTIONAL demo password shared by all seeded users. Documented in README; local use only. */
export const DEMO_PASSWORD = 'Passw0rd!';

export const DEMO_USERS = [
  { email: 'sales@demo.test', name: 'Sam Sales', role: 'SALES' },
  { email: 'approver@demo.test', name: 'Avery Approver', role: 'APPROVER' },
  { email: 'finance@demo.test', name: 'Fran Finance', role: 'FINANCE' },
  { email: 'admin@demo.test', name: 'Ada Admin', role: 'ADMIN' },
] as const;

const today = () => new Date().toISOString().slice(0, 10);

/** Removes all data. TRUNCATE does not fire the row-level immutability triggers. */
export async function wipe(prisma: PrismaClient) {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "Payment", "InvoiceLine", "Invoice", "QuoteEvent", "QuoteLine", "Quote", "Product", "Customer", "User", "InvoiceCounter", "QuoteCounter" RESTART IDENTITY CASCADE',
  );
}

/**
 * Deterministic demo data, created through the real services so totals, snapshots and history
 * are produced exactly as in normal use.
 */
export async function seedDemo(prisma: PrismaClient) {
  await wipe(prisma);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users = {} as Record<(typeof DEMO_USERS)[number]['role'], AuthUser>;
  for (const u of DEMO_USERS) {
    const row = await prisma.user.create({ data: { ...u, passwordHash } });
    users[u.role] = { id: row.id, email: row.email, name: row.name, role: row.role };
  }

  const [acme, globex, initech] = await Promise.all(
    [
      { name: 'Acme Fictional Ltd', email: 'accounts@acme.example', address: '1 Example Street, Demo City' },
      { name: 'Globex Demo Co', email: 'ap@globex.example', address: '42 Sample Road, Testville' },
      { name: 'Initech Sample LLC', email: 'billing@initech.example', address: '7 Placeholder Ave, Mocktown' },
    ].map((c) => prisma.customer.create({ data: { ...c, currency: 'USD' } })),
  );

  const products = {
    consulting: await prisma.product.create({ data: { sku: 'CONS-HR', name: 'Consulting hour', unitPriceCents: 10000n } }),
    setup: await prisma.product.create({ data: { sku: 'SETUP', name: 'Setup fee', unitPriceCents: 5000n } }),
    support: await prisma.product.create({ data: { sku: 'SUPPORT-MO', name: 'Monthly support', unitPriceCents: 7500n } }),
    training: await prisma.product.create({ data: { sku: 'TRAIN-DAY', name: 'Training day', unitPriceCents: 64000n } }),
  };

  const quotes = new QuotesService(prisma as PrismaService);
  const invoices = new InvoicesService(prisma as PrismaService, quotes);
  const { SALES, APPROVER, FINANCE } = users;

  // Brief example: 2 x 100.00 + 1 x 50.00, discount 10.00 => 240.00 + 24.00 tax = 264.00
  const briefLines = [
    { productId: products.consulting.id, description: 'Consulting hour', quantity: '2', unitPrice: '100.00', discount: '0' },
    { productId: products.setup.id, description: 'Setup fee', quantity: '1', unitPrice: '50.00', discount: '0' },
  ];

  // 1) Partially paid invoice: 264.00, paid 100.00, outstanding 164.00
  const q1 = await quotes.create({ customerId: acme.id, discount: '10.00', lines: briefLines }, SALES);
  await quotes.send(q1.id, SALES);
  await quotes.accept(q1.id, APPROVER);
  const inv1 = await invoices.convertQuote(q1.id, FINANCE);
  await invoices.recordPayment(inv1.id, { amount: '100.00', reference: 'BANK-TRF-1001', paidOn: today() }, FINANCE);

  // 2) Fully paid invoice: 640 + 2 x 75 = 790.00, tax 79.00, total 869.00
  const q2 = await quotes.create(
    {
      customerId: globex.id,
      discount: '0',
      lines: [
        { productId: products.training.id, description: 'Training day', quantity: '1', unitPrice: '640.00', discount: '0' },
        { productId: products.support.id, description: 'Monthly support', quantity: '2', unitPrice: '75.00', discount: '0' },
      ],
    },
    SALES,
  );
  await quotes.send(q2.id, SALES);
  await quotes.accept(q2.id, APPROVER);
  const inv2 = await invoices.convertQuote(q2.id, FINANCE);
  await invoices.recordPayment(inv2.id, { amount: '500.00', reference: 'CARD-2001', paidOn: today() }, FINANCE);
  await invoices.recordPayment(inv2.id, { amount: '369.00', reference: 'CARD-2002', paidOn: today() }, FINANCE);

  // 3) Accepted but NOT converted: used live for the concurrent-conversion and price-change demo
  const q3 = await quotes.create({ customerId: initech.id, discount: '10.00', lines: briefLines, notes: 'Use for live conversion demo' }, SALES);
  await quotes.send(q3.id, SALES);
  await quotes.accept(q3.id, APPROVER);

  // 4) Draft, 5) Sent, 6) Rejected
  await quotes.create(
    {
      customerId: acme.id,
      discount: '0',
      lines: [{ productId: products.support.id, description: 'Monthly support', quantity: '3', unitPrice: '75.00', discount: '15.00' }],
    },
    SALES,
  );
  const q5 = await quotes.create(
    { customerId: globex.id, discount: '5.00', lines: [{ description: 'On-site workshop (custom)', quantity: '1.5', unitPrice: '333.33', discount: '0' }] },
    SALES,
  );
  await quotes.send(q5.id, SALES);
  const q6 = await quotes.create(
    { customerId: initech.id, discount: '0', lines: [{ productId: products.training.id, description: 'Training day', quantity: '2', unitPrice: '640.00', discount: '0' }] },
    SALES,
  );
  await quotes.send(q6.id, SALES);
  await quotes.reject(q6.id, 'Budget postponed to next quarter', APPROVER);

  return { users: DEMO_USERS.map((u) => u.email), quotes: 6, invoices: 2, demoQuote: q3.number };
}
