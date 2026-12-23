import type { PrismaClient } from '@prisma/client';
import { quoteInputSchema, quoteUpdateSchema, rejectQuoteSchema } from '@qi/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { InvoicesService } from '../invoices/invoices.service';
import { currentUser, requireRole } from '../middleware/auth';
import { asyncHandler, validateBody, validateIdParam } from '../middleware/validate';
import type { QuotesService } from '../quotes/quotes.service';

const reviseSchema = z.object({ reason: z.string().max(500).optional() });

const query = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

export function quoteRoutes(prisma: PrismaClient, quotes: QuotesService, invoices: InvoicesService) {
  const router = Router();
  router.param('id', (req, res, next) => validateIdParam(req, res, next));

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await quotes.list(query(req.query.search), query(req.query.status)));
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      res.json(await quotes.get(req.params.id));
    }),
  );

  router.post(
    '/',
    requireRole(prisma, ['SALES']),
    validateBody(quoteInputSchema),
    asyncHandler(async (req, res) => {
      res.status(201).json(await quotes.create(req.body, currentUser(req)));
    }),
  );

  router.patch(
    '/:id',
    requireRole(prisma, ['SALES'], 'edit'),
    validateBody(quoteUpdateSchema),
    asyncHandler(async (req, res) => {
      res.json(await quotes.update(req.params.id, req.body, currentUser(req)));
    }),
  );

  router.post(
    '/:id/send',
    requireRole(prisma, ['SALES'], 'send'),
    asyncHandler(async (req, res) => {
      res.json(await quotes.send(req.params.id, currentUser(req)));
    }),
  );

  router.post(
    '/:id/revise',
    requireRole(prisma, ['SALES'], 'revise'),
    validateBody(reviseSchema),
    asyncHandler(async (req, res) => {
      res.json(await quotes.revise(req.params.id, currentUser(req), req.body.reason));
    }),
  );

  router.post(
    '/:id/accept',
    requireRole(prisma, ['APPROVER'], 'accept'),
    asyncHandler(async (req, res) => {
      res.json(await quotes.accept(req.params.id, currentUser(req)));
    }),
  );

  router.post(
    '/:id/reject',
    requireRole(prisma, ['APPROVER'], 'reject'),
    validateBody(rejectQuoteSchema),
    asyncHandler(async (req, res) => {
      res.json(await quotes.reject(req.params.id, req.body.reason, currentUser(req)));
    }),
  );

  /** Converts an ACCEPTED quote into exactly one invoice (idempotency is enforced in InvoicesService). */
  router.post(
    '/:id/invoice',
    requireRole(prisma, ['FINANCE'], 'invoice'),
    asyncHandler(async (req, res) => {
      res.status(201).json(await invoices.convertQuote(req.params.id, currentUser(req)));
    }),
  );

  return router;
}
