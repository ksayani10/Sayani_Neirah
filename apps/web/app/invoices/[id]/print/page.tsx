'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ErrorBox, TotalsTable } from '@/components/ui';
import { fmtDate } from '@/lib/api';
import { useApi, useRequireUser } from '@/lib/hooks';

/** Printable invoice. Renders only the stored invoice values returned by GET /invoices/{id}; nothing is recalculated. */
export default function PrintInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const user = useRequireUser();
  const { data: inv, error } = useApi<any>(user ? `/invoices/${id}` : null);
  if (error) return <ErrorBox error={error} />;
  if (!inv) return <p className="muted">Loading…</p>;

  return (
    <>
      <div className="print-toolbar">
        <button className="btn" onClick={() => window.print()}>Print / Save as PDF</button>
        <Link className="btn btn-secondary" href={`/invoices/${id}`}>Back</Link>
      </div>
      <article className="print-page" data-testid="print-invoice">
        <header>
          <div>
            <h1 style={{ margin: 0 }}>INVOICE</h1>
            <div className="muted">QuoteFlow Services (fictional company)</div>
            <div className="muted small">10 Imaginary Lane, Nowhere City</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div><strong data-testid="print-number">{inv.number}</strong></div>
            <div className="small">Issue date: {fmtDate(inv.issuedAt)}</div>
            <div className="small">Quote ref: {inv.quote.number}</div>
            <div className="small">Status: {inv.status.replace('_', ' ')}</div>
          </div>
        </header>

        <section style={{ marginBottom: '1.5rem' }}>
          <div className="muted small">Bill to</div>
          <strong>{inv.customer.name}</strong>
          {inv.customer.address && <div className="small">{inv.customer.address}</div>}
          {inv.customer.email && <div className="small">{inv.customer.email}</div>}
        </section>

        <table>
          <thead>
            <tr><th>#</th><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Discount</th><th className="num">Amount</th></tr>
          </thead>
          <tbody>
            {inv.lines.map((l: any) => (
              <tr key={l.position}>
                <td>{l.position}</td><td>{l.description}</td><td className="num">{l.quantity}</td>
                <td className="num">{l.unitPrice}</td><td className="num">{l.discount}</td><td className="num">{l.lineTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <TotalsTable t={inv} />

        {inv.payments.length > 0 && (
          <>
            <h2>Payments received</h2>
            <table>
              <thead><tr><th>Date</th><th>Reference</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {inv.payments.map((p: any) => (
                  <tr key={p.id}><td>{p.paidOn}</td><td>{p.reference}</td><td className="num">{p.amount}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <p className="muted small" style={{ marginTop: '2rem' }}>
          All amounts in {inv.currency}, rounded to two decimals (half up). Discount is applied before tax.
          {' '}{inv.taxLabel}: this is a FICTIONAL rate used for assessment purposes only. Prototype document with fictional data.
        </p>
      </article>
    </>
  );
}
