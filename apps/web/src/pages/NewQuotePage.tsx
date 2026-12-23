'use client';

import { useRouter } from 'next/navigation';
import { QuoteEditor } from '@/components/QuoteEditor';
import { useRequireUser } from '@/lib/hooks';

export default function NewQuotePage() {
  const user = useRequireUser();
  const router = useRouter();
  if (!user) return null;
  return (
    <>
      <h1>New quote</h1>
      {user.role !== 'SALES' && (
        <div className="alert alert-warn">Only SALES users can create quotes. The API will refuse this save for role {user.role}.</div>
      )}
      <QuoteEditor onSaved={(q) => router.push(`/quotes/${q.id}`)} />
    </>
  );
}
