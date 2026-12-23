import { setSession } from '@/lib/api';
import { useSession } from '@/lib/hooks';
import { Link, useLocation, useNavigate } from 'react-router-dom';

const NAV = [
  { href: '/quotes', label: 'Quotes' },
  { href: '/invoices', label: 'Invoices' },
  { href: '/catalogue', label: 'Catalogue' },
  { href: '/demo', label: 'Demo scenarios' },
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
          {NAV.map((n) => (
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
