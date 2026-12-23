import type { ReactNode } from 'react';
import type { ApiError } from '@/lib/api';

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status.toLowerCase()}`}>{status.replace('_', ' ')}</span>;
}

/** Short, plain-language headline per API error code; the server's message carries the specifics. */
const TITLES: Record<string, string> = {
  VALIDATION_ERROR: 'Please check your input.',
  UNAUTHENTICATED: 'Please sign in.',
  FORBIDDEN_ROLE: 'You do not have permission to do this.',
  NOT_FOUND: 'Not found.',
  INVALID_STATE: 'This action is not available right now.',
  STALE_VERSION: 'Someone else changed this record.',
  ALREADY_INVOICED: 'Already invoiced.',
  OVERPAYMENT: 'Payment not recorded.',
  DUPLICATE_REFERENCE: 'Payment not recorded.',
  NETWORK: 'Connection problem.',
};

/** Error banner for API errors. Shows a plain headline and message; technical codes are not shown to users. */
export function ErrorBox({ error }: { error: ApiError | string | null | undefined }) {
  if (!error) return null;
  const e = typeof error === 'string' ? { message: error, code: undefined, details: undefined } : error;
  const details = Array.isArray(e.details) ? (e.details as { field?: string; message: string }[]) : [];
  const title = e.code ? TITLES[e.code] : undefined;
  return (
    <div className="alert alert-error" role="alert" data-testid="error" data-code={e.code}>
      {title && <strong>{title} </strong>}
      {e.message}
      {details.length > 1 && (
        <ul>
          {details.map((d, i) => <li key={i}>{d.message}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Inline message shown directly under an invalid field. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <div className="field-error" role="alert">{message}</div>;
}

export function Notice({ children }: { children: ReactNode }) {
  return <div className="alert alert-ok" role="status">{children}</div>;
}

export function Money({ value, currency }: { value: string; currency?: string }) {
  return (
    <span className="num">
      {currency ? `${currency} ` : ''}
      {value}
    </span>
  );
}

export function TotalsTable({
  t,
}: {
  t: { currency: string; subtotal: string; discount: string; taxable: string; tax: string; total: string; taxRatePercent: number; paid?: string; outstanding?: string };
}) {
  return (
    <table className="totals" data-testid="totals">
      <tbody>
        <tr><th>Subtotal</th><td className="num">{t.subtotal}</td></tr>
        <tr><th>Discount</th><td className="num">−{t.discount}</td></tr>
        <tr><th>Taxable amount</th><td className="num">{t.taxable}</td></tr>
        <tr><th>Tax {t.taxRatePercent}% <small>(fictional assessment rate)</small></th><td className="num">{t.tax}</td></tr>
        <tr className="grand"><th>Total ({t.currency})</th><td className="num" data-testid="total">{t.total}</td></tr>
        {t.paid !== undefined && <tr><th>Paid</th><td className="num" data-testid="paid">{t.paid}</td></tr>}
        {t.outstanding !== undefined && <tr className="grand"><th>Outstanding</th><td className="num" data-testid="outstanding">{t.outstanding}</td></tr>}
      </tbody>
    </table>
  );
}
