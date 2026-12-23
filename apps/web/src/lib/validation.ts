import type { ZodSchema } from 'zod';
import type { ApiError } from './api';

/** field path ("lines.2.description") -> first message for that field */
export type FieldErrors = Record<string, string>;

/** Runs a shared zod schema in the browser and returns one message per invalid field. */
export function validate(schema: ZodSchema, value: unknown): FieldErrors {
  const result = schema.safeParse(value);
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path.join('.');
    if (!(field in errors)) errors[field] = issue.message;
  }
  return errors;
}

/** Field errors returned by the API (400 VALIDATION_ERROR details). */
export function serverFieldErrors(error: ApiError | null): FieldErrors {
  const errors: FieldErrors = {};
  if (!error || !Array.isArray(error.details)) return errors;
  for (const d of error.details as { field?: string; message: string }[]) {
    if (d.field && !(d.field in errors)) errors[d.field] = d.message;
  }
  return errors;
}

/** "lines.2.description" + "Description is required" -> "Line 3: Description is required" */
export function describeField(field: string, message: string): string {
  const m = /^lines\.(\d+)\./.exec(field);
  return m ? `Line ${Number(m[1]) + 1}: ${message}` : message;
}
