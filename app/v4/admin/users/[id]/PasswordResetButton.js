'use client';

// PasswordResetButton — sends a Supabase password recovery email to the
// user. Same flow as the public /v4/reset-password page, just initiated
// by the platform admin on someone else's behalf.

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { createClient } from '@/utils/supabase/client';
import { getSiteUrl } from '@/lib/site-url';
import { Notice } from '@/app/_lib/public-ui';
import { LinkToCopy } from './GenerateLinkButton';

export default function PasswordResetButton({ email }) {
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ kind: 'idle', message: '' });
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);

  // Email delivery to nhs.net is unreliable (greylisting/quarantine), so
  // the admin can also generate the recovery link directly and pass it on
  // via any channel. Server-side, platform-admin gated, audit-logged.
  const generateLink = async () => {
    setBusy(true); setStatus({ kind: 'idle', message: '' }); setLink(''); setCopied(false);
    try {
      const res = await fetch('/api/v4/admin/recovery-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, redirect_to: `${getSiteUrl()}/v4/reset-password/update` }),
      });
      const json = await res.json();
      if (!res.ok || !json.link) {
        setStatus({ kind: 'error', message: json.error ? `The link could not be generated: ${json.error}` : `The link could not be generated (the server answered ${res.status}).` });
      } else {
        setLink(json.link);
        setStatus({ kind: 'success', message: 'Reset link generated. It works once and expires after an hour.' });
      }
    } catch (e) {
      setStatus({ kind: 'error', message: `The link could not be generated: ${e?.message || 'the server could not be reached'}.` });
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { /* clipboard unavailable — the link is selectable below */ }
  };

  const send = async () => {
    if (!(await confirmDialog({ title: 'Send a password reset email?', message: `${email} will be emailed a code and a link for setting a new password.`, confirmLabel: 'Send email', danger: false }))) return;
    setBusy(true);
    setStatus({ kind: 'idle', message: '' });
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${getSiteUrl()}/v4/reset-password/update`,
    });
    setBusy(false);
    if (error) {
      setStatus({ kind: 'error', message: `The reset email could not be sent: ${error.message}` });
    } else {
      setStatus({ kind: 'success', message: `Reset email sent to ${email}.` });
    }
  };

  return (
    <div>
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        Emails a reset code and link to <strong style={{ color: 'var(--g-text-hi)' }}>{email}</strong>, exactly as if they had asked for
        one on the sign-in page. Email to NHS mailboxes can be held or delayed; if it does not
        arrive, generate a link instead and pass it on yourself.
      </p>
      <div className="sl-r" style={{ flexWrap: 'wrap' }}>
        <button type="button" onClick={send} disabled={busy} aria-busy={busy || undefined} className="sl-btn">
          {busy ? 'Working…' : 'Send password reset email'}
        </button>
        <button type="button" onClick={generateLink} disabled={busy} className="sl-btn">
          Generate a reset link instead
        </button>
      </div>
      {status.message && (
        <Notice tone={status.kind === 'error' ? 'short' : 'ok'} style={{ marginTop: 12 }}>{status.message}</Notice>
      )}
      {link && (
        <LinkToCopy
          id="recovery-link" link={link} copied={copied} onCopy={copyLink}
          label={<>Send this link to <strong style={{ color: 'var(--g-text-max)' }}>{email}</strong>. It opens the page where they set a new password.</>}
        />
      )}
    </div>
  );
}
