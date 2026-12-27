'use client';

// GenerateLinkButton — for users stuck on email_unconfirmed (or any case
// where the platform admin needs a one-time sign-in URL on their behalf).
//
// Calls /api/v4/admin/generate-link which uses the service-role admin
// client to generate a Supabase auth action_link. We display the URL
// for the admin to copy and forward to the user via whatever channel
// they're already using — text, Slack, or re-typing it on a phone call.
//
// We don't auto-send the email because we haven't wired up email
// infrastructure (Resend etc.) yet. Once we do, this can switch to
// auto-send and just confirm "sent". The link-display fallback is
// arguably more useful anyway because it works in cases where the
// user's mailbox is the problem.

import { useState } from 'react';
import { Notice, inputStyle, labelStyle } from '@/app/_lib/public-ui';

export default function GenerateLinkButton({ email, emailUnconfirmed, type, label }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  // For unconfirmed accounts we generate a 'signup' link (which both
  // signs them in AND marks the email confirmed). For confirmed accounts
  // we generate a regular magic-link.
  const linkType = type || (emailUnconfirmed ? 'signup' : 'magiclink');

  const generate = async () => {
    setBusy(true);
    setError('');
    setLink(null);
    try {
      const res = await fetch('/api/v4/admin/generate-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, type: linkType }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ? `The link could not be generated: ${json.error}` : `The link could not be generated (the server answered ${res.status}).`);
        return;
      }
      setLink(json.actionLink);
    } catch (e) {
      setError(`The link could not be generated: ${e.message || 'the server could not be reached'}.`);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div>
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        {emailUnconfirmed
          ? 'For someone who signed up but never received the confirmation email. The link signs them in and confirms their email address in one step.'
          : 'For someone who cannot get into their email, or whose password reset email never arrived. The link signs them in once.'}
        {' '}Only send it once you are sure who you are talking to.
      </p>

      <button type="button" onClick={generate} disabled={busy} aria-busy={busy || undefined} className="sl-btn">
        {busy
          ? 'Generating…'
          : label
            ? label
            : emailUnconfirmed
              ? 'Generate confirmation link'
              : 'Generate sign-in link'}
      </button>

      {error && <Notice tone="short" style={{ marginTop: 12 }}>{error}</Notice>}

      {link && (
        <LinkToCopy
          id="generated-link" link={link} copied={copied} onCopy={copy}
          label={<>Send this link to <strong style={{ color: 'var(--g-text-max)' }}>{email}</strong>. It works once and expires in 1 hour.</>}
        />
      )}
    </div>
  );
}

// A generated link with a copy button. Shared with the password reset card.
export function LinkToCopy({ id, link, copied, onCopy, label }) {
  return (
    <div style={{ marginTop: 12 }}>
      <label htmlFor={id} style={{ ...labelStyle, fontWeight: 400, lineHeight: 1.5 }}>{label}</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          id={id}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
          style={{ ...inputStyle, flex: '1 1 220px', width: 'auto', minWidth: 0, fontSize: 13, fontFamily: 'var(--font-mono)' }}
        />
        <button type="button" onClick={onCopy} className="sl-btn">
          <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
        </button>
      </div>
    </div>
  );
}
