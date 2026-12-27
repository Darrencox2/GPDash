'use client';

// ImpersonateButton — starts an impersonation session.
//
// Workflow:
//   1. Admin presses the button → the standard dialog opens with the
//      warning (it traps focus, closes on Escape and returns focus)
//   2. Admin enters a reason (required) and confirms
//   3. Browser POSTs to /api/v4/admin/impersonate
//   4. Server records the session, signs the admin out, sets cookie,
//      returns a magic link URL
//   5. Browser navigates to the magic link → user signs in as the
//      target → banner appears via cookie
//
// We require a reason because impersonation should be deliberate and
// auditable. "Investigating reported bug #123" / "Helping user fix
// linked clinician" / etc. — captured in impersonation_sessions.reason.

import { useState } from 'react';
import { promptDialog } from '@/components/ui';
import { Notice } from '@/app/_lib/public-ui';

export default function ImpersonateButton({ user, currentUserIsTarget }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Disable for the cases where impersonation is forbidden:
  //   - You can't impersonate yourself
  //   - You can't impersonate suspended users (would bypass suspension)
  //   - You can't impersonate other platform admins (privilege flow)
  const disabledReason = currentUserIsTarget
    ? 'This is your own account, so there is nothing to sign in as.'
    : user.suspended_at
      ? 'This user is suspended. Signing in as them would get round the suspension, so it is not allowed.'
      : user.is_platform_admin
        ? 'This user is a platform admin. Signing in as another platform admin is not allowed.'
        : null;

  const start = async () => {
    setError('');
    const reason = await promptDialog({
      title: `Sign in as ${user.email}?`,
      message: `You will be signed out of your admin account and signed in as this user, seeing exactly what they see. Everything you do is recorded against your admin account.\n\nThe session lasts 1 hour. Use "End impersonation" in the banner to finish; you then sign back in as yourself.`,
      label: 'Reason (recorded in the audit log)',
      placeholder: 'For example: looking into a reported problem with the rota page',
      confirmLabel: 'Sign in as this user',
      danger: true,
      validate: (v) => (v ? '' : 'Enter a reason. It is recorded in the audit log.'),
    });
    if (reason == null) return;
    if (!reason.trim()) {
      setError('Enter a reason for signing in as this user.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v4/admin/impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_user_id: user.id, reason }),
      });
      const json = await res.json();
      if (!res.ok || !json.action_link) {
        setError(json.error ? `Could not sign in as this user: ${json.error}` : `Could not sign in as this user (the server answered ${res.status}).`);
        setBusy(false);
        return;
      }
      // Navigate to the magic link. After sign-in the user lands on
      // /v4/dashboard; the gpdash_imp cookie is preserved across the
      // redirect because it's HttpOnly + path=/ + persists to expiry.
      window.location.href = json.action_link;
    } catch (e) {
      setError(`Could not sign in as this user: ${e.message || 'the server could not be reached'}.`);
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        Only for looking into a problem this person has reported. The session is logged with your
        reason, limited to 1 hour, and shown in their activity. Everything you do while signed in
        as them is recorded against your account.
      </p>
      {disabledReason ? (
        <Notice tone="mute" id="impersonate-why-not">{disabledReason}</Notice>
      ) : (
        <button type="button" onClick={start} disabled={busy} aria-busy={busy || undefined} className="sl-btn">
          {busy ? 'Signing in…' : 'Sign in as this user'}
        </button>
      )}
      {error && <Notice tone="short" style={{ marginTop: 12 }}>{error}</Notice>}
    </div>
  );
}
