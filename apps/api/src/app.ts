import type { PrismaClient } from '@prisma/client';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFoundHandler } from './errors';
import { InvoicesService } from './invoices/invoices.service';
import { authenticate, requireRole } from './middleware/auth';
import { asyncHandler } from './middleware/validate';
import { QuotesService } from './quotes/quotes.service';
import { authRoutes } from './routes/auth.routes';
import { customerRoutes, productRoutes } from './routes/catalog.routes';
import { invoiceRoutes } from './routes/invoices.routes';
import { quoteRoutes } from './routes/quotes.routes';
import { seedDemo } from './seed/seed';

/**
 * Builds the Express application. The Prisma client is injected so tests can use the test database.
 *
 * Request pipeline: helmet -> CORS -> JSON body -> (public auth routes) -> authenticate -> router
 *   (requireRole -> validateBody -> handler) -> 404 -> error handler
 */
export function createApp(prisma: PrismaClient) {
  const quotes = new QuotesService(prisma);
  const invoices = new InvoicesService(prisma, quotes);

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({ name: 'QuoteFlow API', status: 'ok', app: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  });

  app.use('/auth', authRoutes(prisma)); // /auth/login is public; /auth/me authenticates itself

  // Everything below requires a valid token.
  const auth = authenticate(prisma);
  app.use('/customers', auth, customerRoutes(prisma));
  app.use('/products', auth, productRoutes(prisma));
  app.use('/quotes', auth, quoteRoutes(prisma, quotes, invoices));
  app.use('/invoices', auth, invoiceRoutes(prisma, invoices));

  /** Demo only: resets the database to the seed state. Hidden (404) unless DEMO_MODE=true. */
  app.post(
    '/admin/reset',
    (req, res, next) => (process.env.DEMO_MODE === 'true' ? next() : notFoundHandler(req, res, next)),
    auth,
    requireRole(prisma, ['ADMIN']),
    asyncHandler(async (_req, res) => {
      res.json(await seedDemo(prisma));
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
