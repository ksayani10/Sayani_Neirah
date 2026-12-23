'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorBox, StatusBadge } from '@/components/ui';
import { fmtDate } from '@/lib/api';
import { useApi, useRequireUser } from '@/lib/hooks';

export default function QuotesPage() {
  const user = useRequireUser();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const qs = new URLSearchParams({ ...(search && { search }), ...(status && { status }) }).toString();
  const { data, error } = useApi<any[]>(user ? `/quotes${qs ? `?${qs}` : ''}` : null);

  return (
    <>
      <div className="spread">
        <h1>Quotes</h1>
        {user?.role === 'SALES' && <Link className="btn" href="/quotes/new">New quote</Link>}
      </div>
      <div className="panel row">
        <label style={{ flex: 1 }}>
          Search (number or customer)
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. Q-000003 or Acme" />
        </label>
        <label>
          Status
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED'].map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <ErrorBox error={error} />
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Number</th><th>Status</th><th>Customer</th><th>Created</th>
              <th className="num">Subtotal</th><th className="num">Discount</th><th className="num">Tax</th><th className="num">Total</th><th>Invoice</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((q) => (
              <tr key={q.id}>
                <td><Link href={`/quotes/${q.id}`}>{q.number}</Link></td>
                <td><StatusBadge status={q.status} /></td>
                <td>{q.customer.name}</td>
                <td>{fmtDate(q.createdAt)}</td>
                <td className="num">{q.subtotal}</td>
                <td className="num">{q.discount}</td>
                <td className="num">{q.tax}</td>
                <td className="num"><strong>{q.currency} {q.total}</strong></td>
                <td>{q.invoice ? <Link href={`/invoices/${q.invoice.id}`}>{q.invoice.number}</Link> : '—'}</td>
              </tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={9} className="muted">No quotes match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
