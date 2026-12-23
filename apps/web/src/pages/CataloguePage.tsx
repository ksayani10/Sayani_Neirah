import { useState } from 'react';
import { ErrorBox, Notice } from '@/components/ui';
import { api, ApiError, fmtDateTime } from '@/lib/api';
import { useApi, useRequireRole } from '@/lib/hooks';

export default function CataloguePage() {
  const user = useRequireRole(['ADMIN']);
  const products = useApi<any[]>(user ? '/products' : null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!user) return null;

  async function savePrice(id: string) {
    setError(null);
    setNotice(null);
    try {
      const p = await api(`/products/${id}`, { method: 'PATCH', json: { unitPrice: prices[id] } });
      setNotice(`${p.sku} price is now ${p.unitPrice}. Accepted quotes and issued invoices keep their snapshot prices.`);
      await products.reload();
    } catch (e) {
      setError(e as ApiError);
    }
  }

  return (
    <>
      <h1>Catalogue</h1>
      {notice && <Notice>{notice}</Notice>}
      <ErrorBox error={error ?? products.error} />
      <div className="panel table-wrap">
        <h2 style={{ marginTop: 0 }}>Products</h2>
        <table data-testid="products">
          <thead><tr><th>SKU</th><th>Name</th><th className="num">Current price</th><th>Updated</th><th>Change price</th></tr></thead>
          <tbody>
            {products.data?.map((p) => (
              <tr key={p.id}>
                <td>{p.sku}</td><td>{p.name}</td><td className="num">{p.unitPrice}</td><td className="muted small">{fmtDateTime(p.updatedAt)}</td>
                <td>
                  <span className="row" style={{ gap: '0.4rem' }}>
                    <input aria-label={`New price for ${p.sku}`} className="num" style={{ width: 110 }} value={prices[p.id] ?? ''} placeholder={p.unitPrice} onChange={(e) => setPrices({ ...prices, [p.id]: e.target.value })} />
                    <button className="btn btn-secondary" onClick={() => savePrice(p.id)} disabled={!prices[p.id]}>Save</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
