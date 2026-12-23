import { FormEvent, useState } from 'react';
import { paymentInputSchema } from '@qi/shared';
import { ErrorBox, FieldError, Notice, StatusBadge, TotalsTable } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';
import { useApi, useRequireUser } from '@/lib/hooks';
import { FieldErrors, serverFieldErrors, validate } from '@/lib/validation';
import { Link, useParams } from 'react-router-dom';

export default function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const user = useRequireUser();
  const { data: inv, error: loadError, setData } = useApi<any>(user ? `/invoices/${id}` : null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (!user) return null;
  if (loadError) return <ErrorBox error={loadError} />;
  if (!inv) return <p className="muted">Loading…</p>;

  async function pay(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    // Same rules as the API (shared schema); balance and permission checks need the server.
    const found = validate(paymentInputSchema, { amount, reference, paidOn });
    setFieldErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const res = await api(`/invoices/${id}/payments`, { method: 'POST', json: { amount, reference, paidOn } });
      setData(res);
      setNotice(`Payment ${reference} of ${amount} recorded. Outstanding is now ${res.outstanding}.`);
      setAmount('');
      setReference('');
    } catch (err) {
      const fields = serverFieldErrors(err as ApiError);
      if (Object.keys(fields).length > 0) setFieldErrors(fields);
      else setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const isFinance = user.role === 'FINANCE';

  return (
    <>
      <div className="spread">
        <h1>
          Invoice {inv.number} <StatusBadge status={inv.status} />
        </h1>
        <Link className="btn btn-secondary" to={`/invoices/${id}/print`}>Printable invoice</Link>
      </div>
      <p className="muted">
        {inv.customer.name} · issued {fmtDateTime(inv.issuedAt)} · from quote{' '}
        <Link to={`/quotes/${inv.quote.id}`}>{inv.quote.number}</Link> (accepted {fmtDateTime(inv.quote.acceptedAt)})
      </p>

      <div className="grid2">
        <div>
          <div className="panel table-wrap">
            <h2 style={{ marginTop: 0 }}>Lines <small className="muted">(copied from the accepted quote snapshot; immutable)</small></h2>
            <table>
              <thead>
                <tr><th>#</th><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Discount</th><th className="num">Line total</th></tr>
              </thead>
              <tbody>
                {inv.lines.map((l: any) => (
                  <tr key={l.position}>
                    <td>{l.position}</td><td>{l.description}</td><td className="num">{l.quantity}</td>
                    <td className="num" data-testid="line-unit-price">{l.unitPrice}</td><td className="num">{l.discount}</td><td className="num">{l.lineTotal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel table-wrap">
            <h2 style={{ marginTop: 0 }}>Payments</h2>
            <table data-testid="payments">
              <thead><tr><th>Date</th><th>Reference</th><th className="num">Amount</th><th>Recorded</th></tr></thead>
              <tbody>
                {inv.payments.map((p: any) => (
                  <tr key={p.id}><td>{p.paidOn}</td><td>{p.reference}</td><td className="num">{p.amount}</td><td className="muted small">{fmtDateTime(p.recordedAt)}</td></tr>
                ))}
                {inv.payments.length === 0 && <tr><td colSpan={4} className="muted">No payments yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="panel">
            <h2 style={{ marginTop: 0 }}>Record payment</h2>
            {!isFinance && (
              <div className="alert alert-warn" data-testid="no-finance">
                Only FINANCE users can record payments. You are signed in as {user.role}. (The form is still shown so
                the API's refusal can be demonstrated.)
              </div>
            )}
            {notice && <Notice>{notice}</Notice>}
            <ErrorBox error={error} />
            <form className="row" onSubmit={pay} data-testid="payment-form" noValidate style={{ alignItems: 'flex-start' }}>
              <label>
                Amount ({inv.currency})
                <input name="amount" className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={inv.outstanding} aria-invalid={!!fieldErrors.amount} />
                <FieldError message={fieldErrors.amount} />
              </label>
              <label>
                Reference
                <input name="reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. BANK-TRF-1002" aria-invalid={!!fieldErrors.reference} />
                <FieldError message={fieldErrors.reference} />
              </label>
              <label>
                Payment date
                <input name="paidOn" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} aria-invalid={!!fieldErrors.paidOn} />
                <FieldError message={fieldErrors.paidOn} />
              </label>
              <button className="btn" disabled={busy} type="submit" style={{ marginTop: '1.35rem' }}>Record payment</button>
            </form>
            <p className="muted small">Outstanding is calculated from committed payments. Amounts above the outstanding balance are rejected.</p>
          </div>
        </div>
        <aside className="panel">
          <h2 style={{ marginTop: 0 }}>Totals</h2>
          <TotalsTable t={inv} />
        </aside>
      </div>
    </>
  );
}
