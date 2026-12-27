'use client';
export const dynamic = 'force-dynamic';

// /v4/signup
//
// Two-stage flow:
//   1. Form     → name + email + password + confirm. Submit calls
//                 supabase.auth.signUp.
//   2. Verify   → 6-digit code input. Supabase sends the code to the
//                 user's email; they paste it back in. supabase.auth.
//                 verifyOtp({ type: 'signup' }) confirms the email and
//                 returns a session in one go.
//
// Why a code instead of a magic link:
//   - Survives the email-client → new-tab → "wait, where was I?"
//     handoff that breaks magic links, especially when the signup
//     started from an invite landing page.
//   - Easier to debug ("did the code arrive?" "yes, here it is").
//   - User stays on the same tab/device for the whole flow.
//
// Invite-aware redirects:
//   - ?email=  → pre-fills the email field. Editable (in case they
//                want to use a different address than the one the
//                invite was sent to — they can, the invite landing
//                page handles the "wrong email" case).
//   - ?next=   → where to go AFTER successful verification. Defaults
//                to /v4/dashboard. Used by the invite landing page so
//                a fresh signup-from-invite lands back on the invite
//                page to accept it.
//
// Email delivery note: Supabase's built-in email sender is rate-limited
// (3-4 per hour, project-wide) and frequently spam-filtered. For real
// use, a custom SMTP provider (Resend, SendGrid) needs to be configured
// in Supabase Auth → Settings → SMTP, AND the "Confirm signup" email
// template needs to include {{ .Token }} so the 6-digit code reaches
// the user.

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { AuthCard, primaryButton, quietButton, isPasswordValid, PasswordChecklist, PASSWORD_RULE_TEXT } from '../_lib/auth-ui';
import { CodeField, Notice, TextField } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';
import { mapAuthError } from '@/lib/friendly-errors';
import { getSiteUrl } from '@/lib/site-url';

// Outer wrapper provides the Suspense boundary that Next 15 requires
// around any client component using useSearchParams() (build error in
// 15, was just a warning in 14). The inner component does the real
// work — split out for the same reason as login/page.js.
export default function SignupPage() {
  return (
    <Suspense fallback={<AuthCard title="Create your account">{null}</AuthCard>}>
      <SignupPageInner />
    </Suspense>
  );
}

function SignupPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();

  const emailParam = searchParams.get('email') || '';
  const next = searchParams.get('next') || '/v4/dashboard';

  const [stage, setStage] = useState('form'); // 'form' | 'verify'

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(emailParam);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Which field a validation message is about, so it can be marked and focused.
  const [errorField, setErrorField] = useState(null);
  const errorRef = useErrorFocus(error);

  const [code, setCode] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [existingAccount, setExistingAccount] = useState(false);
  const [resentAt, setResentAt] = useState(null);

  const passwordsMatch = !confirmPassword || password === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setErrorField(null);
    if (!lastName.trim()) { setErrorField('surname'); setError('Enter your surname.'); return; }
    if (!isPasswordValid(password)) {
      setErrorField('password');
      setError(PASSWORD_RULE_TEXT + '.');
      return;
    }
    if (password !== confirmPassword) { setErrorField('confirm'); setError('The two passwords do not match.'); return; }
    if (!supabase) { setError('Sign-up is not available: the site is missing its database settings. Tell the person who runs GPDash.'); return; }

    setLoading(true);
    const combinedName = `${firstName.trim()} ${lastName.trim()}`.trim();
    const { data, error: err } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName.trim() || null,
          last_name: lastName.trim(),
          name: combinedName,
        },
        // Magic link in the email also works as a fallback — some users
        // will click the link instead of typing the code. Both paths
        // land in the right place via /auth/callback?next=...
        // Use getSiteUrl so the link points at the stable preview /
        // production alias rather than the per-deployment Vercel URL
        // (which 404s once newer deployments retire it).
        emailRedirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    setLoading(false);

    if (err) { setError(mapAuthError(err.message)); return; }

    // If Supabase returned a session immediately, email confirmation is
    // OFF in the project. Skip the verify stage.
    if (data.session) {
      router.push(next);
      router.refresh();
      return;
    }

    // Already registered. Supabase deliberately does NOT error here - to
    // avoid telling strangers which addresses have accounts it returns a
    // success-shaped response with an EMPTY identities array and sends no
    // email at all. Taking that at face value sent the user to the "enter
    // your code" screen to wait for a code that was never coming. Verified
    // against the live API: an existing address returns identities: [].
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      setExistingAccount(true);
      setError('');
      return;
    }
    setStage('verify');
  };

  // The account may already be confirmed without the user knowing. NHS
  // mail scanners and other devices open the emailed link, which confirms
  // the address but leaves this tab on the code screen. Supabase then
  // treats every Resend as a no-op (200, no email, to avoid revealing
  // which addresses exist), so the user waits for a code that cannot
  // come. Seen in the auth logs for a real user on 29 Sep 2026: link
  // opened elsewhere 27 seconds after signup, Resend returned 200 and
  // sent nothing, user gave up. We hold the password, so the honest
  // check is to try signing in: success means confirmed, done.
  const tryPasswordSignIn = async () => {
    if (!supabase || !email || !password) return false;
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err || !data?.session) return false;
    supabase.rpc('log_auth_event', { event_type: 'signup', email, details: { via: 'already_confirmed' } }).then(null, () => {});
    router.push(next);
    router.refresh();
    return true;
  };

  // When the user comes back to this tab (from their mail client, most
  // likely) check whether the link they or a scanner opened has already
  // confirmed the account, and if so skip the code altogether.
  useEffect(() => {
    if (stage !== 'verify') return;
    let busy = false;
    const onFocus = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try { await tryPasswordSignIn(); } finally { busy = false; }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [stage, email, password]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    const token = code.trim();
    if (token.length < 6) {
      setError('Enter the verification code from the email (it should be 6 to 10 digits).');
      return;
    }
    setVerifyLoading(true);
    const { data, error: err } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'signup',
    });
    if (err) {
      // A stale code is often stale because the account was confirmed by
      // the link in the meantime. If the password now works, go in.
      if (await tryPasswordSignIn()) return;
      setVerifyLoading(false);
      // The default Supabase message for stale codes is "Token has
      // expired or is invalid" which is technically correct but
      // misleading — the most common cause isn't expiry but rather
      // a previous resend (or duplicate signup attempt) invalidating
      // the old token. Replace it with something the user can act on.
      const raw = String(err.message || '').toLowerCase();
      if (raw.includes('expired') || raw.includes('invalid') || raw.includes('not found')) {
        setError(
          'That code did not work. If you signed up more than once or pressed Resend, only the newest code is valid. Check your inbox for the latest email and try again. If you are sure this is the newest code, press Resend code.'
        );
      } else {
        setError(mapAuthError(err.message));
      }
      return;
    }
    setVerifyLoading(false);
    if (data?.session) {
      // Audit: account creation complete. Logs after the session is
      // active so auth.uid() resolves to the new user.
      supabase.rpc('log_auth_event', {
        event_type: 'signup',
        email,
        details: null,
      }).then(null, () => {});
      router.push(next);
      router.refresh();
    } else {
      setError('Your email is confirmed, but you were not signed in automatically. Go to the sign-in page and sign in with your password.');
    }
  };

  // Resend cooldown: Supabase rate-limits auth.resend per user (typically
  // 60s between attempts). Without explicit handling the user clicks the
  // button, gets a generic error message, and assumes nothing happened.
  // We track an explicit cooldown locally so the button disables and
  // shows seconds remaining.
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownNow, setCooldownNow] = useState(Date.now());
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const t = setInterval(() => setCooldownNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [cooldownUntil]);
  const cooldownSecsLeft = Math.max(0, Math.ceil((cooldownUntil - cooldownNow) / 1000));

  const handleResend = async () => {
    setError('');
    setResendBusy(true);
    setResentAt(null);
    // Already confirmed? Then Supabase would accept the resend and send
    // nothing. Sign in instead of promising an email that will not come.
    if (await tryPasswordSignIn()) return;
    const { error: err } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        // Same emailRedirectTo as the original signup so the magic link
        // in the resent email points at the stable site (preview /
        // production), not whichever transient deployment URL the
        // browser happened to be on. Without this Supabase falls back
        // to the project's Site URL config, which may not have ?next=
        // wired up for invite-aware redirects.
        emailRedirectTo: `${getSiteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    setResendBusy(false);
    if (err) {
      // Supabase rate-limit message looks like "For security purposes,
      // you can only request this after Ns." — extract the seconds and
      // start a local cooldown so the UI is honest about what to do.
      const m = String(err.message || '').match(/after\s+(\d+)\s*seconds?/i);
      if (m) {
        const secs = parseInt(m[1], 10);
        setCooldownUntil(Date.now() + secs * 1000);
        setError(`Emails can only be sent ${secs} seconds apart. Wait for the button to become available, then try again.`);
      } else {
        setError(mapAuthError(err.message));
      }
      return;
    }
    // Soft cooldown after a successful resend too — Supabase's next
    // resend would be rate-limited anyway, so disable the button for
    // 60s rather than have the user click it three times in a panic.
    setCooldownUntil(Date.now() + 60_000);
    setResentAt(new Date());
  };

  // Auto-focus the code field when entering verify stage
  useEffect(() => {
    if (stage === 'verify') {
      const t = setTimeout(() => {
        const el = document.getElementById('verify-code-input');
        if (el) el.focus();
      }, 50);
      return () => clearTimeout(t);
    }
  }, [stage]);

  // ─── Verify stage ─────────────────────────────────────────────────
  if (stage === 'verify') {
    return (
      <AuthCard title="Check your email" subtitle={`We sent a verification code to ${email}`}>
        <form onSubmit={handleVerify}>
          {error && <Notice tone="short" id="signup-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}
          {resentAt && !error && (
            <Notice tone="ok" style={{ marginBottom: 16 }}>New code sent. Check your inbox, and your junk folder.</Notice>
          )}

          {/* Supabase codes are 6 to 10 digits depending on the project's
              email OTP length setting. Accept anything in that range and
              let verifyOtp do the checking. Non-digits are stripped so a
              code pasted with spaces works. */}
          <CodeField
            id="verify-code-input" label="Verification code" value={code} onChange={setCode}
            maxLength={10} required invalid={!!error} describedBy={error ? 'signup-error' : undefined}
            hint="6 to 10 digits. Only the newest email has a code that works."
          />

          <button type="submit" disabled={verifyLoading || code.length < 6} aria-busy={verifyLoading || undefined} className={primaryButton}>
            {verifyLoading ? 'Checking…' : 'Verify and continue'}
          </button>

          <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--sl-line)' }}>
            <p className="sl-d" style={{ fontSize: 14, margin: '0 0 10px' }}>No code? Check your junk folder first.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={handleResend} disabled={resendBusy || cooldownSecsLeft > 0} className="sl-btn" style={{ flex: '1 1 150px' }}>
                {resendBusy ? 'Sending…' : (cooldownSecsLeft > 0 ? `Resend in ${cooldownSecsLeft}s` : 'Resend code')}
              </button>
              <button type="button" onClick={() => { setStage('form'); setCode(''); setError(''); }} className="sl-btn" style={{ flex: '1 1 150px' }}>
                Use a different email
              </button>
            </div>
          </div>
        </form>
      </AuthCard>
    );
  }

  // ─── Form stage ───────────────────────────────────────────────────
  // Build the "Sign in" link preserving query params
  const loginQs = new URLSearchParams();
  if (emailParam) loginQs.set('email', emailParam);
  if (next !== '/v4/dashboard') loginQs.set('next', next);
  const loginHref = '/v4/login' + (loginQs.toString() ? `?${loginQs.toString()}` : '');

  // Already-registered dead end, handled as its own screen rather than a
  // red box on the form: the user does not need to correct anything, they
  // need a different door.
  if (existingAccount) {
    const resetHref = `/v4/reset-password?email=${encodeURIComponent(email)}`;
    return (
      <AuthCard title="You already have an account" subtitle={email}>
        <p style={{ fontSize: 14, color: 'var(--g-text-hi)', lineHeight: 1.55, margin: '0 0 16px' }}>
          There is already a GPDash account for this email address, so we have not sent a new
          verification code. Sign in with your existing password, or reset it if you cannot
          remember it.
        </p>
        <Link href={loginHref} className={primaryButton}>Sign in</Link>
        <Link href={resetHref} className={quietButton} style={{ marginTop: 10 }}>Reset my password</Link>
        {/* The same empty-identities response covers an account that
            exists but was never confirmed, so offer that door too rather
            than leaving those users telling us the code never came. */}
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--sl-line)' }}>
          {resentAt ? (
            <Notice tone="ok">Confirmation email sent. Check your inbox, and your junk folder.</Notice>
          ) : (
            <>
              <p className="sl-d" style={{ fontSize: 14, margin: '0 0 10px' }}>Started signing up before but never confirmed the address?</p>
              <button type="button" onClick={handleResend} disabled={resendBusy} className={quietButton}>
                {resendBusy ? 'Sending…' : 'Send a new confirmation email'}
              </button>
            </>
          )}
          {error && <Notice tone="short" ref={errorRef} style={{ marginTop: 10 }}>{error}</Notice>}
        </div>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" onClick={() => { setExistingAccount(false); setEmail(''); }} className="sl-link" style={linkRow}>
            Use a different email address
          </button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle="Join your practice on GPDash">
      <form onSubmit={handleSubmit}>
        {error && <Notice tone="short" id="signup-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}

        <div style={{ display: 'flex', gap: '0 12px', flexWrap: 'wrap' }}>
          <TextField
            id="signup-first" label="First name" optional type="text" autoComplete="given-name"
            value={firstName} onChange={(e) => setFirstName(e.target.value)} style={{ flex: '1 1 140px' }}
          />
          <TextField
            id="signup-last" label="Surname" type="text" required autoComplete="family-name"
            value={lastName} onChange={(e) => setLastName(e.target.value)} style={{ flex: '1 1 140px' }}
            invalid={errorField === 'surname'} describedBy={errorField === 'surname' ? 'signup-error' : undefined}
          />
        </div>

        <TextField
          id="signup-email" label="Email" type="email" required autoComplete="username"
          autoCapitalize="none" spellCheck={false}
          value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@practice.nhs.uk"
        />

        <div style={{ marginBottom: 16 }}>
          <TextField
            id="signup-password" label="Password" type="password" required autoComplete="new-password"
            value={password} onChange={(e) => setPassword(e.target.value)} style={{ marginBottom: 0 }}
            invalid={errorField === 'password'} describedBy="signup-password-rules"
          />
          <PasswordChecklist password={password} id="signup-password-rules" />
        </div>

        <TextField
          id="signup-confirm" label="Confirm password" type="password" required autoComplete="new-password"
          value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
          error={!passwordsMatch ? 'The two passwords do not match yet.' : undefined}
          invalid={errorField === 'confirm'}
        />

        <button type="submit" disabled={loading} aria-busy={loading || undefined} className={primaryButton}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>

        <p className="sl-d" style={{ fontSize: 14, textAlign: 'center', margin: '8px 0 0' }}>
          Already have an account? <Link href={loginHref} className="sl-link" style={linkRow}>Sign in</Link>
        </p>
        <p className="sl-d" style={{ fontSize: 13, textAlign: 'center', margin: 0, lineHeight: 1.5 }}>
          By creating an account you agree to the GPDash{' '}
          <Link href="/privacy" className="sl-link">privacy notice</Link>.
        </p>
      </form>
    </AuthCard>
  );
}

const linkRow = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14 };
