'use client';
export const dynamic = 'force-dynamic';
import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { AuthCard, primaryButton, quietButton } from '../_lib/auth-ui';
import { CodeField, Notice, TextField } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';
import { mapAuthError } from '@/lib/friendly-errors';
import { getSiteUrl } from '@/lib/site-url';

// Suspense wrapper: Next requires one around any client component using
// useSearchParams, same as login and signup.
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthCard title="Reset your password">{null}</AuthCard>}>
      <ResetPasswordPageInner />
    </Suspense>
  );
}

function ResetPasswordPageInner() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  // /auth/callback sends spent or expired recovery links here with
  // ?error=link_expired, and nothing read it - the user arrived at an
  // ordinary form with no clue why their link had not worked.
  const errorParam = searchParams.get('error') || '';
  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    errorParam === 'link_expired'
      ? 'That reset link has expired or had already been used. Links in email are often opened by a scanner first, which spends them. Enter your email below for a fresh code.'
      : ''
  );
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const errorRef = useErrorFocus(error);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!supabase) {
      setError('Password reset is not available: the site is missing its database settings. Tell the person who runs GPDash.');
      return;
    }
    setLoading(true);
    try {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${getSiteUrl()}/v4/reset-password/update`,
      });
      if (err) {
        // Always show something — some gateway-level failures carry an
        // empty message, which previously rendered as no box at all.
        setError(err.message ? mapAuthError(err.message) : `The reset request failed (${err.status || 'no status'}). Try again in a moment.`);
        return;
      }
      // Audit: log the reset request. anon execute is granted on
      // log_auth_event for exactly this case — the request happens
      // before sign-in. Don't disclose whether the email exists
      // (resetPasswordForEmail itself doesn't either), just record
      // the request.
      supabase.rpc('log_auth_event', {
        event_type: 'password_reset_requested',
        email,
        details: null,
      }).then(null, () => {});
      setSent(true);
    } catch (e) {
      // An exception here previously vanished — surface it instead.
      setError(`The reset request failed: ${e?.message || String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  // 6-digit code path. NHS mailboxes run Microsoft Defender Safe Links,
  // which OPENS emailed links to scan them - consuming the one-time reset
  // link before the user can click it. The emailed code cannot be consumed
  // by a scanner, so it always works. verifyOtp establishes a session; the
  // update page then finds it via getSession and lets the user set a new
  // password.
  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setError('');
    setVerifying(true);
    try {
      const { error: err } = await supabase.auth.verifyOtp({ email, token: code, type: 'recovery' });
      if (err) {
        setError(/expired|invalid/i.test(err.message || '')
          ? 'That code is not right or has expired. Check the newest email, or request a fresh one below.'
          : (err.message ? mapAuthError(err.message) : 'The code could not be checked. Try again in a moment.'));
        return;
      }
      router.push('/v4/reset-password/update');
    } catch (e2) {
      setError(e2?.message ? `The code could not be checked: ${e2.message}` : 'The code could not be checked. Try again in a moment.');
    } finally {
      setVerifying(false);
    }
  };

  if (sent) {
    return (
      <AuthCard title="Check your email" subtitle="Enter the 6-digit code from the email we just sent.">
        <Notice tone="ok" style={{ marginBottom: 12 }}>
          If an account exists for <strong>{email}</strong>, an email with a 6-digit code is on its way.
          The email also has a link, but on NHS and other scanned mailboxes the link is often used up
          by the virus scanner. The code always works.
        </Notice>
        {/* Three resets were requested for one address before any account
            existed for it (29 Sep 2026). Nothing can ever arrive in that
            case and the screen above cannot say so without revealing
            which addresses are registered, so say it in general terms. */}
        <p className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, margin: '0 0 16px' }}>
          Never created a GPDash account? Then no email will come, because there is no password to
          reset. <Link href={`/v4/signup?email=${encodeURIComponent(email)}`} className="sl-link">Create an account</Link> instead.
        </p>
        <form onSubmit={handleVerifyCode}>
          {error && <Notice tone="short" id="reset-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}
          <CodeField
            id="reset-code" label="6-digit code" value={code} onChange={setCode} required autoFocus
            invalid={!!error} describedBy={error ? 'reset-error' : undefined}
          />
          <button type="submit" className={primaryButton} disabled={verifying || code.length !== 6} aria-busy={verifying || undefined}>
            {verifying ? 'Checking code…' : 'Verify code and continue'}
          </button>
        </form>
        <button type="button" onClick={handleSubmit} disabled={loading} className={quietButton} style={{ marginTop: 10 }}>
          {loading ? 'Sending…' : 'Send a fresh code'}
        </button>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <Link href="/v4/login" className="sl-link" style={linkRow}>Back to sign in</Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password" subtitle="Enter your email and we will send you a 6-digit code.">
      <form onSubmit={handleSubmit}>
        {error && <Notice tone="short" id="reset-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}
        <TextField
          id="reset-email" label="Email" type="email" required autoComplete="username"
          autoCapitalize="none" spellCheck={false}
          value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder="you@practice.nhs.uk" describedBy={error ? 'reset-error' : undefined}
        />
        <button type="submit" disabled={loading} aria-busy={loading || undefined} className={primaryButton}>
          {loading ? 'Sending…' : 'Send reset code'}
        </button>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <Link href="/v4/login" className="sl-link" style={linkRow}>Back to sign in</Link>
        </div>
      </form>
    </AuthCard>
  );
}

const linkRow = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14 };
