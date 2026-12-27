'use client';

// SuspensionCard — UI for suspending and unsuspending a user.
//
// Suspended users:
//   - Cannot sign in (Supabase auth blocks them via banned_until)
//   - Have profiles.suspended_at + suspended_reason set
//   - Show with an amber "Suspended" badge in the user list and detail header
//   - Their data is preserved — no cascade deletes — so unsuspending
//     restores everything as it was
//
// Use cases:
//   - Investigation pending: "Filed a complaint, need to look into it"
//   - Compliance hold: "Pending NHS Digital review"
//   - Cooling off: "User keeps doing X after being asked to stop"
//
// Less drastic than delete; reversible.

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { dangerButton } from '../../_ui';
import { Notice, TextField, fmtDateTime } from '@/app/_lib/public-ui';

export default function SuspensionCard({ user }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draftReason, setDraftReason] = useState('');
  const [showSuspendForm, setShowSuspendForm] = useState(false);

  const isSuspended = !!user.suspended_at;

  const suspend = async () => {
    if (!(await confirmDialog({ title: 'Suspend this user?', message: `${user.email} will not be able to sign in. Nothing is deleted, and you can lift the suspension at any time.`, confirmLabel: 'Suspend', danger: true }))) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/v4/admin/suspend-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, reason: draftReason }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error ? `That did not work: ${json.error}` : `That did not work (the server answered ${res.status}).`); return; }
      setShowSuspendForm(false);
      setDraftReason('');
      router.refresh();
    } catch (e) {
      setError(`That did not work: ${e.message || 'the server could not be reached'}.`);
    } finally {
      setBusy(false);
    }
  };

  const unsuspend = async () => {
    if (!(await confirmDialog({ title: 'Lift the suspension?', message: `${user.email} will be able to sign in again straight away.`, confirmLabel: 'Lift suspension', danger: false }))) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/v4/admin/suspend-user', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error ? `That did not work: ${json.error}` : `That did not work (the server answered ${res.status}).`); return; }
      router.refresh();
    } catch (e) {
      setError(`That did not work: ${e.message || 'the server could not be reached'}.`);
    } finally {
      setBusy(false);
    }
  };

  if (isSuspended) {
    return (
      <div>
        <Notice tone="tight" title="Suspended" style={{ marginBottom: 14 }}>
          Sign-in has been blocked since {fmtDateTime(user.suspended_at)}.
          {user.suspended_reason && <span style={{ display: 'block', marginTop: 4 }}>Reason given: {user.suspended_reason}</span>}
        </Notice>
        {error && <Notice tone="short" style={{ marginBottom: 14 }}>{error}</Notice>}
        <button type="button" onClick={unsuspend} disabled={busy} aria-busy={busy || undefined} className="sl-btn">
          {busy ? 'Lifting suspension…' : 'Lift suspension'}
        </button>
      </div>
    );
  }

  return (
    <div>
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        Blocks sign-in without deleting anything, and can be lifted at any time. Use it while
        something is being looked into.
      </p>
      {error && <Notice tone="short" style={{ marginBottom: 14 }}>{error}</Notice>}
      {!showSuspendForm ? (
        <button type="button" onClick={() => setShowSuspendForm(true)} className="sl-btn">Suspend this user</button>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); suspend(); }}>
          <TextField
            id="suspend-reason" label="Reason" optional textarea rows={3} autoFocus
            value={draftReason} onChange={(e) => setDraftReason(e.target.value)}
            hint="Only platform admins can see this."
            placeholder="For example: complaint under review, access paused until it is resolved"
          />
          <div className="sl-r" style={{ flexWrap: 'wrap' }}>
            <button type="submit" disabled={busy} aria-busy={busy || undefined} className="sl-btn" style={dangerButton}>
              {busy ? 'Suspending…' : 'Suspend'}
            </button>
            <button type="button" onClick={() => { setShowSuspendForm(false); setDraftReason(''); setError(''); }} disabled={busy} className="sl-btn">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
