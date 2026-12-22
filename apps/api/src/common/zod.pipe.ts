import { PipeTransform } from '@nestjs/common';
import type { ZodSchema } from 'zod';
import { AppError } from './errors';

/** Validates a request body against a shared zod schema; returns 400 with per-field messages. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      throw new AppError(400, 'VALIDATION_ERROR', details[0]?.message ?? 'Invalid request', details);
    }
    return result.data;
  }
}
