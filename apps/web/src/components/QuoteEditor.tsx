import { estimateFromStrings, formatMoney, quoteInputSchema } from '@qi/shared';
import { FormEvent, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { describeField, FieldErrors, serverFieldErrors, validate } from '@/lib/validation';
import { ErrorBox, FieldError } from './ui';

interface LineForm {
  productId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
}

const emptyLine = (): LineForm => ({ productId: '', description: '', quantity: '1', unitPrice: '0.00', discount: '0.00' });

/**
 * Quote editor.
 *
 * Validation happens in two places with the same shared rules:
 *  - in the browser, before submitting (zod schema + calculation rules from @qi/shared), so the user
 *    sees which field to fix without a round trip;
 *  - on the server, which re-validates and recomputes everything (the browser can always be bypassed).
 * Server field errors are shown inline in the same way and cleared as soon as that field is edited.
 */
export function QuoteEditor({ initial, onSaved }: { initial?: any; onSaved: (quote: any) => void }) {
  const { data: customers } = useApi<any[]>('/customers');
  const { data: products } = useApi<any[]>('/products');
  const [customerId, setCustomerId] = useState<string>(initial?.customer?.id ?? '');
  const [discount, setDiscount] = useState<string>(initial?.discount ?? '0.00');
  const [notes, setNotes] = useState<string>(initial?.notes ?? '');
  const [lines, setLines] = useState<LineForm[]>(
    initial?.lines?.map((l: any) => ({
      productId: l.productId ?? '',
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
    })) ?? [emptyLine()],
  );
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const payload = {
    customerId,
    discount,
    notes: notes || null,
    lines: lines.map((l) => ({ ...l, productId: l.productId || null })),
  };
  const estimate = useMemo(() => estimateFromStrings(lines, discount), [lines, discount]);

  // Required-field errors appear only after the first save attempt; amount errors appear live.
  const clientErrors: FieldErrors = attempted ? validate(quoteInputSchema, payload) : {};
  if (!estimate.ok && estimate.field && !(estimate.field in clientErrors)) {
    clientErrors[estimate.field] = estimate.error;
  }
  const errors: FieldErrors = { ...clientErrors, ...serverErrors };
  const err = (field: string) => errors[field];

  function clearServer(field: string) {
    if (field in serverErrors) {
      const { [field]: _removed, ...rest } = serverErrors;
      setServerErrors(rest);
    }
  }

  function update(i: number, patch: Partial<LineForm>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    Object.keys(patch).forEach((k) => clearServer(`lines.${i}.${k}`));
  }

  function pickProduct(i: number, productId: string) {
    const p = products?.find((x) => x.id === productId);
    // Catalogue price is only a starting value; the quote line keeps its own copy of the price.
    update(i, p ? { productId, description: p.name, unitPrice: p.unitPrice } : { productId: '' });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setError(null);
    setServerErrors({});
    const found = validate(quoteInputSchema, payload);
    if (Object.keys(found).length > 0 || !estimate.ok) return; // fix in the form first; no API call
    setBusy(true);
    try {
      const saved = initial
        ? await api(`/quotes/${initial.id}`, { method: 'PATCH', json: { ...payload, version: initial.version } })
        : await api('/quotes', { method: 'POST', json: payload });
      onSaved(saved);
    } catch (e2) {
      const apiErr = e2 as ApiError;
      const fields = serverFieldErrors(apiErr);
      if (Object.keys(fields).length > 0) setServerErrors(fields);
      else setError(apiErr);
    } finally {
      setBusy(false);
    }
  }

  const problems = Object.entries(errors);

  return (
    <form onSubmit={save} className="grid2" data-testid="quote-editor" noValidate>
      <div>
        <div className="panel">
          <label>
            Customer
            <select
              name="customer"
              aria-label="Customer"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                clearServer('customerId');
              }}
              aria-invalid={!!err('customerId')}
            >
              <option value="">— select customer —</option>
              {customers?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <FieldError message={err('customerId')} />
        </div>
        <div className="panel table-wrap">
          <table className="lines">
            <thead>
              <tr>
                <th style={{ width: '22%' }}>Catalogue item</th>
                <th>Description</th>
                <th style={{ width: 90 }} className="num">Qty</th>
                <th style={{ width: 120 }} className="num">Unit price</th>
                <th style={{ width: 110 }} className="num">Line discount</th>
                <th style={{ width: 110 }} className="num">Line total</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const lt = estimate.ok ? formatMoney(estimate.totals.lines[i].totalCents) : '—';
                const f = (name: string) => `lines.${i}.${name}`;
                return (
                  <tr key={i}>
                    <td>
                      <select value={l.productId} onChange={(e) => pickProduct(i, e.target.value)} aria-label={`Line ${i + 1} product`}>
                        <option value="">Custom</option>
                        {products?.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.unitPrice}</option>)}
                      </select>
                    </td>
                    <td>
                      <input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => update(i, { description: e.target.value })} aria-invalid={!!err(f('description'))} />
                      <FieldError message={err(f('description'))} />
                    </td>
                    <td>
                      <input aria-label={`Line ${i + 1} quantity`} className="num" inputMode="decimal" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} aria-invalid={!!err(f('quantity'))} />
                      <FieldError message={err(f('quantity'))} />
                    </td>
                    <td>
                      <input aria-label={`Line ${i + 1} unit price`} className="num" inputMode="decimal" value={l.unitPrice} onChange={(e) => update(i, { unitPrice: e.target.value })} aria-invalid={!!err(f('unitPrice'))} />
                      <FieldError message={err(f('unitPrice'))} />
                    </td>
                    <td>
                      <input aria-label={`Line ${i + 1} discount`} className="num" inputMode="decimal" value={l.discount} onChange={(e) => update(i, { discount: e.target.value })} aria-invalid={!!err(f('discount'))} />
                      <FieldError message={err(f('discount'))} />
                    </td>
                    <td className="num">{lt}</td>
                    <td>
                      <button type="button" className="btn btn-ghost" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => { setLines((ls) => ls.filter((_, j) => j !== i)); setServerErrors({}); }}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <FieldError message={err('lines')} />
          <button type="button" className="btn btn-secondary" style={{ marginTop: '0.75rem' }} onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            + Add line
          </button>
        </div>
        <div className="panel">
          <label>
            Notes
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
      </div>

      <aside className="panel" data-testid="estimate">
        <h2 style={{ marginTop: 0 }}>Estimate</h2>
        <label>
          Quote discount (amount, applied before tax)
          <input
            name="discount"
            className="num"
            inputMode="decimal"
            value={discount}
            onChange={(e) => {
              setDiscount(e.target.value);
              clearServer('discount');
            }}
            aria-invalid={!!err('discount')}
          />
        </label>
        <FieldError message={err('discount')} />
        {estimate.ok ? (
          <table className="totals" style={{ marginTop: '0.75rem' }}>
            <tbody>
              <tr><th>Subtotal</th><td data-testid="est-subtotal">{formatMoney(estimate.totals.subtotalCents)}</td></tr>
              <tr><th>Discount</th><td>−{formatMoney(estimate.totals.discountCents)}</td></tr>
              <tr><th>Taxable</th><td>{formatMoney(estimate.totals.taxableCents)}</td></tr>
              <tr><th>Tax 10% <small>(fictional)</small></th><td data-testid="est-tax">{formatMoney(estimate.totals.taxCents)}</td></tr>
              <tr className="grand"><th>Total</th><td data-testid="est-total">{formatMoney(estimate.totals.totalCents)}</td></tr>
            </tbody>
          </table>
        ) : (
          <p className="muted small" data-testid="estimate-error">The estimate will update once the highlighted amounts are corrected.</p>
        )}
        <p className="muted small">Live estimate only. The server recalculates and stores the final amounts when you save.</p>
        {problems.length > 0 && (attempted || Object.keys(serverErrors).length > 0) && (
          <div className="alert alert-error" role="alert" data-testid="error">
            Please correct the following before saving:
            <ul>
              {problems.map(([field, message]) => <li key={field}>{describeField(field, message)}</li>)}
            </ul>
          </div>
        )}
        <ErrorBox error={error} />
        <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>
          {initial ? 'Save draft' : 'Create draft quote'}
        </button>
      </aside>
    </form>
  );
}
