'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorBox, StatusBadge } from '@/components/ui';
import { fmtDate } from '@/lib/api';
import { useApi, useRequireUser } from '@/lib/hooks';

export default function InvoicesPage() {
  const user = useRequireUser();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const qs = new URLSearchParams({ ...(search && { search }), ...(status && { status }) }).toString();
  const { data, error } = useApi<any[]>(user ? `/invoices${qs ? `?${qs}` : ''}` : null);

  return (
    <>
      <h1>Invoices</h1>
      <div className="panel row">
        <label style={{ flex: 1 }}>
          Search (invoice no., quote no. or customer)
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. INV-2026 or Globex" />
        </label>
        <label>
          Status
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {['ISSUED', 'PARTIALLY_PAID', 'PAID'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
        </label>
      </div>
      <ErrorBox error={error} />
      <div className="panel table-wrap">
        <table data-testid="invoice-list">
          <thead>
            <tr>
              <th>Number</th><th>Status</th><th>Customer</th><th>Issued</th>
              <th className="num">Subtotal</th><th className="num">Discount</th><th className="num">Tax</th>
              <th className="num">Total</th><th className="num">Paid</th><th className="num">Outstanding</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/invoices/${i.id}`}>{i.number}</Link></td>
                <td><StatusBadge status={i.status} /></td>
                <td>{i.customer.name}</td>
                <td>{fmtDate(i.issuedAt)}</td>
                <td className="num">{i.subtotal}</td>
                <td className="num">{i.discount}</td>
                <td className="num">{i.tax}</td>
                <td className="num"><strong>{i.currency} {i.total}</strong></td>
                <td className="num">{i.paid}</td>
                <td className="num"><strong>{i.outstanding}</strong></td>
              </tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={10} className="muted">No invoices match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
