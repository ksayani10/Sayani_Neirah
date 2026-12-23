import type { PrismaClient } from '@prisma/client';
import { loginSchema } from '@qi/shared';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { AppError } from '../errors';
import { authenticate, currentUser, signToken } from '../middleware/auth';
import { asyncHandler, validateBody } from '../middleware/validate';

export function authRoutes(prisma: PrismaClient) {
  const router = Router();

  router.post(
    '/login',
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const { email, password } = req.body as { email: string; password: string };
      const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
      const ok = user && (await bcrypt.compare(password, user.passwordHash));
      // Same message for unknown email and wrong password, so accounts cannot be enumerated.
      if (!user || !ok) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid email or password');
      res.json({ token: signToken(user.id), user: { id: user.id, email: user.email, name: user.name, role: user.role } });
    }),
  );

  router.get('/me', authenticate(prisma), (req, res) => {
    res.json(currentUser(req));
  });

  return router;
}
