'use client';

// DeletePracticeButton: typed-confirmation delete at the foot of the
// platform-admin practice detail page. Same pattern as the user-
// delete UI: type the slug to enable the red button. Calls the existing
// admin_delete_practice RPC (migration 018).

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { dangerButton } from '../../_ui';
import { Notice, TextField } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

export default function DeletePracticeButton({ practiceId, practiceName, practiceSlug }) {
  const router = useRouter();
  const supabase = createClient();
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useErrorFocus(error);

  const ready = confirm === practiceSlug;

  const remove = async () => {
    if (!ready) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('admin_delete_practice', {
      target_practice_id: practiceId,
    });
    setBusy(false);
    if (err) {
      setError(`The practice could not be deleted: ${err.message}`);
      return;
    }
    router.push('/v4/admin');
  };

  return (
    <>
      <p style={{ fontSize: 14, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        Deleting <strong style={{ color: 'var(--g-text-max)' }}>{practiceName}</strong> removes all of its
        clinicians, working patterns, absences, rota notes, buddy allocations, uploaded reports,
        settings and memberships. Its members keep their accounts but lose this practice.
        This cannot be undone.
      </p>
      {error && <Notice tone="short" ref={errorRef} style={{ marginBottom: 14 }}>{error}</Notice>}
      <form onSubmit={(e) => { e.preventDefault(); remove(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <TextField
          id="delete-practice-confirm" type="text" autoComplete="off" spellCheck={false} autoCapitalize="none"
          label={<>Type <strong className="sl-m" style={{ color: 'var(--g-text-max)' }}>{practiceSlug}</strong> to confirm</>}
          value={confirm} onChange={(e) => setConfirm(e.target.value)}
          style={{ flex: '1 1 220px', marginBottom: 0 }}
        />
        <button type="submit" disabled={!ready || busy} className="sl-btn" style={dangerButton}>
          {busy ? 'Deleting…' : 'Delete practice'}
        </button>
      </form>
    </>
  );
}
