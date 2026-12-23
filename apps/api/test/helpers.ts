import type { PrismaClient } from '@prisma/client';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app';
import { createPrisma } from '../src/db';
import { DEMO_PASSWORD, seedDemo } from '../src/seed/seed';

export type RoleName = 'sales' | 'approver' | 'finance' | 'admin';

export interface Ctx {
  app: Express;
  prisma: PrismaClient;
  tokens: Record<RoleName, string>;
  http: () => ReturnType<typeof request>;
}

export async function bootstrap(): Promise<Ctx> {
  if (!process.env.DATABASE_URL?.includes('quotes_test')) {
    throw new Error('E2E tests must run against the test database (use npm run test:e2e)');
  }
  const prisma = createPrisma();
  const app = createApp(prisma);
  const ctx: Ctx = { app, prisma, tokens: {} as Ctx['tokens'], http: () => request(app) };
  return ctx;
}

export async function shutdown(ctx: Ctx) {
  await ctx.prisma.$disconnect();
}

/** Restores the deterministic seed and logs in every role. */
export async function resetAndLogin(ctx: Ctx) {
  await seedDemo(ctx.prisma);
  for (const role of ['sales', 'approver', 'finance', 'admin'] as RoleName[]) {
    const res = await ctx.http().post('/auth/login').send({ email: `${role}@demo.test`, password: DEMO_PASSWORD }).expect(200);
    ctx.tokens[role] = res.body.token;
  }
}

export const auth = (ctx: Ctx, role: RoleName) => ({ Authorization: `Bearer ${ctx.tokens[role]}` });

export async function quoteByNumber(ctx: Ctx, number: string) {
  return ctx.prisma.quote.findUniqueOrThrow({ where: { number } });
}

/** Snapshot of all money-bearing tables, used to assert that a refused request changed nothing. */
export async function dbState(ctx: Ctx) {
  const [invoices, invoiceLines, payments, counters, quotes] = await Promise.all([
    ctx.prisma.invoice.findMany({ orderBy: { number: 'asc' } }),
    ctx.prisma.invoiceLine.findMany({ orderBy: [{ invoiceId: 'asc' }, { position: 'asc' }] }),
    ctx.prisma.payment.findMany({ orderBy: { createdAt: 'asc' } }),
    ctx.prisma.invoiceCounter.findMany(),
    ctx.prisma.quote.findMany({ orderBy: { number: 'asc' }, include: { lines: { orderBy: { position: 'asc' } } } }),
  ]);
  return JSON.parse(JSON.stringify({ invoices, invoiceLines, payments, counters, quotes }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

export const today = () => new Date().toISOString().slice(0, 10);
