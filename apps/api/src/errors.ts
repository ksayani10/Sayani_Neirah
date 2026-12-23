import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler, RequestHandler } from 'express';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN_ROLE'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'STALE_VERSION'
  | 'ALREADY_INVOICED'
  | 'OVERPAYMENT'
  | 'DUPLICATE_REFERENCE'
  | 'IMMUTABLE'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

/** Business error with a stable machine-readable code. Serialised as { error: { code, message, details } }. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }

  static notFound(what: string) {
    return new AppError(404, 'NOT_FOUND', `${what} not found`);
  }
}

interface ErrorBody {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

/** Maps any thrown value to an HTTP status and a safe JSON body (internal details are never leaked). */
export function toErrorResponse(e: unknown): { status: number; body: ErrorBody } {
  if (e instanceof AppError) {
    return { status: e.status, body: { code: e.code, message: e.message, details: e.details } };
  }
  // Malformed JSON body (thrown by express.json())
  if (e instanceof SyntaxError && 'body' in e) {
    return { status: 400, body: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON' } };
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    return { status: 409, body: { code: 'CONFLICT', message: 'A record with the same unique value already exists' } };
  }
  if (isImmutableViolation(e)) {
    return { status: 409, body: { code: 'IMMUTABLE', message: 'This record is immutable and cannot be changed' } };
  }
  return { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } };
}

/** Final Express error middleware. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, body } = toErrorResponse(err);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: body });
};

/** 404 for unknown routes, in the same error format. */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Cannot ${req.method} ${req.path}` } });
};

export function isImmutableViolation(e: unknown): boolean {
  return e instanceof Error && /IMMUTABLE:/.test(e.message);
}

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
  if (!field) return true;
  const target = (e.meta?.target ?? []) as string[] | string;
  return Array.isArray(target) ? target.includes(field) : String(target).includes(field);
}
