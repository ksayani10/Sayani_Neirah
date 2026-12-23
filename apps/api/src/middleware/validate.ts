import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodSchema } from 'zod';
import { z } from 'zod';
import { AppError } from '../errors';

/**
 * Express 4 does not catch rejected promises from async handlers; this forwards them to the
 * error middleware so every failure is returned in the standard error format.
 */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** Validates req.body against a shared zod schema and replaces it with the parsed value. */
export function validateBody(schema: ZodSchema): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return next(new AppError(400, 'VALIDATION_ERROR', details[0]?.message ?? 'Invalid request', details));
    }
    req.body = result.data;
    next();
  };
}

const uuid = z.string().uuid();

/** Rejects non-UUID :id route parameters with 400 before any database access. */
export const validateIdParam: RequestHandler = (req, _res, next) => {
  if (req.params.id !== undefined && !uuid.safeParse(req.params.id).success) {
    return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid id (UUID expected)'));
  }
  next();
};
