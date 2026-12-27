'use client';

// LeavePracticeButton — on your own row in the member list. Calls the
// leave_practice database function and sends you to your dashboard.
//
// The database refuses to let the only owner leave; the button is shown
// disabled with the reason so it does not look broken.

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { FieldError } from './parts';

export default function LeavePracticeButton({ practiceId, practiceName, myRole, totalOwners }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isLastOwner = myRole === 'owner' && totalOwners === 1;

  const leave = async () => {
    if (isLastOwner) return;
    if (!(await confirmDialog({
      title: `Leave ${practiceName}?`,
      message: 'You lose access straight away and will not be able to see or change anything in this practice. Your own account and notes are kept, and someone can invite you back later.',
      confirmLabel: 'Leave practice',
      danger: true,
    }))) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('leave_practice', { target_practice_id: practiceId });
    if (err) {
      setError(`You have not left. ${err.message}`);
      setBusy(false);
      return;
    }
    // This page will refuse to load for them now; go to their dashboard.
    router.push('/v4/dashboard');
    router.refresh();
  };

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', maxWidth: 260 }}>
      <button type="button" className="sl-btn" onClick={leave} disabled={busy || isLastOwner}
        title={isLastOwner ? 'You are the only owner. Transfer ownership to someone else first.' : 'Leave this practice'}>
        {busy ? 'Leaving…' : 'Leave'}
      </button>
      {isLastOwner && <span className="sl-d" style={{ fontSize: 12, marginTop: 4, textAlign: 'right' }}>The only owner cannot leave</span>}
      {error && <FieldError>{error}</FieldError>}
    </span>
  );
}
