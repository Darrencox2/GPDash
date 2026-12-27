'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { Notice } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

export default function AcceptInviteButton({ inviteId, practiceSlug }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useErrorFocus(error);

  const accept = async () => {
    setBusy(true);
    setError('');
    if (!supabase) {
      setError('The invite could not be accepted: the site is missing its database settings.');
      setBusy(false);
      return;
    }
    const { error: err } = await supabase.rpc('accept_invite', {
      invite_id: inviteId,
    });
    if (err) {
      setError(`The invite could not be accepted: ${err.message}`);
      setBusy(false);
      return;
    }
    // Land on the practice's app page so the user sees their new home
    // immediately.
    const target = practiceSlug ? `/p/${practiceSlug}` : `/v4/dashboard`;
    router.push(target);
    router.refresh();
  };

  return (
    <div>
      {error && <Notice tone="short" ref={errorRef} style={{ marginBottom: 12 }}>{error}</Notice>}
      <button type="button" onClick={accept} disabled={busy} aria-busy={busy || undefined} className="sl-btn sl-btn-primary w-full">
        {busy ? 'Accepting…' : 'Accept invite'}
      </button>
    </div>
  );
}
