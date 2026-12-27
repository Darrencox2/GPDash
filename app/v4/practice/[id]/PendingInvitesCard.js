'use client';

// PendingInvitesCard — replaces the read-only invite list.
//
// Per row:
//   - Email, role and when the invite expires
//   - Whether the invite email actually reached the provider, reported
//     back by the send-invite-email Edge Function. This used to be
//     invisible: the card claimed the email was on its way the moment
//     the row was inserted, so a rejected address looked identical to a
//     delivered one.
//   - Copy invite link — the fallback when sending failed, and the way
//     to deliver an invite by hand over Slack or text
//   - Revoke button (calls revoke_practice_invite RPC)
//
// Owner/admin permissions handled at the RPC; UI just shows the buttons
// and surfaces errors.

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { getSiteUrl } from '@/lib/site-url';
import { markSaved } from './settingsStore';
import { DANGER_QUIET, FieldError, fmtDate, fmtDateTime } from './parts';
import { roleLabel } from './roles';

export default function PendingInvitesCard({ invites, canManage }) {
  if (!invites || invites.length === 0) return null;
  return (
    <section className="sl-panel">
      <div className="sl-head">
        <span style={{ lineHeight: 1.3 }}>
          <h3 className="sl-title">Pending invites</h3>
          <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
            Each invite is emailed automatically and the row says whether that worked. If one failed, copy its link and send it yourself.
          </span>
        </span>
      </div>
      <div style={{ padding: '2px 20px 6px' }}>
        {invites.map((inv) => <InviteRow key={inv.id} invite={inv} canManage={canManage} />)}
      </div>
    </section>
  );
}

const EMAIL_STATUS = {
  sent:    { label: 'Emailed',      tone: 'ok' },
  failed:  { label: 'Email failed', tone: 'short' },
  pending: { label: 'Sending',      tone: 'tight' },
};

function EmailStatusChip({ status, sentAt, error }) {
  const s = EMAIL_STATUS[status] || EMAIL_STATUS.pending;
  const title = status === 'failed'
    ? (error || 'The email provider rejected this address.')
    : status === 'sent'
      ? (sentAt ? `Accepted by the email provider on ${fmtDateTime(sentAt)}` : 'Accepted by the email provider')
      : 'Not confirmed yet. This normally settles within a few seconds.';
  return <span className={`sl-chip sl-chip-${s.tone}`} title={title}>{s.label}</span>;
}

function InviteRow({ invite: inv, canManage }) {
  const router = useRouter();
  const supabase = createClient();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The link is built on the configured site address, so a copied link
  // points at gpdash.net and not at a deployment address that later 404s.
  // It is copied, never shown.
  const inviteUrl = `${getSiteUrl()}/v4/invite/${inv.id}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // For browsers without the clipboard API (or an insecure page)
      const ta = document.createElement('textarea');
      ta.value = inviteUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.body.removeChild(ta);
      if (!ok) { setError('This browser would not copy the link to the clipboard.'); return; }
    }
    setError('');
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const revoke = async () => {
    if (!(await confirmDialog({
      title: `Revoke the invite for ${inv.email}?`,
      message: 'The link they were sent stops working. You can invite them again afterwards.',
      confirmLabel: 'Revoke invite',
      danger: true,
    }))) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('revoke_practice_invite', { invite_id: inv.id });
    setBusy(false);
    if (err) { setError(`The invite was not revoked. ${err.message}`); return; }
    markSaved();
    router.refresh();
  };

  const expired = new Date(inv.expires_at) < new Date();

  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', gap: '8px 16px' }}>
      <div style={{ minWidth: 0, flex: '1 1 240px', lineHeight: 1.4 }}>
        <div className="sl-r" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{inv.email}</span>
          <EmailStatusChip status={inv.email_status} sentAt={inv.email_sent_at} error={inv.email_error} />
          {expired && <span className="sl-chip sl-chip-short">Expired</span>}
        </div>
        <div className="sl-d" style={{ fontSize: 13 }}>
          Invited as {roleLabel(inv.role).toLowerCase()}, {expired ? 'expired' : 'expires'} {fmtDate(inv.expires_at)}
        </div>
        {inv.email_status === 'failed' && (
          <FieldError>
            The email did not go out{inv.email_error ? `: ${inv.email_error}` : ''}. {expired ? 'Revoke this invite and send a new one.' : 'Copy the link and send it to them yourself.'}
          </FieldError>
        )}
        {error && <FieldError>{error}</FieldError>}
      </div>
      <div className="sl-r" style={{ gap: 8, flex: 'none' }}>
        {!expired && (
          <button type="button" className="sl-btn" onClick={copy} aria-label={`Copy the invite link for ${inv.email}`}>
            <span role="status">{copied ? 'Copied' : 'Copy link'}</span>
          </button>
        )}
        {canManage && (
          <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={revoke} disabled={busy} aria-label={`Revoke the invite for ${inv.email}`}>
            {busy ? 'Revoking…' : 'Revoke'}
          </button>
        )}
      </div>
    </div>
  );
}
