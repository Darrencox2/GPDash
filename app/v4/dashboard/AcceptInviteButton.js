'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

export default function AcceptInviteButton({ inviteId, practiceName }) {
  const router = useRouter();
  const supabase = createClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleAccept = async () => {
    setError('');
    if (!supabase) {
      setError('The invite could not be accepted: the site is missing its database settings.');
      return;
    }
    setLoading(true);

    const { error: err } = await supabase.rpc('accept_invite', { invite_id: inviteId });

    setLoading(false);

    if (err) {
      setError(`The invite could not be accepted: ${err.message}`);
      return;
    }

    router.refresh();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end', maxWidth: '100%' }}>
      <button
        type="button" onClick={handleAccept} disabled={loading} aria-busy={loading || undefined}
        className="sl-btn sl-btn-primary" aria-label={practiceName ? `Accept invite to ${practiceName}` : undefined}
      >
        {loading ? 'Accepting…' : 'Accept'}
      </button>
      {error && <span role="alert" style={{ fontSize: 13, color: 'var(--sl-short-fg)', textAlign: 'right' }}>{error}</span>}
    </div>
  );
}
