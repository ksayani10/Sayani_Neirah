import { QuoteEditor } from '@/components/QuoteEditor';
import { useRequireUser } from '@/lib/hooks';
import { useNavigate } from 'react-router-dom';

export default function NewQuotePage() {
  const user = useRequireUser();
  const navigate = useNavigate();
  if (!user) return null;
  return (
    <>
      <h1>New quote</h1>
      {user.role !== 'SALES' && (
        <div className="alert alert-warn">Only SALES users can create quotes. The API will refuse this save for role {user.role}.</div>
      )}
      <QuoteEditor onSaved={(q) => navigate(`/quotes/${q.id}`)} />
    </>
  );
}
