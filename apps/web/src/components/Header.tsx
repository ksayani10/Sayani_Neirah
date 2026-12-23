import { setSession } from '@/lib/api';
import { useSession } from '@/lib/hooks';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import type { Role } from '@qi/shared';

// `roles` limits a link to those roles; the page itself enforces the same list (useRequireRole).
const NAV: { href: string; label: string; roles?: Role[] }[] = [
  { href: '/quotes', label: 'Quotes' },
  { href: '/invoices', label: 'Invoices' },
  { href: '/customers', label: 'Customers', roles: ['SALES'] },
  { href: '/catalogue', label: 'Catalogue', roles: ['ADMIN'] },
  { href: '/demo', label: 'Demo scenarios', roles: ['ADMIN'] },
];

export function Header() {
  const user = useSession();
  const path = useLocation().pathname;
  const navigate = useNavigate();
  if (path?.endsWith('/print')) return null;
  return (
    <header className="topbar no-print">
      <Link to="/quotes" className="brand">QuoteFlow <small>prototype</small></Link>
      {user && (
        <nav>
          {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
            <Link key={n.href} to={n.href} className={path?.startsWith(n.href) ? 'active' : ''}>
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
                navigate('/login');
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
