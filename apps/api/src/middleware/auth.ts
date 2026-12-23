import type { PrismaClient } from '@prisma/client';
import type { Role } from '@qi/shared';
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AppError } from '../errors';
import { asyncHandler } from './validate';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET must be set');
  return secret;
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, jwtSecret(), { expiresIn: '8h' });
}

/**
 * Verifies the Bearer token and loads the user. The role is read from the database on every
 * request, so a role change takes effect immediately rather than when the token expires.
 */
export function authenticate(prisma: PrismaClient): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(token, jwtSecret()) as jwt.JwtPayload;
    } catch {
      throw new AppError(401, 'UNAUTHENTICATED', 'Session expired or invalid; sign in again');
    }
    const user = await prisma.user.findUnique({ where: { id: String(payload.sub) } });
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'User no longer exists');
    req.user = { id: user.id, email: user.email, name: user.name, role: user.role };
    next();
  });
}

/** Signed-in user of a request that has passed `authenticate`. */
export function currentUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required');
  return req.user;
}

/**
 * Restricts a route to the given roles. ADMIN is NOT implicitly included.
 * With `auditQuoteAction`, a denied attempt on /quotes/:id/<action> is also written to that quote's history.
 */
export function requireRole(prisma: PrismaClient, roles: Role[], auditQuoteAction?: string): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const user = currentUser(req);
    if (roles.includes(user.role)) return next();
    const message = `Role ${user.role} is not permitted; requires ${roles.join(' or ')}.`;
    if (auditQuoteAction && z.string().uuid().safeParse(req.params.id).success) {
      await prisma.quoteEvent
        .create({
          data: {
            quoteId: req.params.id,
            type: 'ACTION_REJECTED',
            action: auditQuoteAction,
            actorId: user.id,
            actorName: user.name,
            message,
          },
        })
        .catch(() => undefined); // the quote may not exist; the 403 is still returned
    }
    throw new AppError(403, 'FORBIDDEN_ROLE', message);
  });
}
