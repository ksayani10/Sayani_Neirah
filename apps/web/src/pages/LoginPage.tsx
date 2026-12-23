'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { ErrorBox } from '@/components/ui';
import { api, ApiError, setSession } from '@/lib/api';

// Fictional seeded accounts (documented in README). Shown for demo convenience only.
const DEMO_ACCOUNTS = [
  { email: 'sales@demo.test', role: 'SALES', does: 'creates, edits & sends quotes' },
  { email: 'approver@demo.test', role: 'APPROVER', does: 'records acceptance / rejection' },
  { email: 'finance@demo.test', role: 'FINANCE', does: 'converts quotes, records payments' },
  { email: 'admin@demo.test', role: 'ADMIN', does: 'changes catalogue prices, resets demo' },
];
const DEMO_PASSWORD = 'Passw0rd!';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function login(e?: FormEvent, override?: { email: string; password: string }) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api('/auth/login', { method: 'POST', json: override ?? { email, password } });
      setSession(res);
      router.push('/quotes');
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 520, margin: '2rem auto' }}>
      <h1>Sign in</h1>
      <form className="panel" onSubmit={login}>
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <label>
            Email
            <input name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <ErrorBox error={error} />
          <button className="btn" disabled={busy} type="submit">Sign in</button>
        </div>
      </form>
      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Demo accounts</h2>
        <p className="muted small">Fictional users. Password for all: <code>{DEMO_PASSWORD}</code></p>
        <table>
          <tbody>
            {DEMO_ACCOUNTS.map((a) => (
              <tr key={a.email}>
                <td>
                  <strong>{a.role}</strong>
                  <div className="muted small">{a.does}</div>
                </td>
                <td className="num">
                  <button className="btn btn-secondary" disabled={busy} onClick={() => login(undefined, { email: a.email, password: DEMO_PASSWORD })}>
                    Sign in as {a.role.toLowerCase()}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
