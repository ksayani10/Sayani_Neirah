import { FormEvent, useState } from 'react';
import { ErrorBox, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi, useRequireRole } from '@/lib/hooks';

export default function CustomersPage() {
  const user = useRequireRole(['SALES']);
  const customers = useApi<any[]>(user ? '/customers' : null);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newCustomer, setNewCustomer] = useState({ name: '', email: '' });

  if (!user) return null;

  async function addCustomer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/customers', { method: 'POST', json: { name: newCustomer.name, email: newCustomer.email || null } });
      setNewCustomer({ name: '', email: '' });
      setNotice('Customer added.');
      await customers.reload();
    } catch (err) {
      setError(err as ApiError);
    }
  }

  return (
    <>
      <h1>Customers</h1>
      {notice && <Notice>{notice}</Notice>}
      <ErrorBox error={error ?? customers.error} />
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Address</th><th>Currency</th></tr></thead>
          <tbody>
            {customers.data?.map((c) => (
              <tr key={c.id}><td>{c.name}</td><td>{c.email}</td><td>{c.address}</td><td>{c.currency}</td></tr>
            ))}
          </tbody>
        </table>
        <form className="row" onSubmit={addCustomer} style={{ marginTop: '0.75rem' }}>
          <label>Name<input value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} required /></label>
          <label>Email<input type="email" value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} /></label>
          <button className="btn" type="submit">Add customer</button>
        </form>
      </div>
    </>
  );
}
