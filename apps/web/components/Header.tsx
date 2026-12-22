'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { setSession } from '@/lib/api';
import { useSession } from '@/lib/hooks';

const NAV = [
  { href: '/quotes', label: 'Quotes' },
  { href: '/invoices', label: 'Invoices' },
  { href: '/catalogue', label: 'Catalogue' },
  { href: '/demo', label: 'Demo scenarios' },
];

export function Header() {
  const user = useSession();
  const path = usePathname();
  const router = useRouter();
  if (path?.endsWith('/print')) return null;
  return (
    <header className="topbar no-print">
      <Link href="/quotes" className="brand">QuoteFlow <small>prototype</small></Link>
      {user && (
        <nav>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={path?.startsWith(n.href) ? 'active' : ''}>
              {n.label}
            </Link>
          ))}
        </nav>
      )}
      <div className="who">
        {user ? (
          <>
            <span>{user.name}</span>
            <span className={`role role-${user.role.toLowerCase()}`} data-testid="role">{user.role}</span>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setSession(null);
                router.push('/login');
              }}
            >
              Sign out
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
