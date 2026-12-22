import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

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
    return new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found`);
  }
}

const STATUS_CODES: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN_ROLE',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.toResponse(exception);
    if (status >= 500) this.logger.error(exception);
    res.status(status).json({ error: body });
  }

  private toResponse(e: unknown): { status: number; body: { code: ErrorCode; message: string; details?: unknown } } {
    if (e instanceof AppError) {
      return { status: e.status, body: { code: e.code, message: e.message, details: e.details } };
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const r = e.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string }).message ?? e.message);
      return { status, body: { code: STATUS_CODES[status] ?? 'INTERNAL_ERROR', message: String(message) } };
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return { status: 409, body: { code: 'CONFLICT', message: 'A record with the same unique value already exists' } };
    }
    if (isImmutableViolation(e)) {
      return { status: 409, body: { code: 'IMMUTABLE', message: 'This record is immutable and cannot be changed' } };
    }
    return { status: 500, body: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } };
  }
}

export function isImmutableViolation(e: unknown): boolean {
  return e instanceof Error && /IMMUTABLE:/.test(e.message);
}

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
  if (!field) return true;
  const target = (e.meta?.target ?? []) as string[] | string;
  return Array.isArray(target) ? target.includes(field) : String(target).includes(field);
}
