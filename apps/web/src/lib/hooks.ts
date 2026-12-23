import type { Role } from '@qi/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, getSession, SessionUser } from './api';
import { useNavigate } from 'react-router-dom';

export function useSession() {
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setUser(getSession()?.user ?? null);
    read();
    window.addEventListener('qi-session', read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('qi-session', read);
      window.removeEventListener('storage', read);
    };
  }, []);
  return user;
}

/** Redirects to /login when there is no session. Returns the user once known. */
export function useRequireUser() {
  const user = useSession();
  const navigate = useNavigate();
  useEffect(() => {
    if (user === null) navigate('/login', { replace: true });
  }, [user, navigate]);
  return user ?? null;
}

/** Like useRequireUser, but also sends users without one of `roles` back to /quotes. */
export function useRequireRole(roles: Role[]) {
  const user = useRequireUser();
  const navigate = useNavigate();
  const allowed = !!user && roles.includes(user.role);
  useEffect(() => {
    if (user && !allowed) navigate('/quotes', { replace: true });
  }, [user, allowed, navigate]);
  return allowed ? user : null;
}

/** Loads a resource from the API; reload() re-fetches. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}
