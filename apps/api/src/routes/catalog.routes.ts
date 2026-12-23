import type { PrismaClient } from '@prisma/client';
import { customerInputSchema, DEFAULT_CURRENCY, parseMoney, productPriceSchema } from '@qi/shared';
import { Router } from 'express';
import { z } from 'zod';
import { customerDto, productDto } from '../common/serialize';
import { AppError } from '../errors';
import { requireRole } from '../middleware/auth';
import { asyncHandler, validateBody, validateIdParam } from '../middleware/validate';

export function customerRoutes(prisma: PrismaClient) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const customers = await prisma.customer.findMany({
        where: search ? { name: { contains: search, mode: 'insensitive' } } : undefined,
        orderBy: { name: 'asc' },
      });
      res.json(customers.map(customerDto));
    }),
  );

  router.post(
    '/',
    requireRole(prisma, ['SALES']),
    validateBody(customerInputSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof customerInputSchema>;
      const c = await prisma.customer.create({ data: { ...body, currency: body.currency ?? DEFAULT_CURRENCY } });
      res.status(201).json(customerDto(c));
    }),
  );

  return router;
}

export function productRoutes(prisma: PrismaClient) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      res.json((await prisma.product.findMany({ orderBy: { sku: 'asc' } })).map(productDto));
    }),
  );

  /** Catalogue price change. Has no effect on accepted quotes or issued invoices (they hold snapshots). */
  router.patch(
    '/:id',
    validateIdParam,
    requireRole(prisma, ['ADMIN']),
    validateBody(productPriceSchema),
    asyncHandler(async (req, res) => {
      const { id } = req.params;
      const exists = await prisma.product.findUnique({ where: { id } });
      if (!exists) throw AppError.notFound('Product');
      const p = await prisma.product.update({ where: { id }, data: { unitPriceCents: parseMoney(req.body.unitPrice) } });
      res.json(productDto(p));
    }),
  );

  return router;
}
