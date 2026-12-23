import type { PrismaClient } from '@prisma/client';
import { paymentInputSchema } from '@qi/shared';
import { Router } from 'express';
import type { InvoicesService } from '../invoices/invoices.service';
import { currentUser, requireRole } from '../middleware/auth';
import { asyncHandler, validateBody, validateIdParam } from '../middleware/validate';

const query = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function invoiceRoutes(prisma: PrismaClient, invoices: InvoicesService) {
  const router = Router();
  router.param('id', (req, res, next) => validateIdParam(req, res, next));

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await invoices.list(query(req.query.search), query(req.query.status)));
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      res.json(await invoices.get(req.params.id));
    }),
  );

  router.post(
    '/:id/payments',
    requireRole(prisma, ['FINANCE']),
    validateBody(paymentInputSchema),
    asyncHandler(async (req, res) => {
      res.status(201).json(await invoices.recordPayment(req.params.id, req.body, currentUser(req)));
    }),
  );

  return router;
}
