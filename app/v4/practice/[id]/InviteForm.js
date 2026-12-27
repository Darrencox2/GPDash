'use client';

// InviteForm — invite one person by email, with the role they will have.
// The database function creates the invite and the invitation email goes
// out from GPDash by itself; nothing is sent from here.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { markSaved } from './settingsStore';
import { FIELD, Note, Row } from './parts';
import { ROLE_HELP, assignableRoles, roleLabel } from './roles';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function InviteForm({ practiceId, canMakeOwner, canAssignLeadership }) {
  const router = useRouter();
  const supabase = createClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('user');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [success, setSuccess] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    const address = email.trim();
    if (!address) { setEmailError('Enter an email address.'); return; }
    if (!EMAIL_RE.test(address)) { setEmailError('That does not look like an email address.'); return; }
    setEmailError('');
    if (!supabase) {
      setError('Not connected to the database.');
      return;
    }
    setLoading(true);

    const { error: err } = await supabase.rpc('invite_user_to_practice', {
      target_practice_id: practiceId,
      invitee_email: address,
      invitee_role: role,
    });

    setLoading(false);

    if (err) {
      setError(`${address} was not invited. ${err.message}`);
      return;
    }

    markSaved();
    setSuccess(`${address} has been invited as ${roleLabel(role).toLowerCase()} and an email is on its way to them. The invite is listed under Pending invites, where its link can also be copied.`);
    setEmail('');
    setRole('user');
    router.refresh();
  };

  // The older `clinician` and `receptionist` roles are not offered for new
  // invites; rows that still carry them are treated as User.
  const roleOptions = assignableRoles({ canAssignLeadership, canMakeOwner });

  return (
    <form onSubmit={handleSubmit} noValidate>
      {error && <Note tone="short" style={{ marginTop: 12 }}>{error}</Note>}
      {success && <Note tone="ok" style={{ marginTop: 12 }}>{success}</Note>}

      <Row label="Email" htmlFor="invite-email" top error={emailError || null}
        help="They create an account with this address and accept the invite.">
        <input
          id="invite-email"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setEmailError(''); }}
          aria-invalid={!!emailError}
          style={{ ...FIELD, maxWidth: 420 }}
          placeholder="name@practice.nhs.uk"
        />
      </Row>

      <Row label={<span id="invite-role-label">Role</span>} top>
        <div role="radiogroup" aria-labelledby="invite-role-label" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {roleOptions.map((r) => {
            const on = role === r;
            return (
              <label key={r} className="sl-in sl-r"
                style={{ alignItems: 'flex-start', padding: '10px 12px', cursor: 'pointer', borderColor: on ? 'var(--accent-2)' : undefined, boxShadow: on ? 'inset 0 0 0 1px var(--accent-2)' : 'none' }}>
                <input type="radio" name="invite-role" value={r} checked={on} onChange={() => setRole(r)}
                  style={{ marginTop: 3, flex: 'none', width: 16, height: 16, accentColor: 'var(--accent-2)' }} />
                <span style={{ lineHeight: 1.4, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 500, color: 'var(--g-text-hi)' }}>{roleLabel(r)}</span>
                  <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{ROLE_HELP[r] || ''}</span>
                </span>
              </label>
            );
          })}
        </div>
      </Row>

      <div className="flex justify-end" style={{ paddingTop: 14 }}>
        <button type="submit" className="sl-btn sl-btn-primary" disabled={loading}>
          {loading ? 'Sending invite…' : 'Send invite'}
        </button>
      </div>
    </form>
  );
}
