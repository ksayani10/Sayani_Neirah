import { useState } from 'react';
import { api, API_URL, ApiError } from '@/lib/api';
import { useRequireRole } from '@/lib/hooks';
import { Link } from 'react-router-dom';

// Fictional demo credentials (README). This page signs in as several roles to run the scenarios from brief section 7.
const DEMO_PASSWORD = 'Passw0rd!';
const DEMO_QUOTE = 'Q-000003';

type Log = { title: string; lines: string[]; ok: boolean };

async function tokenFor(role: 'sales' | 'finance' | 'admin') {
  const res = await api('/auth/login', { method: 'POST', json: { email: `${role}@demo.test`, password: DEMO_PASSWORD } });
  return res.token as string;
}

/** Raw request so both success and error bodies can be shown. */
async function raw(path: string, token: string, method = 'GET', json?: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const today = () => new Date().toISOString().slice(0, 10);

export default function DemoPage() {
  const user = useRequireRole(['ADMIN']);
  const [logs, setLogs] = useState<Log[]>([]);
  const [busy, setBusy] = useState(false);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);

  if (!user) return null;

  const push = (l: Log) => setLogs((ls) => [l, ...ls]);

  async function run(title: string, fn: () => Promise<{ lines: string[]; ok: boolean }>) {
    setBusy(true);
    try {
      const r = await fn();
      push({ title, ...r });
    } catch (e) {
      push({ title, lines: [`Error: ${(e as ApiError).message}`], ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function demoQuoteId(token: string) {
    const list = await raw(`/quotes?search=${DEMO_QUOTE}`, token);
    const q = list.body?.find((x: any) => x.number === DEMO_QUOTE);
    if (!q) throw new ApiError(404, 'NOT_FOUND', `${DEMO_QUOTE} not found — reset the demo data first`);
    return q;
  }

  const scenarios = [
    {
      key: 'reset',
      title: '0. Reset demo data',
      text: 'Restores the deterministic seed: partially paid (264.00 / 100.00 / 164.00) and fully paid invoices, plus accepted quote Q-000003 ready to convert.',
      fn: async () => {
        const r = await raw('/admin/reset', await tokenFor('admin'), 'POST');
        setInvoiceId(null);
        return { ok: r.status === 200, lines: [`POST /admin/reset → ${r.status}`, JSON.stringify(r.body)] };
      },
    },
    {
      key: 'concurrent',
      title: '1. Convert Q-000003 twice concurrently',
      text: 'Fires two independent POST /quotes/{id}/invoice requests at the same time. Expected: one 201 with an invoice number, one 409 ALREADY_INVOICED.',
      fn: async () => {
        const token = await tokenFor('finance');
        const q = await demoQuoteId(token);
        const [a, b] = await Promise.all([
          raw(`/quotes/${q.id}/invoice`, token, 'POST'),
          raw(`/quotes/${q.id}/invoice`, token, 'POST'),
        ]);
        const winner = [a, b].find((r) => r.status === 201);
        if (winner) setInvoiceId(winner.body.id);
        const list = await raw(`/invoices?search=${DEMO_QUOTE}`, token);
        return {
          ok: [a.status, b.status].sort().join() === '201,409',
          lines: [
            `Request A → ${a.status} ${a.status === 201 ? a.body.number : `${a.body.error.code}: ${a.body.error.message}`}`,
            `Request B → ${b.status} ${b.status === 201 ? b.body.number : `${b.body.error.code}: ${b.body.error.message}`}`,
            `Invoices now linked to ${DEMO_QUOTE}: ${list.body.length}`,
            winner ? `Invoice total ${winner.body.total} (taxable ${winner.body.taxable}, tax ${winner.body.tax})` : '',
          ],
        };
      },
    },
    {
      key: 'price',
      title: '2. Change catalogue price afterwards',
      text: 'Admin changes "Consulting hour" from 100.00 to 120.00. Expected: the invoice still shows 100.00 per hour and total 264.00.',
      fn: async () => {
        const admin = await tokenFor('admin');
        const finance = await tokenFor('finance');
        const products = await raw('/products', admin);
        const consulting = products.body.find((p: any) => p.sku === 'CONS-HR');
        const before = consulting.unitPrice;
        const upd = await raw(`/products/${consulting.id}`, admin, 'PATCH', { unitPrice: '120.00' });
        const q = await demoQuoteId(finance);
        const id = invoiceId ?? q.invoice?.id;
        if (!id) return { ok: false, lines: ['Run scenario 1 first so an invoice exists.'] };
        const inv = await raw(`/invoices/${id}`, finance);
        return {
          ok: inv.body.total === '264.00',
          lines: [
            `Catalogue CONS-HR: ${before} → ${upd.body.unitPrice} (PATCH → ${upd.status})`,
            `Invoice ${inv.body.number} line prices: ${inv.body.lines.map((l: any) => l.unitPrice).join(', ')}`,
            `Invoice total: ${inv.body.total} (unchanged)`,
          ],
        };
      },
    },
    {
      key: 'payment',
      title: '3. Pay 100.00, then attempt 165.00',
      text: 'Records 100.00 (outstanding 164.00), then tries 165.00. Expected: second payment rejected with OVERPAYMENT and nothing persisted.',
      fn: async () => {
        const finance = await tokenFor('finance');
        const q = await demoQuoteId(finance);
        const id = invoiceId ?? q.invoice?.id;
        if (!id) return { ok: false, lines: ['Run scenario 1 first so an invoice exists.'] };
        const ref = `DEMO-${Date.now().toString().slice(-6)}`;
        const p1 = await raw(`/invoices/${id}/payments`, finance, 'POST', { amount: '100.00', reference: ref, paidOn: today() });
        const p2 = await raw(`/invoices/${id}/payments`, finance, 'POST', { amount: '165.00', reference: `${ref}-B`, paidOn: today() });
        const after = await raw(`/invoices/${id}`, finance);
        return {
          ok: p2.status === 409,
          lines: [
            `Pay 100.00 → ${p1.status}${p1.status === 201 ? `, outstanding ${p1.body.outstanding}` : ` ${p1.body?.error?.message}`}`,
            `Pay 165.00 → ${p2.status} ${p2.body?.error?.code}: ${p2.body?.error?.message}`,
            `Persisted: paid ${after.body.paid}, outstanding ${after.body.outstanding}, ${after.body.payments.length} payment(s)`,
          ],
        };
      },
    },
    {
      key: 'perm',
      title: '4. Attempt a payment as SALES (API call)',
      text: 'Calls POST /invoices/{id}/payments directly with a SALES token. Expected: 403 FORBIDDEN_ROLE, no payment written.',
      fn: async () => {
        const sales = await tokenFor('sales');
        const invoices = await raw('/invoices?status=PARTIALLY_PAID', sales);
        const target = invoices.body[0];
        if (!target) return { ok: false, lines: ['No partially paid invoice found. Reset demo data.'] };
        const r = await raw(`/invoices/${target.id}/payments`, sales, 'POST', { amount: '1.00', reference: 'SALES-TRY', paidOn: today() });
        const after = await raw(`/invoices/${target.id}`, sales);
        return {
          ok: r.status === 403,
          lines: [
            `POST as SALES → ${r.status} ${r.body?.error?.code}: ${r.body?.error?.message}`,
            `${target.number}: paid before ${target.paid}, after ${after.body.paid}`,
          ],
        };
      },
    },
  ];

  return (
    <>
      <h1>Demo scenarios</h1>
      <p className="muted">
        Reproducible versions of the brief&apos;s end-to-end checks. The API holds the conversion lock for a short configurable delay
        (<code>CONVERSION_DELAY_MS</code>) so the two concurrent requests always overlap. Each scenario logs real API responses.
      </p>
      <div className="grid2">
        <div>
          {scenarios.map((s) => (
            <div key={s.key} className="panel demo-card">
              <div className="spread">
                <strong>{s.title}</strong>
                <button className="btn" disabled={busy} onClick={() => run(s.title, s.fn)} data-testid={`run-${s.key}`}>Run</button>
              </div>
              <p className="muted small" style={{ marginBottom: 0 }}>{s.text}</p>
            </div>
          ))}
          {invoiceId && (
            <p>
              <Link to={`/invoices/${invoiceId}`}>Open the converted invoice</Link> · <Link to={`/invoices/${invoiceId}/print`}>Printable version</Link>
            </p>
          )}
        </div>
        <aside className="panel">
          <h2 style={{ marginTop: 0 }}>Results</h2>
          {logs.length === 0 && <p className="muted small">Run a scenario to see responses.</p>}
          {logs.map((l, i) => (
            <div key={i} style={{ marginBottom: '0.75rem' }} data-testid="demo-result">
              <div className={l.ok ? 'alert alert-ok' : 'alert alert-error'} style={{ margin: '0 0 0.25rem' }}>
                {l.ok ? 'As expected' : 'Unexpected'} — {l.title}
              </div>
              <div className="result">{l.lines.filter(Boolean).join('\n')}</div>
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
