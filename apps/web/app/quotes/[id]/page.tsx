'use client';

import { canPerform, QuoteAction } from '@qi/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { QuoteEditor } from '@/components/QuoteEditor';
import { ErrorBox, Notice, StatusBadge, TotalsTable } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';
import { useApi, useRequireUser } from '@/lib/hooks';

const ACTION_ROLE: Record<Exclude<QuoteAction, 'edit'>, string> = {
  send: 'SALES',
  revise: 'SALES',
  accept: 'APPROVER',
  reject: 'APPROVER',
  invoice: 'FINANCE',
};

const DONE: Record<string, string> = {
  send: 'Quote sent; lines are now locked.',
  revise: 'Quote returned to draft for revision.',
  accept: 'Acceptance recorded; pricing snapshot captured.',
  reject: 'Rejection recorded.',
};

export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useRequireUser();
  const router = useRouter();
  const { data: q, error: loadError, reload, setData } = useApi<any>(user ? `/quotes/${id}` : null);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showAll, setShowAll] = useState(false);

  if (!user) return null;
  if (loadError) return <ErrorBox error={loadError} />;
  if (!q) return <p className="muted">Loading…</p>;

  async function act(action: Exclude<QuoteAction, 'edit'>, body?: unknown) {
    setError(null);
    setNotice(null);
    try {
      const res = await api(`/quotes/${id}/${action}`, { method: 'POST', json: body ?? {} });
      if (action === 'invoice') {
        router.push(`/invoices/${res.id}`);
        return;
      }
      setData(res);
      setNotice(DONE[action]);
    } catch (e) {
      setError(e as ApiError);
      await reload(); // history now includes the rejected attempt
    }
  }

  // An action is offered when the state allows it; `showAll` also reveals actions the user is not
  // allowed to perform, so the server-side refusal (and its history entry) can be demonstrated.
  const visible = (a: Exclude<QuoteAction, 'edit'>) => showAll || (canPerform(a, q.status) && user.role === ACTION_ROLE[a]);

  return (
    <>
      <div className="spread">
        <h1>
          Quote {q.number} <StatusBadge status={q.status} />
        </h1>
        <label className="row small" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> show all actions (demo invalid transitions)
        </label>
      </div>
      <p className="muted">
        {q.customer.name} · created {fmtDateTime(q.createdAt)}
        {q.sentAt && <> · sent {fmtDateTime(q.sentAt)}</>}
        {q.acceptedAt && <> · accepted {fmtDateTime(q.acceptedAt)}</>}
        {q.rejectedAt && <> · rejected {fmtDateTime(q.rejectedAt)}</>}
      </p>
      {q.invoice && (
        <Notice>
          Converted to invoice <Link href={`/invoices/${q.invoice.id}`}>{q.invoice.number}</Link>.
        </Notice>
      )}
      {q.rejectionReason && <div className="alert alert-error">Rejection reason: {q.rejectionReason}</div>}
      {notice && <Notice>{notice}</Notice>}
      <ErrorBox error={error} />

      <div className="panel actions" data-testid="quote-actions">
        {q.status === 'DRAFT' && user.role === 'SALES' && !editing && (
          <button className="btn btn-secondary" onClick={() => setEditing(true)}>Edit draft</button>
        )}
        {visible('send') && <button className="btn" onClick={() => act('send')}>Send to customer</button>}
        {visible('revise') && <button className="btn btn-secondary" onClick={() => act('revise', { reason: 'Revision requested' })}>Return to draft</button>}
        {visible('accept') && <button className="btn" onClick={() => act('accept')}>Record acceptance</button>}
        {visible('reject') && (
          <span className="row" style={{ alignItems: 'center', gap: '0.5rem' }}>
            <input placeholder="Rejection reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
            <button className="btn btn-danger" onClick={() => act('reject', { reason: rejectReason })}>Record rejection</button>
          </span>
        )}
        {visible('invoice') && <button className="btn" onClick={() => act('invoice')}>Convert to invoice</button>}
        {!['SENT', 'DRAFT'].includes(q.status) && !visible('invoice') && <span className="muted small">This quote is {q.status.toLowerCase()} and read-only.</span>}
      </div>

      {editing ? (
        <QuoteEditor
          initial={q}
          onSaved={(saved) => {
            setData(saved);
            setEditing(false);
            setNotice('Draft saved; totals recalculated by the server.');
          }}
        />
      ) : (
        <div className="grid2">
          <div>
            <div className="panel table-wrap">
              <h2 style={{ marginTop: 0 }}>Lines {q.status !== 'DRAFT' && <small className="muted">(locked)</small>}</h2>
              <table>
                <thead>
                  <tr><th>#</th><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Discount</th><th className="num">Line total</th></tr>
                </thead>
                <tbody>
                  {q.lines.map((l: any) => (
                    <tr key={l.position}>
                      <td>{l.position}</td><td>{l.description}</td><td className="num">{l.quantity}</td>
                      <td className="num">{l.unitPrice}</td><td className="num">{l.discount}</td><td className="num">{l.lineTotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {q.notes && <p className="muted small">Notes: {q.notes}</p>}
            </div>
            {q.acceptedSnapshot && (
              <details className="panel">
                <summary>Accepted pricing snapshot (immutable, captured {fmtDateTime(q.acceptedSnapshot.capturedAt)})</summary>
                <pre className="result">{JSON.stringify(q.acceptedSnapshot, null, 2)}</pre>
              </details>
            )}
            <div className="panel">
              <h2 style={{ marginTop: 0 }}>History</h2>
              <ol className="timeline" data-testid="history">
                {q.history.map((h: any, i: number) => (
                  <li key={i} className={`ev-${h.type.toLowerCase()}`}>
                    <strong>{h.type === 'ACTION_REJECTED' ? `Refused: ${h.action}` : h.type}</strong> — {h.message}
                    <div className="meta">{h.actor ?? 'system'} · {fmtDateTime(h.at)}</div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <aside className="panel">
            <h2 style={{ marginTop: 0 }}>Totals</h2>
            <TotalsTable t={q} />
          </aside>
        </div>
      )}
    </>
  );
}
